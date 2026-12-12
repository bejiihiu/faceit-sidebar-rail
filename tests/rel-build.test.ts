// Area E (build): emitted MV3 manifest + classic content + CSS + assets + locales + safe output.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { withRepoBuildLock } from "./rel-lock";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");
const dist = resolve(repoRoot, "dist");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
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

function relativePosix(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

function expectSafeRelative(reference: unknown, field: string): string {
  expect(typeof reference, field).toBe("string");
  const value = reference as string;
  expect(value.length, field).toBeGreaterThan(0);
  expect(isAbsolute(value), field).toBe(false);
  expect(value.startsWith("/"), field).toBe(false);
  expect(value.startsWith("\\"), field).toBe(false);
  expect(value.includes("\\"), field).toBe(false);
  expect(value.includes("\0"), field).toBe(false);
  expect(/^[a-z]+:/i.test(value), field).toBe(false); // no external/absolute URLs or schemes
  expect(/^[a-zA-Z]:/.test(value), field).toBe(false); // no Windows drive
  const segments = value.split("/");
  expect(segments.includes(".."), field).toBe(false);
  expect(segments.includes("."), field).toBe(false);
  expect(segments.includes(""), field).toBe(false); // no double slashes; extension paths are flat/nested clean
  const resolvedTarget = resolve(dist, value);
  const rel = relative(dist, resolvedTarget);
  expect(rel.startsWith("..") || isAbsolute(rel), field).toBe(false);
  expect(rel === "", field).toBe(false);
  return value;
}

function pngInfo(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, PNG_SIGNATURE.length).compare(PNG_SIGNATURE), path).toBe(0);
  expect(bytes.length, path).toBeGreaterThan(24);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function referencedManifestFiles(manifest: Record<string, unknown>): string[] {
  const references: string[] = [];

  const action = isRecord(manifest.action) ? manifest.action : {};
  if (typeof action.default_popup === "string") references.push(action.default_popup);
  if (typeof action.default_icon === "string") references.push(action.default_icon);
  else if (isRecord(action.default_icon)) {
    for (const icon of Object.values(action.default_icon)) if (typeof icon === "string") references.push(icon);
  }

  if (isRecord(manifest.icons)) {
    for (const icon of Object.values(manifest.icons)) if (typeof icon === "string") references.push(icon);
  }

  if (Array.isArray(manifest.content_scripts)) {
    for (const rawScript of manifest.content_scripts) {
      if (!isRecord(rawScript)) continue;
      if (Array.isArray(rawScript.js)) for (const p of rawScript.js) if (typeof p === "string") references.push(p);
      if (Array.isArray(rawScript.css)) for (const p of rawScript.css) if (typeof p === "string") references.push(p);
    }
  }

  if (typeof manifest.options_page === "string") references.push(manifest.options_page);
  return references;
}

function msgReferences(value: unknown): string[] {
  if (typeof value === "string") {
    return [...value.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)].flatMap((m) => (m[1] ? [m[1]] : []));
  }
  if (Array.isArray(value)) return value.flatMap(msgReferences);
  if (isRecord(value)) return Object.values(value).flatMap(msgReferences);
  return [];
}

function shippedSourceFiles(): string[] {
  return [
    ...listFiles(resolve(repoRoot, "src")),
    ...listFiles(resolve(repoRoot, "scripts")),
  ].filter((file) => /\.(?:ts|tsx|js|mjs|css|html)$/.test(file));
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

let manifest: Record<string, unknown>;
let packageJson: Record<string, unknown>;

beforeAll(() => {
  withRepoBuildLock(repoRoot, () => {
    execFileSync(process.execPath, [resolve(repoRoot, "scripts", "build.mjs")], {
      cwd: repoRoot,
      stdio: "pipe",
      env: { ...process.env, NODE_ENV: "production" },
    });
  });
  const rawManifest = readJson(resolve(dist, "manifest.json"));
  if (!isRecord(rawManifest)) throw new Error("manifest.json is not an object");
  manifest = rawManifest;
  const rawPackage = readJson(resolve(repoRoot, "package.json"));
  if (!isRecord(rawPackage)) throw new Error("package.json is not an object");
  packageJson = rawPackage;
});

describe("emitted MV3 manifest", () => {
  it("required fields + validity + version matching package.json + safe relative references", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe("__MSG_extensionName__");
    expect(manifest.description).toBe("__MSG_extensionDescription__");
    expect(typeof manifest.version).toBe("string");
    expect(manifest.version as string).toMatch(SEMVER);
    expect(manifest.version).toBe(packageJson.version);
    expect(manifest.default_locale).toBe("en");
    expect(existsSync(resolve(repoRoot, "_locales", "en", "messages.json"))).toBe(true);
    expect(existsSync(resolve(dist, "_locales", "en", "messages.json"))).toBe(true);

    for (const reference of referencedManifestFiles(manifest)) {
      const safe = expectSafeRelative(reference, "manifest reference");
      expect(existsSync(resolve(dist, safe)), safe).toBe(true);
      expect(statSync(resolve(dist, safe)).isFile(), safe).toBe(true);
    }

    if (manifest.minimum_chrome_version !== undefined) {
      expect(typeof manifest.minimum_chrome_version).toBe("string");
      expect(manifest.minimum_chrome_version as string).toMatch(/^\d+(?:\.\d+){0,3}$/);
    }
  });

  it("name/description __MSG__ keys exist in every shipped locale", () => {
    const references = msgReferences(manifest);
    expect(references).toContain("extensionName");
    expect(references).toContain("extensionDescription");
    expect(manifest.name).toMatch(/^__MSG_[A-Za-z0-9_@]+__$/);
    expect(manifest.description).toMatch(/^__MSG_[A-Za-z0-9_@]+__$/);

    const localesRoot = resolve(dist, "_locales");
    const localeDirs = readdirSync(localesRoot, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(localeDirs.map((e) => e.name).sort()).toEqual(["en", "ru"]);
    expect(localeDirs.map((e) => e.name)).toContain(manifest.default_locale);

    for (const dir of localeDirs) {
      const raw = readJson(resolve(localesRoot, dir.name, "messages.json"));
      expect(isRecord(raw)).toBe(true);
      const catalogue = isRecord(raw) ? raw : {};
      // Chrome message names are case-insensitive
      const keys = Object.keys(catalogue).map((k) => k.toLowerCase());
      for (const key of references) expect(keys, `${dir.name}.${key}`).toContain(key.toLowerCase());
    }
  });

  it("least privilege: permissions == ['storage']; no extra capabilities; no remote refs; no CSP weakening", () => {
    expect(manifest.permissions).toEqual(["storage"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(manifest, "host_permissions")).toBe(false);
    expect(manifest.optional_permissions).toBeUndefined();
    expect(manifest.web_accessible_resources).toBeUndefined();
    expect(manifest.content_security_policy).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();
    expect(manifest.content_scripts).toEqual([
      expect.objectContaining({ matches: ["https://www.faceit.com/*", "https://faceit.com/*"] }),
    ]);
    // exact origin list, no other site injection
    const scripts = manifest.content_scripts as Array<Record<string, unknown>>;
    expect(scripts[0]?.matches).toEqual(["https://www.faceit.com/*", "https://faceit.com/*"]);
  });

  it("content scripts: exactly one classic document_start FACEIT script; no all_frames/world/document_idle/MAIN; hideDelay irrelevant", () => {
    expect(Array.isArray(manifest.content_scripts)).toBe(true);
    const scripts = manifest.content_scripts as Array<Record<string, unknown>>;
    expect(scripts).toHaveLength(1);
    const script = scripts[0];
    if (!script) throw new Error("no content script");

    expect(script.run_at).toBe("document_start");
    expect(script.run_at).not.toBe("document_idle");
    expect(script.run_at).not.toBe("document_end");
    expect(script.all_frames).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(script, "all_frames")).toBe(false);
    expect(script.world).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(script, "world")).toBe(false);
    expect(script.world).not.toBe("MAIN");
    expect(script.match_about_blank).toBeUndefined();
    expect(script.match_origin_as_fallback).toBeUndefined();
    expect(script.js).toEqual(["content.js"]);
    expect(script.css).toEqual(["content.css"]);
  });

  it("icons 16/32/48/128 real PNG + dimensions match key + no sourcemaps + popup action", () => {
    expect(isRecord(manifest.icons)).toBe(true);
    const icons = isRecord(manifest.icons) ? manifest.icons : {};
    expect(Object.keys(icons).sort()).toEqual(["128", "16", "32", "48"].sort());

    for (const size of [16, 32, 48, 128]) {
      const reference = icons[String(size)];
      const safe = expectSafeRelative(reference, `icons.${size}`);
      expect(extname(safe)).toBe(".png");
      const info = pngInfo(resolve(dist, safe));
      expect(info.width, `icons.${size}.width`).toBe(size);
      expect(info.height, `icons.${size}.height`).toBe(size);
    }

    const action = isRecord(manifest.action) ? manifest.action : {};
    expect(action.default_popup).toBe("popup.html");
    expectSafeRelative(action.default_popup, "action.default_popup");
    expect(action.default_title).toBe("__MSG_extensionName__");
    expect(isRecord(action.default_icon)).toBe(true);
    const actionIcons = isRecord(action.default_icon) ? action.default_icon : {};
    expect(Object.keys(actionIcons).sort()).toEqual(["128", "16", "32", "48"].sort());
    for (const size of [16, 32, 48, 128]) {
      const reference = actionIcons[String(size)];
      const safe = expectSafeRelative(reference, `action.default_icon.${size}`);
      expect(safe).toBe(icons[String(size)]);
      const info = pngInfo(resolve(dist, safe));
      expect(info.width, `action.default_icon.${size}.width`).toBe(size);
      expect(info.height, `action.default_icon.${size}.height`).toBe(size);
    }

    const emitted = listFiles(dist).map((f) => relativePosix(dist, f));
    expect(emitted.some((name) => name.endsWith(".map"))).toBe(false);
    expect(emitted.some((name) => name.includes(".map"))).toBe(false);
    expect(emitted.some((name) => name === ".env" || name.includes("/.env"))).toBe(false);
    expect(emitted.some((name) => name.includes("notes/"))).toBe(false);
  });
});

describe("emitted content + stylesheet + popup contracts", () => {
  it("content.js is classic IIFE, not ESM; content.css separate; no Tailwind in content CSS", () => {
    const contentJs = readFileSync(resolve(dist, "content.js"), "utf8").trimStart();
    expect(contentJs.startsWith("(function()") || contentJs.startsWith("(function ()")).toBe(true);
    expect(contentJs.startsWith("import ")).toBe(false);
    expect(contentJs.startsWith("export ")).toBe(false);
    expect(contentJs).not.toContain("import.meta");

    expect(existsSync(resolve(dist, "content.css"))).toBe(true);
    const contentCss = readFileSync(resolve(dist, "content.css"), "utf8");
    expect(contentCss).not.toContain("@tailwind");
    expect(contentCss).not.toContain("@import \"tailwindcss\"");
    expect(contentCss).not.toContain("@import 'tailwindcss'");
    expect(contentCss).not.toContain("@theme");
    expect(contentCss).not.toContain("@apply");
    expect(contentCss).not.toContain("@plugin");

    // popup CSS uses Tailwind v4 + shared tokens
    const popupCss = readFileSync(resolve(repoRoot, "src", "popup", "popup.css"), "utf8");
    expect(popupCss).toContain("@import \"tailwindcss\";");
    expect(popupCss).toContain("@import \"../styles/tokens.css\";");
  });

  it("no remote http(s) references in emitted JS/CSS/HTML resource positions; no remote assets", () => {
    const emitted = listFiles(dist).filter((file) => /\.(?:js|css|html)$/i.test(file));
    for (const file of emitted) {
      const text = readFileSync(file, "utf8");
      const rel = relativePosix(dist, file);
      // React embeds doc/error URLs inside diagnostic strings; what matters is remote *resource* refs.
      expect(text, rel).not.toMatch(/url\(\s*["']?https?:\/\//i);
      expect(text, rel).not.toMatch(/@import\s+["']https?:\/\//i);
      expect(text, rel).not.toMatch(/(?:src|href|action|formaction|poster|data)\s*=\s*["']https?:\/\//i);
      expect(text, rel).not.toMatch(/(?:src|href|action|formaction|poster|data)\s*:\s*["']https?:\/\//i); // object shorthand
      expect(text, rel).not.toMatch(/\bfetch\s*\(\s*["'`]https?:\/\//i);
      expect(text, rel).not.toMatch(/\bimport\s*\(\s*["'`]https?:\/\//i);
      expect(text, rel).not.toMatch(/\bimportScripts\s*\(\s*["'`]https?:\/\//i);
      expect(text, rel).not.toMatch(/\bXMLHttpRequest\b[\s\S]{0,200}https?:\/\//i);
      expect(text, rel).not.toMatch(/<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//i);
      expect(text, rel).not.toMatch(/<link\b[^>]*\bhref\s*=\s*["']https?:\/\//i);
      expect(text, rel).not.toMatch(/<(?:img|iframe|audio|video|source|embed)\b[^>]*\bsrc\s*=\s*["']https?:\/\//i);
      expect(text, rel).not.toMatch(/<(?:img|iframe|audio|video|source|embed)\b[^>]*\b(?:srcset|data-src)\s*=\s*["']https?:\/\//i);
    }
  });

  it("no eval, no new Function, no document.write, no innerHTML injection in own code; no unsafe shipped APIs", () => {
    const ownEmitted = [resolve(dist, "content.js"), ...listFiles(resolve(repoRoot, "src"))];
    const sourceFiles = shippedSourceFiles();
    const files = [...new Set([...sourceFiles, ...ownEmitted])].filter((f) => existsSync(f));

    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const rel = relative(repoRoot, file);
      expect(text, rel).not.toMatch(/\beval\s*\(/);
      expect(text, rel).not.toMatch(/\bnew\s+Function\s*\(/);
      expect(text, rel).not.toMatch(/\bdocument\.write(?:ln)?\s*\(/);
      expect(text, rel).not.toMatch(/@ts-ignore/);
      expect(text, rel).not.toMatch(/\beslint-disable\b/);
      expect(text, rel).not.toMatch(/\bTODO\b/);
      if (file.includes(`${sep}src${sep}`) || file.endsWith(`${sep}content.js`)) {
        expect(text, rel).not.toMatch(/\binnerHTML\s*=/);
        expect(text, rel).not.toMatch(/\binnerHTML\s*\+=/);
        expect(text, rel).not.toMatch(/\.insertAdjacentHTML\s*\(/);
        expect(text, rel).not.toMatch(/\.outerHTML\s*=/);
        expect(text, rel).not.toMatch(/dangerouslySetInnerHTML/);
      }
    }

    // shipped network + chrome API boundary
    for (const file of shippedSourceFiles().filter((f) => /\.(?:ts|tsx)$/.test(f))) {
      const text = readFileSync(file, "utf8");
      const rel = relative(repoRoot, file);
      expect(text, rel).not.toMatch(/\bfetch\s*\(/);
      expect(text, rel).not.toMatch(/\bXMLHttpRequest\b/);
      expect(text, rel).not.toMatch(/\bWebSocket\b/);
      expect(text, rel).not.toMatch(/\bEventSource\b/);
      expect(text, rel).not.toMatch(/\bsendBeacon\s*\(/);
      expect(text, rel).not.toMatch(/\bnavigator\.sendBeacon\b/);

      for (const api of [
        "chrome.tabs",
        "chrome.scripting",
        "chrome.webRequest",
        "chrome.cookies",
        "chrome.identity",
        "chrome.browsingData",
      ]) {
        expect(text, `${rel} ${api}`).not.toContain(api);
      }

      // chrome.* allowlist: storage everywhere, plus exactly the two
      // read-only runtime helpers the popup header needs (manifest version
      // + extension icon URL). getManifest/getURL expose no page data and
      // need no permission; every other runtime member stays forbidden,
      // including bare/aliased chrome.runtime access.
      expect(text, `${rel} chrome.runtime.uses`).not.toMatch(
        /chrome\.runtime(?!\.(?:getManifest|getURL)\b)/,
      );
      const chromeUses = [...text.matchAll(/\bchrome\.([A-Za-z0-9_]+)/g)].flatMap((m) =>
        m[1] ? [m[1]] : [],
      );
      for (const namespace of chromeUses) {
        expect(["storage", "runtime"], `${rel} ${namespace}`).toContain(namespace);
      }
    }
  });
});

describe("_locales copy completeness", () => {
  it("dist _locales == source _locales recursively byte-for-byte", () => {
    const sourceRoot = resolve(repoRoot, "_locales");
    const distRoot = resolve(dist, "_locales");
    const sourceFiles = listFiles(sourceRoot).map((f) => relativePosix(sourceRoot, f)).sort();
    const distFiles = listFiles(distRoot).map((f) => relativePosix(distRoot, f)).sort();
    expect(distFiles).toEqual(sourceFiles);

    for (const name of sourceFiles) {
      expect(readFileSync(resolve(distRoot, name)).equals(readFileSync(resolve(sourceRoot, name))), name).toBe(true);
    }
  });
});
