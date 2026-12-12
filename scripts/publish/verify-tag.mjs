// Gate step: the pushed tag must be exactly v<package.json version>.
// Runs before `npm ci` (pure node:fs only), so a mismatched tag fails the
// whole release in seconds and no publish job can start.
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  PublishError,
  assertTagMatchesVersion,
  invokedDirectly,
} from "./publish-util.mjs";

export async function verifyTag(tag, packageJsonPath) {
  const pkg = JSON.parse(await readFile(packageJsonPath, "utf8"));
  const version = typeof pkg.version === "string" ? pkg.version : "";
  if (!version) throw new PublishError("package.json needs a version");
  assertTagMatchesVersion(tag, version);
  return version;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const tag =
    process.argv[2] ??
    process.env.TAG_NAME ??
    process.env.GITHUB_REF_NAME ??
    "";
  const version = await verifyTag(tag, resolve(root, "package.json"));
  console.log(`tag ${tag} matches package.json version ${version}`);
}

if (invokedDirectly(import.meta.url)) {
  await main();
}
