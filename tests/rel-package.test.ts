// Area E (package): zip completeness, safety, no secrets, idempotence, output name; repo+dist+zip secrets separately in rel-hygiene.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { withRepoBuildLock } from "./rel-lock";
import { findSecretShapes, readStoredZip, scanLiteralWords, type ZipEntry } from "./rel-zip";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");
const dist = resolve(repoRoot, "dist");
const releaseDir = resolve(repoRoot, "release");

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function listFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function relativePosix(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

let packageJson: Record<string, unknown>;
let zipPath: string;
let zipBuffer: Buffer;
let zipEntries: ZipEntry[];
let distNames: string[];

beforeAll(() => {
  // `npm run package` is `npm run build && node scripts/package.mjs`; invoke the two
  // node steps directly so Windows npm.cmd spawning cannot fail with EINVAL.
  const env = { ...process.env, NODE_ENV: "production" };
  withRepoBuildLock(repoRoot, () => {
    execFileSync(process.execPath, [resolve(repoRoot, "scripts", "build.mjs")], {
      cwd: repoRoot,
      stdio: "pipe",
      env,
    });
    execFileSync(process.execPath, [resolve(repoRoot, "scripts", "package.mjs")], {
      cwd: repoRoot,
      stdio: "pipe",
      env,
    });
  });

  const rawPackage = readJson(resolve(repoRoot, "package.json"));
  packageJson = rawPackage as Record<string, unknown>;
  const version = typeof packageJson.version === "string" ? packageJson.version : "";
  expect(version).toBeTruthy();
  zipPath = resolve(releaseDir, `faceit-sidebar-rail-${version}.zip`);
  expect(existsSync(zipPath)).toBe(true);
  zipBuffer = readFileSync(zipPath);
  zipEntries = readStoredZip(zipBuffer);
  distNames = listFiles(dist).map((f) => relativePosix(dist, f)).sort();
});

describe("npm run package output", () => {
  it("output name + release dir correct; version semver; package script runs build + package", () => {
    const version = packageJson.version as string;
    expect(version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
    expect(zipPath.endsWith(`faceit-sidebar-rail-${version}.zip`)).toBe(true);
    expect(zipPath.includes(`${sep}release${sep}`)).toBe(true);

    const scripts = packageJson.scripts as Record<string, unknown>;
    expect(scripts.package).toContain("npm run build");
    expect(scripts.package).toContain("scripts/package.mjs");
  });

  it("zip lists every dist file exactly once; manifest.json at root; no extra/missing; byte-for-byte match", () => {
    const names = zipEntries.map((e) => e.name).sort();
    expect(names).toEqual(distNames);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("manifest.json");
    expect(names.includes("manifest.json")).toBe(true);
    expect(names.some((name) => name.endsWith("/manifest.json"))).toBe(false); // not nested under a folder
    expect(names.some((name) => name === "dist/manifest.json")).toBe(false);
    expect(names.some((name) => name === "notes" || name.startsWith("notes/") || name.includes("/notes/"))).toBe(false);
    expect(names.some((name) => name === ".env" || name.endsWith("/.env") || name.includes(".env."))).toBe(false);
    expect(names.some((name) => name.endsWith(".map"))).toBe(false);
    expect(names.some((name) => name.endsWith(".zip"))).toBe(false);
    expect(names.some((name) => name.endsWith(".md") && name.startsWith("notes"))).toBe(false);

    for (const entry of zipEntries) {
      expect(entry.name.startsWith("/"), entry.name).toBe(false);
      expect(entry.name.includes("\\"), entry.name).toBe(false);
      expect(entry.name.includes("\0"), entry.name).toBe(false);
      expect(entry.name.split("/").includes(".."), entry.name).toBe(false);
      expect(entry.name.split("/").includes("."), entry.name).toBe(false);
      expect(entry.name.split("/").includes(""), entry.name).toBe(false);
      expect(entry.data.equals(readFileSync(resolve(dist, entry.name))), entry.name).toBe(true);
    }
  });

  it("_locales copy completeness in zip; icons + popup + content all included", () => {
    const sourceLocales = resolve(repoRoot, "_locales");
    const sourceLocaleFiles = listFiles(sourceLocales).map((f) => `_locales/${relativePosix(sourceLocales, f)}`).sort();
    const zippedLocaleFiles = zipEntries.map((e) => e.name).filter((name) => name.startsWith("_locales/")).sort();
    expect(zippedLocaleFiles).toEqual(sourceLocaleFiles);

    for (const name of ["popup.html", "content.js", "content.css", ...["16", "32", "48", "128"].map((s) => `icons/icon-${s}.png`)]) {
      expect(zipEntries.some((e) => e.name === name), name).toBe(true);
    }
  });

  it("no secrets in zipped files incl binary scans; no notes/.env/keys; no placeholder/fake content", () => {
    // Secret shapes: real key/credential formats. Literal substring scans below
    // (`sk-`, `password`, `token`, ...) triage every hit by context instead of
    // pretending framework internals can never contain those substrings:
    // zip currently hits only React `mask-start` (word-internal `sk-`),
    // React `password:!0` / `type==="password"`, and design `rounded-token` names.
    const shapeHits: Array<{ name: string; shapes: string[] }> = [];
    const unbenignLiteralHits: Array<{ name: string; word: string; snippet: string }> = [];
    let literalHitCount = 0;

    for (const entry of zipEntries) {
      const binaryText = entry.data.toString("latin1");
      const utf8Text = entry.data.toString("utf8");
      const shapes = [...new Set([...findSecretShapes(binaryText), ...findSecretShapes(utf8Text)])];
      if (shapes.length > 0) shapeHits.push({ name: entry.name, shapes });

      for (const hit of scanLiteralWords(utf8Text)) {
        literalHitCount += 1;
        if (!hit.benign) unbenignLiteralHits.push({ name: entry.name, word: hit.word, snippet: hit.snippet });
      }
    }

    expect(literalHitCount).toBeGreaterThan(0); // scan can find framework substrings; not vacuous
    expect(shapeHits).toEqual([]);
    expect(unbenignLiteralHits).toEqual([]);
  });

  it("re-running package is idempotent; zip bytes + entry list stable; no stray files", () => {
    const firstBytes = readFileSync(zipPath);
    const firstNames = readStoredZip(firstBytes).map((e) => e.name).sort();
    const firstContents = new Map(readStoredZip(firstBytes).map((e) => [e.name, e.data]));

    withRepoBuildLock(repoRoot, () => {
      execFileSync(process.execPath, [resolve(repoRoot, "scripts", "package.mjs")], {
        cwd: repoRoot,
        stdio: "pipe",
      });
    });

    const secondBytes = readFileSync(zipPath);
    const secondEntries = readStoredZip(secondBytes);
    expect(secondBytes.equals(firstBytes)).toBe(true); // fixed timestamps + sorted entries + stored bytes
    expect(secondEntries.map((e) => e.name).sort()).toEqual(firstNames);
    for (const entry of secondEntries) expect(entry.data.equals(firstContents.get(entry.name) ?? Buffer.alloc(0))).toBe(true);
    // this test re-runs the real packaging build; 5s default flakes under load
  }, 120_000);
});
