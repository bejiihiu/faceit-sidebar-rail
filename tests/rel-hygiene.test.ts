// Areas F+G: shipped-source hygiene, single-source contracts, git protections, dependency/license checks.
// Live `npm audit` / `npm ci` / `npm outdated` results are gate commands reported by the runner,
// not asserted inside unit tests (network/35s+); lockfile sync is asserted statically here.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { withRepoBuildLock } from "./rel-lock";
import { findSecretShapes, scanLiteralWords } from "./rel-zip";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");
const srcRoot = resolve(repoRoot, "src");
const scriptsRoot = resolve(repoRoot, "scripts");
const dist = resolve(repoRoot, "dist");

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

function readJson(path: string): unknown {
  return JSON.parse(readText(path)) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function git(args: string[]): string {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" });
}

function trackedFiles(): string[] {
  return git(["ls-files", "-z"]).split("\0").filter(Boolean);
}

const srcFiles = () =>
  listFiles(srcRoot).filter((f) => /\.(?:ts|tsx|css|html)$/.test(f));
const scriptFiles = () => listFiles(scriptsRoot).filter((f) => f.endsWith(".mjs"));
const shippedFiles = () => [...srcFiles(), ...scriptFiles()];

beforeAll(() => {
  withRepoBuildLock(repoRoot, () => {
    execFileSync(process.execPath, [resolve(repoRoot, "scripts", "build.mjs")], {
      cwd: repoRoot,
      stdio: "pipe",
      env: { ...process.env, NODE_ENV: "production" },
    });
  });
});

describe("forbidden patterns in shipped source (src + scripts)", () => {
  it("no @ts-ignore/@ts-nocheck/@ts-expect-error, no eslint-disable, no TODO/FIXME, no type-any, no placeholder copy", () => {
    const patterns: Array<[string, RegExp]> = [
      ["@ts-ignore", /@ts-ignore/],
      ["@ts-nocheck", /@ts-nocheck/],
      ["@ts-expect-error", /@ts-expect-error/],
      ["eslint-disable", /eslint-disable/],
      ["TODO", /\bTODO\b/],
      ["FIXME", /\bFIXME\b/],
      ["type-any annotation", /:\s*any\b|as any\b|<any>|\bany\[\]|Array<any>/],
      ["coming soon", /coming soon/i],
      ["lorem ipsum", /lorem ipsum/i],
      ["not implemented stub", /not implemented/i],
    ];

    for (const file of shippedFiles()) {
      const text = readText(file);
      for (const [name, regex] of patterns) expect(text, `${name} in ${file}`).not.toMatch(regex);
    }
  });

  it("no eval / new Function / document.write / innerHTML assignment in shipped source", () => {
    for (const file of shippedFiles()) {
      const text = readText(file);
      expect(text, file).not.toMatch(/\beval\s*\(/);
      expect(text, file).not.toMatch(/\bnew\s+Function\s*\(/);
      expect(text, file).not.toMatch(/\bdocument\.write(?:ln)?\s*\(/);
      expect(text, file).not.toMatch(/\binnerHTML\s*=/);
      expect(text, file).not.toMatch(/\binnerHTML\s*\+=/);
      expect(text, file).not.toMatch(/\.insertAdjacentHTML\s*\(/);
      expect(text, file).not.toMatch(/\.outerHTML\s*=/);
      expect(text, file).not.toMatch(/dangerouslySetInnerHTML/);
    }
  });

  it("no network APIs in shipped source; scripts http(s) only the two FACEIT match patterns", () => {
    // CI publish scripts (scripts/publish/) are the one deliberate exception:
    // they run only in GitHub Actions, never in the extension bundle, and
    // their whole job is calling store APIs. The fetch ban still covers
    // src/ and every other script, and publish URLs get their own allowlist.
    const isPublishScript = (file: string) => file.includes(`${sep}publish${sep}`);
    for (const file of shippedFiles().filter((f) => !isPublishScript(f))) {
      const text = readText(file);
      expect(text, file).not.toMatch(/\bfetch\s*\(/);
      expect(text, file).not.toMatch(/\bXMLHttpRequest\b/);
      expect(text, file).not.toMatch(/\bWebSocket\b/);
      expect(text, file).not.toMatch(/\bEventSource\b/);
      expect(text, file).not.toMatch(/\bsendBeacon\s*\(/);
      expect(text, file).not.toMatch(/\bimportScripts\s*\(/);
    }

    for (const file of scriptFiles()) {
      const urls = [...readText(file).matchAll(/https?:\/\/[^\s"']+/g)].flatMap((m) => (m[0] ? [m[0]] : []));
      // xb changed this contract deliberately: self-hosted update manifests
      // need their real Pages/GitHub URLs in the build scripts (never in
      // shipped src/. the google.com string is the Omaha XML namespace
      // identifier Chrome matches on, not a fetched URL). Everything else
      // stays FACEIT-patterns only. Publish scripts may additionally name
      // the two store API bases their CI job exists to call.
      const allowedScriptUrls = isPublishScript(file)
        ? [
            "https://addons.mozilla.org/api/v5",
            "https://api.addons.microsoftedge.microsoft.com",
            "https://api.addons.microsoftedge.microsoft.com/.default",
            "https://login.microsoftonline.com",
          ]
        : [
            "https://www.faceit.com/*",
            "https://faceit.com/*",
            "https://bejiihiu.github.io/faceit-sidebar-rail",
            "https://bejiihiu.github.io/faceit-sidebar-rail/updates/chrome/updates.xml",
            "https://bejiihiu.github.io/faceit-sidebar-rail/updates/firefox/update.json",
            'https://github.com/${GITHUB_REPOSITORY}/releases/download/v${version}/${fileName}`;',
            "http://www.google.com/update2/response",
          ];
      for (const url of urls) {
        expect(allowedScriptUrls, `${file} ${url}`).toContain(url);
      }
    }

    // popup-footer github link (1.2.2) is the one deliberate exception:
    // a plain anchor href the user clicks, never fetched. Every other
    // http(s) string stays banned from shipped source.
    const allowedSrcUrls = ["https://github.com/bejiihiu/faceit-sidebar-rail"];
    for (const file of srcFiles()) {
      const urls = [...readText(file).matchAll(/https?:\/\/[^\s"']+/g)].flatMap((m) => (m[0] ? [m[0]] : []));
      for (const url of urls) {
        expect(allowedSrcUrls, `${file} ${url}`).toContain(url);
      }
    }
  });

  it("chrome API allowlist in src: storage + read-only runtime.getManifest/getURL only; no tabs/scripting/webRequest/cookies/identity/browsingData", () => {
    for (const file of srcFiles().filter((f) => /\.(?:ts|tsx)$/.test(f))) {
      const text = readText(file);
      // popup header legitimately reads manifest version + icon URL via the
      // two read-only runtime helpers (no permission, no page data); every
      // other chrome.* namespace/member stays forbidden
      expect(text, file).not.toMatch(/chrome\.runtime(?!\.(?:getManifest|getURL)\b)/);
      const namespaces = [...text.matchAll(/\bchrome\.([A-Za-z0-9_]+)/g)].flatMap((m) => (m[1] ? [m[1]] : []));
      for (const namespace of namespaces) {
        expect(["storage", "runtime"], `${file} ${namespace}`).toContain(namespace);
      }
      for (const api of [
        "chrome.tabs",
        "chrome.scripting",
        "chrome.webRequest",
        "chrome.cookies",
        "chrome.identity",
        "chrome.browsingData",
        "chrome.declarativeNetRequest",
        "chrome.downloads",
        "chrome.history",
      ]) {
        expect(text, `${api} in ${file}`).not.toContain(api);
      }
      expect(text, file).not.toMatch(/chrome\.storage\.(?:local|managed|session)\b/);
    }
  });
});

describe("single-source shared contracts (no duplicated clamp/storage logic)", () => {
  it("clampInt-like Math.min+Math.max+Math.round only in src/shared/clamp.ts; literal 2000 only in settings range + i18n display copy", () => {
    const clampFiles = srcFiles().filter((file) => {
      const text = readText(file);
      return text.includes("Math.min") && text.includes("Math.max") && text.includes("Math.round");
    });
    expect(clampFiles.map((f) => f.replace(srcRoot, "src").split(sep).join("/")).sort()).toEqual(["src/shared/clamp.ts"]);

    // the range constant lives in settings.ts; i18n.ts only mentions 2000 in
    // user-facing range copy ("Enter a value from 0 to 2000"), never in logic
    const filesWith2000 = srcFiles().filter((file) => readText(file).includes("2000"));
    expect(filesWith2000.map((f) => f.replace(srcRoot, "src").split(sep).join("/")).sort()).toEqual([
      "src/popup/i18n.ts",
      "src/shared/settings.ts",
    ]);
  });

  it("chrome.storage + SETTINGS_KEY literal only in src/shared/settings.ts; popup/content go through helpers", () => {
    for (const file of srcFiles().filter((f) => /\.(?:ts|tsx)$/.test(f))) {
      const rel = file.replace(srcRoot, "src").split(sep).join("/");
      const text = readText(file);
      if (rel === "src/shared/settings.ts") continue;
      expect(text, rel).not.toContain("chrome.storage");
      expect(text, rel).not.toContain('"settings"');
      expect(text, rel).not.toContain("'settings'");
    }
    expect(readText(resolve(srcRoot, "shared", "settings.ts"))).toContain('export const SETTINGS_KEY = "settings"');
  });

  it("FACEIT selector discipline: JS discovery via [data-slot=sidebar], CSS keys off data-faceit-rail-* attrs, no class selectors", () => {
    const contentTs = readText(resolve(srcRoot, "content", "index.ts"));
    const railEngineTs = readText(resolve(srcRoot, "content", "rail-engine.ts"));
    const contentCss = readText(resolve(srcRoot, "content", "content.css"));
    expect(contentTs).not.toMatch(/querySelector/);
    expect(contentTs).not.toMatch(/classList/);
    expect(contentTs).not.toMatch(/getElementsByClassName/);
    // discovery lives in the engine: stable data-slot anchor + structural
    // relations, never hashed per-deploy classes
    expect(railEngineTs).toContain(`'aside[data-slot="sidebar"]'`);
    expect(railEngineTs).not.toMatch(/getElementsByClassName/);
    expect(contentCss).not.toMatch(/(^|[\s,>+~])\.[A-Za-z_-]/m); // no class selectors
    expect(contentCss).toContain('[data-faceit-rail="on"]');
    expect(contentCss).toContain('[data-faceit-rail-open="on"]');
    // CSS must not target FACEIT's sidebar directly; the engine tags the
    // wrapper/shell with our own attrs and CSS keys off those instead
    expect(contentCss).not.toContain('[data-slot="sidebar"]');
  });
});

describe("git tracked-file hygiene", () => {
  it("ls-files contains no workspace folder, no built output, no env/key/zip/map/log artifacts", () => {
    const tracked = trackedFiles();
    expect(tracked.length).toBeGreaterThan(30);

    for (const path of tracked) {
      expect(path.startsWith("notes/") || path === "notes", path).toBe(false);
      expect(path.startsWith("dist/") || path === "dist", path).toBe(false);
      expect(path.startsWith("release/") || path === "release", path).toBe(false);
      expect(path.startsWith("node_modules/"), path).toBe(false);
      expect(path === ".env" || path.startsWith(".env.") && path !== ".env.example", path).toBe(false);
      expect(path.endsWith(".pem"), path).toBe(false);
      expect(path.endsWith(".zip") || path.endsWith(".crx"), path).toBe(false);
      expect(path.endsWith(".map"), path).toBe(false);
      expect(path.endsWith(".log"), path).toBe(false);
      expect(path === "IDEA.md", path).toBe(false);
      expect(path.includes("/.git/"), path).toBe(false);
    }
  });

  it("no workspace-folder mentions in tracked non-test files (except .gitignore protections themselves)", () => {
    for (const path of trackedFiles()) {
      if (path.startsWith("tests/") || path === ".gitignore") continue;
      if (extname(path) === ".png") continue;
      const text = readText(resolve(repoRoot, path));
      expect(text, path).not.toContain("notes/");
      expect(text, path).not.toContain("IDEA.md");
    }
  });

  it("tracked text files (excl tests) pass secret shapes + literal-word triage", () => {
    for (const path of trackedFiles()) {
      if (path.startsWith("tests/")) continue; // tests intentionally carry hostile/pattern strings
      if (extname(path) === ".png") continue;
      const text = readText(resolve(repoRoot, path));
      expect(findSecretShapes(text), path).toEqual([]);
      const unbenign = scanLiteralWords(text).filter((hit) => !hit.benign);
      expect(
        unbenign.map((hit) => `${hit.word}: ${hit.snippet.replace(/\s+/g, " ").slice(0, 120)}`),
        path,
      ).toEqual([]);
    }
  });

  it("git diff --check clean (tracked working-tree + staged whitespace)", () => {
    // spawnSync so a nonzero status fails with output instead of a thrown stack slice
    const worktree = spawnSync("git", ["diff", "--check"], { cwd: repoRoot, encoding: "utf8" });
    expect(worktree.status, worktree.stderr || worktree.stdout).toBe(0);
    const staged = spawnSync("git", ["diff", "--cached", "--check"], { cwd: repoRoot, encoding: "utf8" });
    expect(staged.status, staged.stderr || staged.stdout).toBe(0);
  });
});

describe(".gitignore protections", () => {
  function checkIgnored(path: string): boolean {
    const result = spawnSync("git", ["check-ignore", "-q", "--", path], { cwd: repoRoot, encoding: "utf8" });
    return result.status === 0;
  }

  it("protects workspace folder, dist, release, node_modules, env files, pem/zip/crx keys+artifacts", () => {
    const pkg = readJson(resolve(repoRoot, "package.json"));
    const pkgVersion = isRecord(pkg) && typeof pkg.version === "string" ? pkg.version : "0.0.0";
    const ignored = [
      "notes/README.md",
      "dist/manifest.json",
      `release/faceit-sidebar-rail-${pkgVersion}.zip`,
      "node_modules/react/index.js",
      ".env",
      ".env.local",
      ".env.production",
      "IDEA.md",
      "private.pem",
      "private.key",
      "cert.p12",
      "cert.pfx",
      "cert.crt",
      "archive.zip",
      "extension.crx",
      "coverage/lcov.info",
    ];
    for (const path of ignored) expect(checkIgnored(path), path).toBe(true);

    const notIgnored = [".env.example", "src/shared/settings.ts", "tests/rel-hygiene.test.ts"];
    for (const path of notIgnored) expect(checkIgnored(path), path).toBe(false);
  });

  it(".gitignore text lists the required protections; example env is the only negation", () => {
    const text = readText(resolve(repoRoot, ".gitignore"));
    for (const expected of ["node_modules/", "dist/", "*.zip", "*.crx", "*.pem", "*.key", "*.p12", "*.pfx", "*.crt", ".env", ".env.*", "coverage/", "release/"]) {
      expect(text, expected).toContain(expected);
    }
    expect(text).toContain("!.env.example");
  });
});

describe("dependency + license hygiene (static; live audit/ci/outdated are gate reports)", () => {
  it("MIT license field + LICENSE text; no lifecycle install scripts; no remote-fetch scripts", () => {
    const pkg = readJson(resolve(repoRoot, "package.json"));
    expect(isRecord(pkg)).toBe(true);
    if (!isRecord(pkg)) throw new Error("package.json is not an object");
    expect(pkg.license).toBe("MIT");
    expect(pkg.name).toBe("faceit-sidebar-rail");
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+/);

    const licenseText = readText(resolve(repoRoot, "LICENSE"));
    expect(licenseText).toContain("MIT License");
    expect(licenseText).toContain("Permission is hereby granted");

    const scripts = isRecord(pkg.scripts) ? pkg.scripts : {};
    const lifecycle = [
      "preinstall",
      "install",
      "postinstall",
      "prepare",
      "prepublish",
      "prepublishOnly",
      "prepack",
      "postpack",
      "preversion",
      "postversion",
    ];
    for (const hook of lifecycle) expect(scripts, hook).not.toHaveProperty(hook);
    for (const [name, value] of Object.entries(scripts)) {
      expect(typeof value, name).toBe("string");
      expect(value as string, name).not.toMatch(/curl|wget|https?:\/\//i);
    }
  });

  it("runtime deps exactly react+react-dom; lockfile in sync statically; all tarballs npmjs https", () => {
    const pkg = readJson(resolve(repoRoot, "package.json"));
    const lock = readJson(resolve(repoRoot, "package-lock.json"));
    if (!isRecord(pkg) || !isRecord(lock)) throw new Error("package/lockfile is not an object");

    const dependencies = isRecord(pkg.dependencies) ? pkg.dependencies : {};
    const devDependencies = isRecord(pkg.devDependencies) ? pkg.devDependencies : {};
    expect(Object.keys(dependencies).sort()).toEqual(["react", "react-dom"]);

    expect(lock.lockfileVersion).toBe(3);
    expect(lock.name).toBe(pkg.name);
    expect(lock.version).toBe(pkg.version);
    const packages = isRecord(lock.packages) ? lock.packages : {};
    const rootEntry = packages[""];
    expect(isRecord(rootEntry)).toBe(true);
    if (!isRecord(rootEntry)) throw new Error("lockfile root entry missing");
    expect(rootEntry.name).toBe(pkg.name);
    expect(rootEntry.version).toBe(pkg.version);
    expect(rootEntry.dependencies).toEqual(dependencies);
    expect(rootEntry.devDependencies).toEqual(devDependencies);

    for (const [path, entry] of Object.entries(packages)) {
      if (!isRecord(entry)) continue;
      if (typeof entry.resolved === "string") {
        expect(entry.resolved.startsWith("https://registry.npmjs.org/"), `${path} ${entry.resolved}`).toBe(true);
      }
      if (typeof entry.version === "string") {
        expect(entry.version, path).toMatch(/^\d+\.\d+\.\d+/);
      }
    }
  });

  it("test files are not shipped: dist contains no test/spec files", () => {
    const emitted = listFiles(dist);
    expect(emitted.length).toBeGreaterThan(0);
    for (const file of emitted) {
      expect(file, file).not.toMatch(/\.test\.(?:ts|tsx|js|mjs)$/);
      expect(file, file).not.toContain(`${sep}tests${sep}`);
    }
  });
});
