import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");

const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

const version = typeof pkg.version === "string" ? pkg.version : "";
if (!version) throw new Error("package.json needs a version");

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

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

async function runBuild(configFile) {
  await build({ configFile, logLevel: "warn" });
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
    if (typeof iconPath !== "string")
      throw new Error(`icons.${size} must be a path`);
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
  if (/^[a-z]+:/i.test(reference))
    throw new Error(`External file reference: ${reference}`);

  const target = resolve(dist, reference);
  const relativePath = relative(dist, target);
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
    throw new Error(`File reference escapes dist: ${reference}`);
  }
  return target;
}

async function assertFile(reference) {
  const target = insideDist(reference);
  const info = await stat(target).catch(() => undefined);
  if (!info?.isFile())
    throw new Error(`Manifest references missing file: ${reference}`);

  if (reference.endsWith(".png")) {
    const bytes = await readFile(target);
    if (bytes.subarray(0, PNG_SIGNATURE.length).compare(PNG_SIGNATURE) !== 0) {
      throw new Error(`Not a real PNG: ${reference}`);
    }
  }

  return target;
}

async function assertLocales() {
  const defaultLocale = manifest.default_locale;
  if (!defaultLocale)
    throw new Error("default_locale is required when name uses __MSG__");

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
    if (typeof icons[size] !== "string")
      throw new Error(`Missing icon size ${size}`);
  }

  if (writtenManifest.content_scripts?.length !== 1)
    throw new Error("Expected one content script");
  await assertLocales();
}

// popup first: it owns clearing dist, content second: it must not wipe popup output.
await runBuild(resolve(root, "vite.popup.config.ts"));
await runBuild(resolve(root, "vite.content.config.ts"));
await copyPublicExtras();

await writeFile(
  resolve(dist, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);
await verifyManifestOutput();

const emitted = (
  await readFile(resolve(dist, "content.js"), "utf8")
).trimStart();
if (emitted.startsWith("import ") || emitted.startsWith("export ")) {
  throw new Error("content.js must be a classic script, not an ES module");
}

console.log(`MV3 extension built in ${dist}`);
