// Emits the Pages-hosted update manifests (committed under updates/).
// Binaries themselves are GitHub Release assets; these files only point at
// them. Firefox reads addons.<id>.updates[] (applications.gecko, not
// browser_specific_settings, in this file). Chrome reads the Omaha-style
// gupdate XML; current Chromium parses hash_sha256 (safe_manifest_parser.cc)
// while older tooling reads the legacy codehash name, so both carry the same
// SHA-256 of the exact .crx bytes.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  CHROME_UPDATE_XMLNS,
  FIREFOX_STRICT_MIN_VERSION,
  GECKO_ID,
  releaseAssetUrl,
} from "./targets.mjs";
import { deriveExtensionId, extensionIdFromCrxId, parseCrx } from "./pack-crx.mjs";

export function firefoxUpdateDocument(version) {
  return {
    addons: {
      [GECKO_ID]: {
        updates: [
          {
            version,
            update_link: releaseAssetUrl(
              version,
              `faceit-sidebar-rail-${version}-firefox-selfhosted.xpi`,
            ),
            applications: { gecko: { strict_min_version: FIREFOX_STRICT_MIN_VERSION } },
          },
        ],
      },
    },
  };
}

function escapeXmlAttr(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function chromeUpdatesXml(version, crxBytes) {
  const parsed = parseCrx(crxBytes);
  const proof = parsed.proofs[0];
  if (!proof) throw new Error("crx has no RSA proof to derive the appid from");
  const appid = deriveExtensionId(proof.publicKey);
  if (appid !== extensionIdFromCrxId(parsed.crxId)) {
    throw new Error("crx signed header id does not match its signing proof");
  }
  const hash = createHash("sha256").update(crxBytes).digest("hex");
  const codebase = releaseAssetUrl(
    version,
    `faceit-sidebar-rail-${version}-chrome.crx`,
  );
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gupdate xmlns="${CHROME_UPDATE_XMLNS}" protocol="2.0">`,
    `  <app appid="${escapeXmlAttr(appid)}">`,
    `    <updatecheck codebase="${escapeXmlAttr(codebase)}" version="${escapeXmlAttr(version)}" hash_sha256="${hash}" codehash="${hash}" size="${crxBytes.length}" />`,
    "  </app>",
    "</gupdate>",
    "",
  ];
  return { xml: lines.join("\n"), appid, hash };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    if (!["--channel", "--out-dir", "--crx"].includes(name)) {
      throw new Error(`unknown argument: ${arg}`);
    }
    const value = eq === -1 ? argv[i + 1] : arg.slice(eq + 1);
    if (!value) throw new Error(`${name} needs a value`);
    if (eq === -1) i += 1;
    args[name] = value;
  }
  return args;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  const version = typeof pkg.version === "string" ? pkg.version : "";
  if (!version) throw new Error("package.json needs a version");

  const args = parseArgs(process.argv.slice(2));
  const channel = args["--channel"] ?? "both";
  if (!["chrome", "firefox", "both"].includes(channel)) {
    throw new Error(`unknown channel: ${channel} (expected chrome, firefox or both)`);
  }
  const outDir = resolve(root, args["--out-dir"] ?? resolve(root, "updates"));

  if (channel === "firefox" || channel === "both") {
    const path = resolve(outDir, "firefox", "update.json");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(firefoxUpdateDocument(version), null, 2)}\n`, "utf8");
    console.log(`wrote ${path}`);
  }

  if (channel === "chrome" || channel === "both") {
    const crxPath = resolve(
      root,
      args["--crx"] ??
        resolve(root, "release", `faceit-sidebar-rail-${version}-chrome.crx`),
    );
    let crxBytes;
    try {
      crxBytes = await readFile(crxPath);
    } catch {
      throw new Error(
        `chrome update manifest needs a packed crx (not found: ${crxPath}); run npm run package:chrome-selfhosted first`,
      );
    }
    const path = resolve(outDir, "chrome", "updates.xml");
    await mkdir(dirname(path), { recursive: true });
    const { xml, appid } = chromeUpdatesXml(version, crxBytes);
    await writeFile(path, xml, "utf8");
    console.log(`wrote ${path} (appid ${appid})`);
  }
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  await main();
}
