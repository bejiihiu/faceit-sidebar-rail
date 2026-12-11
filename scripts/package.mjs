import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const releaseDir = resolve(root, "release");

const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const version = typeof pkg.version === "string" ? pkg.version : "";
if (!version) throw new Error("package.json needs a version");

const outputPath = resolve(releaseDir, `faceit-sidebar-rail-${version}.zip`);

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(fullPath)));
    else if (entry.isFile()) files.push(fullPath);
  }

  return files;
}

function zipName(path) {
  const name = relative(dist, path).split(sep).join("/");
  if (
    !name ||
    name.startsWith("/") ||
    name.includes("\\") ||
    name.includes("\0")
  ) {
    throw new Error(`Unsafe zip entry name: ${name}`);
  }
  if (name.split("/").some((part) => part === ".." || part === "."))
    throw new Error(`Unsafe zip entry name: ${name}`);
  return name;
}

function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const dosTime = 0;
  const dosDate = 33; // 1980-01-01, the first DOS timestamp.

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const checksum = crc32(entry.data);
    const size = entry.data.length;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 names
    localHeader.writeUInt16LE(0, 8); // stored, not compressed
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBytes, entry.data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 names
    centralHeader.writeUInt16LE(0, 10); // stored, not compressed
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attributes
    centralHeader.writeUInt32LE(0, 38); // external attributes
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(Buffer.concat([centralHeader, nameBytes]));

    offset += localHeader.length + nameBytes.length + size;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

function findEndOfCentralDirectory(buffer) {
  const minimum = Math.max(0, buffer.length - 22 - 65535);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error("Zip end-of-central-directory record not found");
}

function readZipEntries(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  let offset = centralOffset;

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50)
      throw new Error("Bad central directory record");

    const method = buffer.readUInt16LE(offset + 10);
    const checksum = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString("utf8");

    if (method !== 0) throw new Error(`Expected stored zip entry: ${name}`);
    if (compressedSize !== uncompressedSize)
      throw new Error(`Stored size mismatch: ${name}`);
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50)
      throw new Error(`Bad local header: ${name}`);

    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    if (data.length !== uncompressedSize)
      throw new Error(`Truncated zip entry: ${name}`);
    if (crc32(data) !== checksum) throw new Error(`CRC mismatch: ${name}`);

    entries.push(name);
    offset += 46 + nameLength + extraLength + commentLength;
  }

  if (offset !== centralOffset + centralSize)
    throw new Error("Central directory size mismatch");
  if (new Set(entries).size !== entries.length)
    throw new Error("Duplicate zip entries");
  for (const name of entries) {
    if (
      name.startsWith("/") ||
      name.includes("\\") ||
      name.split("/").includes("..")
    ) {
      throw new Error(`Unsafe zip entry: ${name}`);
    }
  }

  return entries.sort();
}

const distInfo = await stat(dist).catch(() => undefined);
if (!distInfo?.isDirectory())
  throw new Error("dist/ is missing; run npm run build first");

const sourceFiles = (await listFiles(dist)).sort((a, b) =>
  zipName(a).localeCompare(zipName(b)),
);
const expectedNames = sourceFiles.map(zipName).sort();

const entries = [];
for (const file of sourceFiles) {
  entries.push({ name: zipName(file), data: await readFile(file) });
}

const zip = makeZip(entries);
const actualNames = readZipEntries(zip);

if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
  throw new Error(
    `Zip entries do not match dist files\nexpected ${JSON.stringify(expectedNames)}\nactual ${JSON.stringify(actualNames)}`,
  );
}
if (!actualNames.includes("manifest.json"))
  throw new Error("Zip is missing manifest.json");

await mkdir(releaseDir, { recursive: true });
await writeFile(outputPath, zip);

const writtenZip = await readFile(outputPath);
const writtenNames = readZipEntries(writtenZip);
if (JSON.stringify(writtenNames) !== JSON.stringify(expectedNames))
  throw new Error("Written zip verification failed");

console.log(`packaged ${actualNames.length} files into ${outputPath}`);
