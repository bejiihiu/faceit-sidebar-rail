import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

import {
  CHROME_UPDATE_URL,
  CHROMIUM_MIN_VERSION,
  FIREFOX_ANDROID_STRICT_MIN_VERSION,
  FIREFOX_STRICT_MIN_VERSION,
  FIREFOX_UPDATE_URL,
  GECKO_ID,
  TARGETS,
  parseTargetArg,
} from "./targets.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targetName = parseTargetArg(process.argv.slice(2));
const target = TARGETS[targetName];
const dist = resolve(root, target.outDir);

const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

const version = typeof pkg.version === "string" ? pkg.version : "";
if (!version) throw new Error("package.json needs a version");

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function buildManifest() {
  const manifest = {
    manifest_version: 3,
    name: "__MSG_extensionName__",
    description: "__MSG_extensionDescription__",
    version,
    default_locale: "en",
    permissions: ["storage"],
    icons: {
      16: "icons/icon-16.png",
      32: "icons/icon-32.png",
      48: "icons/icon-48.png",
      128: "icons/icon-128.png",
    },
    action: {
      default_popup: "popup.html",
      default_title: "__MSG_extensionName__",
      default_icon: {
        16: "icons/icon-16.png",
        32: "icons/icon-32.png",
        48: "icons/icon-48.png",
        128: "icons/icon-128.png",
      },
    },
    content_scripts: [
      {
        matches: ["https://www.faceit.com/*", "https://faceit.com/*"],
        run_at: "document_start",
        css: ["content.css"],
        js: ["content.js"],
      },
    ],
  };

  if (!target.firefox) {
    // chromium store builds: no update_url (the store owns updates), no
    // browser_specific_settings (chrome ignores it; keeps the manifest honest)
    manifest.minimum_chrome_version = CHROMIUM_MIN_VERSION;
    if (target.selfHosted) manifest.update_url = CHROME_UPDATE_URL;
  } else {
    // firefox: data_collection_permissions needs FF 140+, hence the floor.
    // chrome-only keys (minimum_chrome_version, top-level update_url) stay out.
    const gecko = {
      id: GECKO_ID,
      strict_min_version: FIREFOX_STRICT_MIN_VERSION,
      data_collection_permissions: { required: ["none"] },
    };
    if (target.selfHosted) gecko.update_url = FIREFOX_UPDATE_URL;
    manifest.browser_specific_settings = {
      gecko,
      gecko_android: { strict_min_version: FIREFOX_ANDROID_STRICT_MIN_VERSION },
    };
  }
  return manifest;
}

const manifest = buildManifest();

async function runBuild(configFile, emptyOutDir) {
  await build({
    configFile,
    logLevel: "warn",
    build: { outDir: dist, emptyOutDir },
  });
}

async function copyPublicExtras() {
  await mkdir(dist, { recursive: true });
  await cp(resolve(root, "public", "icons"), resolve(dist, "icons"), {
    recursive: true,
    force: true,
  });
  await cp(resolve(root, "_locales"), resolve(dist, "_locales"), {
    recursive: true,
    force: true,
  });
}

function referencedFiles(value) {
  const references = [];

  if (value.action?.default_popup) references.push(value.action.default_popup);

  if (value.action?.default_icon) {
    if (typeof value.action.default_icon === "string")
      references.push(value.action.default_icon);
    else references.push(...Object.values(value.action.default_icon));
  }

  for (const [size, iconPath] of Object.entries(value.icons ?? {})) {
    if (typeof iconPath !== "string") throw new Error(`icons.${size} must be a path`);
    references.push(iconPath);
  }

  for (const script of value.content_scripts ?? []) {
    references.push(...(script.css ?? []), ...(script.js ?? []));
  }

  if (value.options_page) references.push(value.options_page);
  if (value.background?.service_worker)
    references.push(value.background.service_worker);

  return references;
}

function insideDist(reference) {
  if (typeof reference !== "string" || reference.length === 0)
    throw new Error("Empty file reference");
  if (isAbsolute(reference) || reference.includes("\0"))
    throw new Error(`Unsafe file reference: ${reference}`);
  if (/^[a-z]+:/i.test(reference)) throw new Error(`External file reference: ${reference}`);

  const targetPath = resolve(dist, reference);
  const relativePath = relative(dist, targetPath);
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
    throw new Error(`File reference escapes dist: ${reference}`);
  }
  return targetPath;
}

async function assertFile(reference) {
  const targetPath = insideDist(reference);
  const info = await stat(targetPath).catch(() => undefined);
  if (!info?.isFile()) throw new Error(`Manifest references missing file: ${reference}`);

  if (reference.endsWith(".png")) {
    const bytes = await readFile(targetPath);
    if (bytes.subarray(0, PNG_SIGNATURE.length).compare(PNG_SIGNATURE) !== 0) {
      throw new Error(`Not a real PNG: ${reference}`);
    }
  }

  return targetPath;
}

async function assertLocales(writtenManifest) {
  const defaultLocale = writtenManifest.default_locale;
  if (!defaultLocale) throw new Error("default_locale is required when name uses __MSG__");

  for (const locale of [defaultLocale, "ru"]) {
    const messagesPath = resolve(dist, "_locales", locale, "messages.json");
    const messages = JSON.parse(await readFile(messagesPath, "utf8"));
    for (const key of ["extensionName", "extensionDescription"]) {
      if (
        typeof messages[key]?.message !== "string" ||
        messages[key].message.length === 0
      ) {
        throw new Error(`Missing localized message: ${locale}.${key}`);
      }
    }
  }
}

async function verifyManifestOutput() {
  const writtenManifest = JSON.parse(
    await readFile(resolve(dist, "manifest.json"), "utf8"),
  );

  for (const reference of referencedFiles(writtenManifest)) {
    await assertFile(reference);
  }

  const icons = writtenManifest.icons ?? {};
  for (const size of [16, 32, 48, 128]) {
    const reference = icons[size];
    if (typeof reference !== "string") throw new Error(`Missing icon size ${size}`);
    const bytes = await readFile(resolve(dist, reference));
    if (bytes.readUInt32BE(16) !== size || bytes.readUInt32BE(20) !== size) {
      throw new Error(`Icon ${reference} is not ${size}x${size}`);
    }
  }

  if (writtenManifest.content_scripts?.length !== 1)
    throw new Error("Expected one content script");
  await assertLocales(writtenManifest);

  // per-target manifest discipline, checked on what was actually written
  if (target.firefox) {
    if ("minimum_chrome_version" in writtenManifest) {
      throw new Error("firefox manifest must not carry minimum_chrome_version");
    }
    if ("update_url" in writtenManifest) {
      throw new Error("firefox update_url belongs under browser_specific_settings.gecko");
    }
    const gecko = writtenManifest.browser_specific_settings?.gecko;
    if (!gecko) throw new Error("firefox manifest is missing browser_specific_settings.gecko");
    if (target.selfHosted && gecko.update_url !== FIREFOX_UPDATE_URL) {
      throw new Error("firefox-selfhosted manifest has the wrong gecko update_url");
    }
    if (!target.selfHosted && "update_url" in gecko) {
      throw new Error("store firefox manifest must not carry an update_url");
    }
  } else {
    if ("browser_specific_settings" in writtenManifest) {
      throw new Error("chromium manifest must not carry browser_specific_settings");
    }
    if (target.selfHosted && writtenManifest.update_url !== CHROME_UPDATE_URL) {
      throw new Error("chrome-selfhosted manifest has the wrong update_url");
    }
    if (!target.selfHosted && "update_url" in writtenManifest) {
      throw new Error("store chromium manifest must not carry an update_url");
    }
  }
  for (const url of [writtenManifest.update_url, writtenManifest.browser_specific_settings?.gecko?.update_url]) {
    if (url !== undefined && (typeof url !== "string" || !url.startsWith("https://"))) {
      throw new Error(`update_url must be an https URL: ${url}`);
    }
  }
}

async function verifyEmittedAssets() {
  const emitted = (await readFile(resolve(dist, "content.js"), "utf8")).trimStart();
  if (emitted.startsWith("import ") || emitted.startsWith("export ")) {
    throw new Error("content.js must be a classic script, not an ES module");
  }

  const contentCss = await readFile(resolve(dist, "content.css"), "utf8");
  for (const forbidden of ["@tailwind", "@theme", "@apply", "@plugin"]) {
    if (contentCss.includes(forbidden)) {
      throw new Error(`content.css must not contain ${forbidden} (no Tailwind in content CSS)`);
    }
  }

  // popup asset refs must stay relative: packaged extension pages are not
  // served from a web root, in any of the three browsers.
  const popupHtml = await readFile(resolve(dist, "popup.html"), "utf8");
  if (/(?:src|href)="\//.test(popupHtml) || /(?:src|href)="https?:\/\//i.test(popupHtml)) {
    throw new Error("popup.html must reference only relative local assets");
  }
}

// popup first: it owns clearing the target dir, content second: it must not wipe popup output.
await runBuild(resolve(root, "vite.popup.config.ts"), true);
await runBuild(resolve(root, "vite.content.config.ts"), false);
await copyPublicExtras();

await writeFile(
  resolve(dist, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);
await verifyManifestOutput();
await verifyEmittedAssets();

console.log(`MV3 extension built in ${dist} (target: ${targetName})`);
