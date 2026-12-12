// Cross-browser targets: every --target build emits a sane manifest in its own
// dist-<target>/ dir, store builds carry no update_url, self-hosted builds do.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { withRepoBuildLock } from "./rel-lock";
import { readStoredZip } from "./rel-zip";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");

// independent literals on purpose: these are the contract, not read back from scripts/
const GECKO_ID = "faceit-sidebar-rail@bejiihiu.github.io";
const CHROME_UPDATE_URL =
  "https://bejiihiu.github.io/faceit-sidebar-rail/updates/chrome/updates.xml";
const FIREFOX_UPDATE_URL =
  "https://bejiihiu.github.io/faceit-sidebar-rail/updates/firefox/update.json";
const TARGETS = [
  "edge",
  "chrome",
  "firefox",
  "chrome-selfhosted",
  "firefox-selfhosted",
] as const;
type Target = (typeof TARGETS)[number];

const outDirFor: Record<Target, string> = {
  edge: "dist",
  chrome: "dist-chrome",
  firefox: "dist-firefox",
  "chrome-selfhosted": "dist-chrome-selfhosted",
  "firefox-selfhosted": "dist-firefox-selfhosted",
};

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function relPosix(root: string, file: string): string {
  return file.slice(root.length + 1).split(sep).join("/");
}

const manifests = new Map<Target, Record<string, unknown>>();
let pkgVersion = "";

beforeAll(() => {
  const pkg = readJson(resolve(repoRoot, "package.json"));
  pkgVersion = typeof pkg.version === "string" ? pkg.version : "";
  expect(pkgVersion).toBeTruthy();

  withRepoBuildLock(repoRoot, () => {
    for (const target of TARGETS) {
      execFileSync(
        process.execPath,
        [resolve(repoRoot, "scripts", "build.mjs"), "--target", target],
        { cwd: repoRoot, stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } },
      );
      // package every target too (fast, no vite): zips/xpi/crx inputs land in release/
      execFileSync(
        process.execPath,
        [resolve(repoRoot, "scripts", "package.mjs"), "--target", target],
        { cwd: repoRoot, stdio: "pipe" },
      );
    }
  });

  for (const target of TARGETS) {
    manifests.set(
      target,
      readJson(resolve(repoRoot, outDirFor[target], "manifest.json")),
    );
  }
}, 240_000);

describe("xb per-target manifests", () => {
  it("all targets: MV3, version == package.json, storage only, locales + icons + classic content", () => {
    for (const target of TARGETS) {
      const out = resolve(repoRoot, outDirFor[target]);
      const m = manifests.get(target);
      expect(m, target).toBeTruthy();
      if (!m) continue;
      expect(m.manifest_version, target).toBe(3);
      expect(m.version, target).toBe(pkgVersion);
      expect(m.permissions, target).toEqual(["storage"]);
      expect(m.default_locale, target).toBe("en");

      const contentJs = readFileSync(resolve(out, "content.js"), "utf8").trimStart();
      expect(contentJs.startsWith("(function"), `${target} content.js is classic IIFE`).toBe(true);
      const contentCss = readFileSync(resolve(out, "content.css"), "utf8");
      expect(contentCss, `${target} content.css has no tailwind`).not.toContain("@tailwind");
      expect(contentCss, `${target} content.css has no @theme`).not.toContain("@theme");

      const icons = isRecord(m.icons) ? m.icons : {};
      for (const size of [16, 32, 48, 128]) {
        const bytes = readFileSync(resolve(out, `icons/icon-${size}.png`));
        expect(bytes.readUInt32BE(16), `${target} icon ${size} width`).toBe(size);
        expect(bytes.readUInt32BE(20), `${target} icon ${size} height`).toBe(size);
        expect(icons[String(size)], `${target} icons.${size}`).toBe(`icons/icon-${size}.png`);
      }

      // popup.html must use relative asset paths (packaged pages have no server root)
      const popup = readFileSync(resolve(out, "popup.html"), "utf8");
      expect(popup, `${target} popup no absolute src/href`).not.toMatch(/(?:src|href)="\//);
      expect(popup, `${target} popup no remote src/href`).not.toMatch(
        /(?:src|href)="https?:\/\//i,
      );
      expect(popup, `${target} popup references a local script`).toMatch(/src="\.\//);
    }
  });

  it("chromium targets (edge/chrome/chrome-selfhosted): minimum_chrome_version 120, no browser_specific_settings", () => {
    for (const target of ["edge", "chrome", "chrome-selfhosted"] as Target[]) {
      const m = manifests.get(target);
      expect(m?.minimum_chrome_version, target).toBe("120");
      expect(m, `${target} has no browser_specific_settings`).not.toHaveProperty(
        "browser_specific_settings",
      );
    }
  });

  it("store targets have NO update_url anywhere; self-hosted targets have the exact Pages URLs", () => {
    for (const target of ["edge", "chrome", "firefox"] as Target[]) {
      const m = manifests.get(target);
      expect(m, `${target} top-level update_url absent`).not.toHaveProperty("update_url");
      const bss = m?.browser_specific_settings;
      const gecko = isRecord(bss) ? bss.gecko : undefined;
      if (isRecord(gecko)) {
        expect(gecko, `${target} gecko update_url absent`).not.toHaveProperty("update_url");
      }
    }
    expect(manifests.get("chrome-selfhosted")?.update_url).toBe(CHROME_UPDATE_URL);
    const ffSelf = manifests.get("firefox-selfhosted");
    const ffBss = ffSelf?.browser_specific_settings;
    const gecko = isRecord(ffBss) && isRecord(ffBss.gecko) ? ffBss.gecko : undefined;
    expect(gecko?.update_url).toBe(FIREFOX_UPDATE_URL);
  });

  it("firefox targets: stable gecko id, strict_min 140.0, data_collection_permissions none, no chrome-only keys", () => {
    for (const target of ["firefox", "firefox-selfhosted"] as Target[]) {
      const m = manifests.get(target);
      const bss = m?.browser_specific_settings as Record<string, unknown> | undefined;
      expect(isRecord(bss), target).toBe(true);
      const gecko = isRecord(bss) ? (bss.gecko as Record<string, unknown>) : undefined;
      expect(gecko?.id, target).toBe(GECKO_ID);
      expect((gecko?.id as string).length).toBeLessThanOrEqual(80);
      expect(gecko?.strict_min_version, target).toBe("140.0");
      const major = Number((gecko?.strict_min_version as string).split(".")[0]);
      expect(major, `${target} floor clears the data_collection_permissions support version`).toBeGreaterThanOrEqual(140);
      expect(gecko?.data_collection_permissions, target).toEqual({ required: ["none"] });
      // chrome-only keys firefox does not want in a shared manifest
      expect(m, `${target} no minimum_chrome_version`).not.toHaveProperty(
        "minimum_chrome_version",
      );
      expect(m, `${target} no top-level update_url`).not.toHaveProperty("update_url");
      expect(m, `${target} no manifest key`).not.toHaveProperty("key");
    }
  });

  it("no target manifest ships a chrome `key` (packed CRX id comes from its signing proof, not the manifest)", () => {
    for (const target of TARGETS) {
      expect(manifests.get(target), target).not.toHaveProperty("key");
    }
  });
});

describe("xb packages per target", () => {
  const release = resolve(repoRoot, "release");
  const zipFor: Record<Target, string[]> = {
    edge: [`faceit-sidebar-rail-${pkgVersion}.zip`],
    chrome: [],
    firefox: [],
    "chrome-selfhosted": [],
    "firefox-selfhosted": [],
  };

  it("edge package keeps the legacy plain zip name (and an identical -edge.zip copy)", () => {
    const v = pkgVersion;
    const plain = resolve(release, `faceit-sidebar-rail-${v}.zip`);
    const suffixed = resolve(release, `faceit-sidebar-rail-${v}-edge.zip`);
    expect(existsSync(plain)).toBe(true);
    expect(existsSync(suffixed)).toBe(true);
    expect(readFileSync(suffixed).equals(readFileSync(plain))).toBe(true);
    void zipFor;
  });

  it("chrome/firefox/self-hosted archives exist, match their dist-<target>/ files byte-for-byte, manifest at zip root", () => {
    const cases: Array<{ target: Target; zip: string }> = [
      { target: "chrome", zip: `faceit-sidebar-rail-${pkgVersion}-chrome.zip` },
      { target: "firefox", zip: `faceit-sidebar-rail-${pkgVersion}-firefox.zip` },
      {
        target: "chrome-selfhosted",
        zip: `faceit-sidebar-rail-${pkgVersion}-chrome-selfhosted.zip`,
      },
      {
        target: "firefox-selfhosted",
        zip: `faceit-sidebar-rail-${pkgVersion}-firefox-selfhosted.zip`,
      },
    ];
    for (const { target, zip } of cases) {
      const out = resolve(repoRoot, outDirFor[target]);
      const zipBytes = readFileSync(resolve(release, zip));
      const entries = readStoredZip(zipBytes);
      const entryByName = new Map(entries.map((e) => [e.name, e.data]));
      const diskNames = listFiles(out).map((f) => relPosix(out, f)).sort();
      expect(entries.map((e) => e.name).sort(), zip).toEqual(diskNames);
      expect(entryByName.has("manifest.json"), zip).toBe(true);
      for (const name of diskNames) {
        expect(entryByName.get(name)?.equals(readFileSync(resolve(out, name))), `${zip}:${name}`).toBe(
          true,
        );
      }
    }
  });

  it("firefox .xpi files are byte-identical to their .zip pair", () => {
    const v = pkgVersion;
    for (const suffix of ["firefox", "firefox-selfhosted"]) {
      const zip = readFileSync(resolve(release, `faceit-sidebar-rail-${v}-${suffix}.zip`));
      const xpi = readFileSync(resolve(release, `faceit-sidebar-rail-${v}-${suffix}.xpi`));
      expect(xpi.equals(zip), suffix).toBe(true);
    }
  });

  it("unknown --target is rejected by build and package scripts", () => {
    for (const script of ["build.mjs", "package.mjs"]) {
      const run = spawnSync(
        process.execPath,
        [resolve(repoRoot, "scripts", script), "--target", "netscape"],
        { cwd: repoRoot, encoding: "utf8" },
      );
      expect(run.status, script).not.toBe(0);
      expect(`${run.stdout}${run.stderr}`).toMatch(/unknown target/i);
    }
  });
});

describe("xb repo hygiene for new artifacts", () => {
  it("dist-<target>/ dirs and release keys are gitignored", () => {
    for (const p of [
      "dist-chrome/manifest.json",
      "dist-firefox/manifest.json",
      "dist-chrome-selfhosted/manifest.json",
      "dist-firefox-selfhosted/manifest.json",
      "release/keys/crx-private.pem",
      "release/faceit-sidebar-rail-9.9.9-chrome.crx",
    ]) {
      const run = spawnSync("git", ["check-ignore", "-q", "--", p], {
        cwd: repoRoot,
        encoding: "utf8",
      });
      expect(run.status, p).toBe(0);
    }
    // and the emitted dirs really are single dirs at repo root (no stray copies)
    expect(statSync(resolve(repoRoot, outDirFor.chrome)).isDirectory()).toBe(true);
  });

  it("npm scripts expose every target and keep plain build/package working", () => {
    const pkg = readJson(resolve(repoRoot, "package.json"));
    const scripts = pkg.scripts as Record<string, string>;
    expect(scripts.build).toBe("node scripts/build.mjs");
    expect(scripts.package).toContain("npm run build");
    expect(scripts.package).toContain("scripts/package.mjs");
    for (const name of [
      "build:edge",
      "build:chrome",
      "build:firefox",
      "build:chrome-selfhosted",
      "build:firefox-selfhosted",
      "package:edge",
      "package:chrome",
      "package:firefox",
      "package:chrome-selfhosted",
      "package:firefox-selfhosted",
    ]) {
      expect(typeof scripts[name], name).toBe("string");
      expect(scripts[name], name).toMatch(/--target/);
    }
    expect(typeof scripts["package:all"]).toBe("string");
    for (const name of ["edge", "chrome", "firefox", "chrome-selfhosted", "firefox-selfhosted"]) {
      expect(scripts["package:all"], "package:all chains every target").toContain(
        `npm run package:${name}`,
      );
    }
    expect(scripts["package:chrome-selfhosted"]).toContain("pack-crx.mjs");
    expect(scripts["package:chrome-selfhosted"]).toContain("generate-updates.mjs");
    expect(scripts["package:firefox-selfhosted"]).toContain("generate-updates.mjs");
  });
});
