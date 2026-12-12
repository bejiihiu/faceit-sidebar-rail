import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { TARGETS, parseTargetArg } from "./targets.mjs";
import { listFiles, makeZip, readZipEntries, zipEntryName } from "./zip.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targetName = parseTargetArg(process.argv.slice(2));
const target = TARGETS[targetName];
const dist = resolve(root, target.outDir);
const releaseDir = resolve(root, "release");

const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const version = typeof pkg.version === "string" ? pkg.version : "";
if (!version) throw new Error("package.json needs a version");

const distInfo = await stat(dist).catch(() => undefined);
if (!distInfo?.isDirectory()) {
  throw new Error(
    `${target.outDir}/ is missing; run npm run build -- --target ${targetName} first`,
  );
}

const sourceFiles = (await listFiles(dist)).sort((a, b) =>
  zipEntryName(dist, a).localeCompare(zipEntryName(dist, b)),
);
const expectedNames = sourceFiles.map((file) => zipEntryName(dist, file)).sort();

const entries = [];
for (const file of sourceFiles) {
  entries.push({ name: zipEntryName(dist, file), data: await readFile(file) });
}

const zip = makeZip(entries);
const actualNames = readZipEntries(zip);

if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
  throw new Error(
    `Zip entries do not match dist files\nexpected ${JSON.stringify(expectedNames)}\nactual ${JSON.stringify(actualNames)}`,
  );
}
if (!actualNames.includes("manifest.json")) throw new Error("Zip is missing manifest.json");

// edge keeps its legacy plain name (existing consumers/tests pin it) and also
// writes the explicit -edge name; xpi pairs are the same bytes as their zip.
const outputs = target.zipSuffixes.map(
  (suffix) => `faceit-sidebar-rail-${version}${suffix}.zip`,
);
if (target.xpiSuffix) outputs.push(`faceit-sidebar-rail-${version}${target.xpiSuffix}.xpi`);

await mkdir(releaseDir, { recursive: true });
for (const name of outputs) {
  const outputPath = resolve(releaseDir, name);
  await writeFile(outputPath, zip);
  const writtenZip = await readFile(outputPath);
  const writtenNames = readZipEntries(writtenZip);
  if (JSON.stringify(writtenNames) !== JSON.stringify(expectedNames)) {
    throw new Error("Written zip verification failed");
  }
  console.log(`packaged ${actualNames.length} files into ${outputPath}`);
}
