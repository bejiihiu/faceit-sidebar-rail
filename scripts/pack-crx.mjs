// CRX3 packer for self-hosted Chrome installs.
//
// Layout (Chromium components/crx_file/crx3.proto + crx_creator.cc):
//   "Cr24" | LE32 version=3 | LE32 header_len | CrxFileHeader protobuf | zip
// The single RSA proof signs
//   "CRX3 SignedData\0" | LE32(len(signed_header_data)) | signed_header_data | zip
// with RSA PKCS#1 v1.5 + SHA-256 (Chromium's RSA_PKCS1_SHA256 signer; the
// .proto comment says PSS but crx_creator.cc is what Chrome actually runs).
// signed_header_data is a SignedData protobuf holding crx_id: the first 16
// bytes of SHA-256(SPKI DER) of the signing key. That id (nibbles -> a-p) is
// the extension id Chrome derives for the packed install, which is why the
// shipped manifest needs no `key` field for the packed/self-hosted channel
// (`key` only pins the id of an unpacked dev install).
import { generateKeyPairSync, createHash, constants, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { TARGETS } from "./targets.mjs";
import { listFiles, makeZip, readZipEntries, zipEntryName } from "./zip.mjs";

const SIGNATURE_CONTEXT = Buffer.from("CRX3 SignedData\0", "utf8");

function encodeVarint(value) {
  const bytes = [];
  let rest = value;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte += 128;
    bytes.push(byte);
  } while (rest > 0);
  return Buffer.from(bytes);
}

function encodeBytesField(fieldNumber, data) {
  return Buffer.concat([
    encodeVarint(fieldNumber * 8 + 2),
    encodeVarint(data.length),
    data,
  ]);
}

function decodeVarint(buffer, start) {
  let value = 0;
  let shift = 1;
  let pos = start;
  for (;;) {
    const byte = buffer[pos];
    if (byte === undefined) throw new Error("Truncated protobuf varint");
    value += (byte % 128) * shift;
    pos += 1;
    if (byte < 128) return { value, next: pos };
    shift *= 128;
    if (shift > 2 ** 35) throw new Error("Protobuf varint too large");
  }
}

// minimal length-delimited-only reader: CRX headers contain nothing else,
// and anything else is a corrupt/hostile file worth rejecting outright.
export function decodeFields(buffer) {
  const fields = new Map();
  let pos = 0;
  while (pos < buffer.length) {
    const tag = decodeVarint(buffer, pos);
    pos = tag.next;
    const fieldNumber = Math.floor(tag.value / 8);
    const wireType = tag.value % 8;
    if (wireType !== 2) {
      throw new Error(`Unsupported protobuf wire type ${wireType} (field ${fieldNumber})`);
    }
    const len = decodeVarint(buffer, pos);
    pos = len.next;
    const data = buffer.subarray(pos, pos + len.value);
    if (data.length !== len.value) throw new Error("Truncated protobuf field");
    const list = fields.get(fieldNumber) ?? [];
    list.push(Buffer.from(data));
    fields.set(fieldNumber, list);
    pos += len.value;
  }
  return fields;
}

export function extensionIdFromCrxId(crxIdBytes) {
  if (crxIdBytes.length !== 16) throw new Error("crx_id must be 16 bytes");
  let id = "";
  for (const byte of crxIdBytes) {
    id += String.fromCharCode(97 + Math.floor(byte / 16));
    id += String.fromCharCode(97 + (byte % 16));
  }
  return id;
}

export function deriveExtensionId(spkiDer) {
  const digest = createHash("sha256").update(spkiDer).digest();
  return extensionIdFromCrxId(digest.subarray(0, 16));
}

function signedPayload(signedHeaderData, zipBytes) {
  const sizeBytes = Buffer.alloc(4);
  sizeBytes.writeUInt32LE(signedHeaderData.length, 0);
  return Buffer.concat([SIGNATURE_CONTEXT, sizeBytes, signedHeaderData, zipBytes]);
}

export function spkiOfPrivateKey(privateKey) {
  return createPublicKey(privateKey).export({ type: "spki", format: "der" });
}

export function buildCrx(zipBytes, privateKey) {
  const spki = spkiOfPrivateKey(privateKey);
  const crxId = createHash("sha256").update(spki).digest().subarray(0, 16);
  const signedHeaderData = encodeBytesField(1, crxId);
  const signature = cryptoSign("RSA-SHA256", signedPayload(signedHeaderData, zipBytes), {
    key: privateKey,
    padding: constants.RSA_PKCS1_V1_5_PADDING,
  });
  const proof = Buffer.concat([
    encodeBytesField(1, spki),
    encodeBytesField(2, signature),
  ]);
  const header = Buffer.concat([
    encodeBytesField(2, proof),
    encodeBytesField(10000, signedHeaderData),
  ]);
  const magic = Buffer.alloc(12);
  magic.write("Cr24", 0, "latin1");
  magic.writeUInt32LE(3, 4);
  magic.writeUInt32LE(header.length, 8);
  return {
    bytes: Buffer.concat([magic, header, zipBytes]),
    extensionId: extensionIdFromCrxId(crxId),
    spki,
  };
}

export function parseCrx(bytes) {
  if (bytes.length < 12 || bytes.subarray(0, 4).toString("latin1") !== "Cr24") {
    throw new Error("Not a CRX file (bad magic)");
  }
  if (bytes.readUInt32LE(4) !== 3) throw new Error("Not a CRX3 file (bad version)");
  const headerLen = bytes.readUInt32LE(8);
  if (12 + headerLen > bytes.length) throw new Error("CRX header overruns file");
  const header = decodeFields(bytes.subarray(12, 12 + headerLen));
  const proofBytes = header.get(2) ?? [];
  if (proofBytes.length === 0) throw new Error("CRX header has no RSA proof");
  const proofs = proofBytes.map((proof) => {
    const fields = decodeFields(proof);
    const publicKey = fields.get(1)?.[0];
    const signature = fields.get(2)?.[0];
    if (!publicKey || !signature) throw new Error("CRX RSA proof is incomplete");
    return { publicKey, signature };
  });
  const signedHeaderData = header.get(10000)?.[0];
  if (!signedHeaderData) throw new Error("CRX header has no signed_header_data");
  const crxId = decodeFields(signedHeaderData).get(1)?.[0];
  if (!crxId || crxId.length !== 16) throw new Error("CRX signed_header_data has no valid crx_id");
  return {
    proofs,
    signedHeaderData,
    crxId,
    zipBytes: Buffer.from(bytes.subarray(12 + headerLen)),
    headerLen,
  };
}

export function verifyCrx(bytes) {
  const parsed = parseCrx(bytes);
  const payload = signedPayload(parsed.signedHeaderData, parsed.zipBytes);
  let matched = false;
  for (const proof of parsed.proofs) {
    const publicKey = createPublicKey({ key: proof.publicKey, format: "der", type: "spki" });
    const ok = cryptoVerify(
      "RSA-SHA256",
      payload,
      { key: publicKey, padding: constants.RSA_PKCS1_V1_5_PADDING },
      proof.signature,
    );
    if (ok && deriveExtensionId(proof.publicKey) === extensionIdFromCrxId(parsed.crxId)) {
      matched = true;
    }
  }
  if (!matched) throw new Error("CRX3 signature verification failed");
  return { extensionId: extensionIdFromCrxId(parsed.crxId), parsed };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    if (!["--dir", "--key", "--out"].includes(name)) {
      throw new Error(`unknown argument: ${arg}`);
    }
    const value = eq === -1 ? argv[i + 1] : arg.slice(eq + 1);
    if (!value) throw new Error(`${name} needs a value`);
    if (eq === -1) i += 1;
    args[name] = value;
  }
  return args;
}

async function loadOrCreateKey(keyPath) {
  const existing = await readFile(keyPath).catch((error) => {
    if (error && error.code === "ENOENT") return undefined;
    throw error;
  });
  if (existing) {
    const key = createPrivateKey(existing);
    if (key.asymmetricKeyType !== "rsa") {
      throw new Error(`signing key at ${keyPath} must be an RSA key`);
    }
    return { key, generated: false };
  }
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await mkdir(dirname(keyPath), { recursive: true });
  await writeFile(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), {
    mode: 0o600,
  });
  return { key: privateKey, generated: true };
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  const version = typeof pkg.version === "string" ? pkg.version : "";
  if (!version) throw new Error("package.json needs a version");

  const args = parseArgs(process.argv.slice(2));
  const dir = resolve(root, args["--dir"] ?? TARGETS["chrome-selfhosted"].outDir);
  const keyPath = resolve(
    root,
    args["--key"] ?? resolve(root, "release", "keys", "crx-private.pem"),
  );
  const outPath = resolve(
    root,
    args["--out"] ?? resolve(root, "release", `faceit-sidebar-rail-${version}-chrome.crx`),
  );

  const dirInfo = await stat(dir).catch(() => undefined);
  if (!dirInfo?.isDirectory()) {
    throw new Error(`${dir} is missing; run npm run build:chrome-selfhosted first`);
  }

  const { key, generated } = await loadOrCreateKey(keyPath);
  const spki = spkiOfPrivateKey(key);
  const fingerprint = createHash("sha256").update(spki).digest("hex");

  const sourceFiles = (await listFiles(dir)).sort((a, b) =>
    zipEntryName(dir, a).localeCompare(zipEntryName(dir, b)),
  );
  const expectedNames = sourceFiles.map((file) => zipEntryName(dir, file)).sort();
  const entries = [];
  for (const file of sourceFiles) {
    entries.push({ name: zipEntryName(dir, file), data: await readFile(file) });
  }
  const zipBytes = makeZip(entries);

  const { bytes, extensionId } = buildCrx(zipBytes, key);
  const verified = verifyCrx(bytes);
  if (verified.extensionId !== extensionId) {
    throw new Error("fresh CRX failed self-verification (extension id mismatch)");
  }
  const payloadNames = readZipEntries(verified.parsed.zipBytes);
  if (JSON.stringify(payloadNames) !== JSON.stringify(expectedNames)) {
    throw new Error("fresh CRX payload entries do not match the source directory");
  }

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, bytes);
  const written = verifyCrx(await readFile(outPath));

  console.log(`packed ${payloadNames.length} files into ${outPath}`);
  console.log(`extension id: ${written.extensionId}`);
  console.log(`public key sha256: ${fingerprint}`);
  console.log(
    `signing key: ${keyPath} (${generated ? "generated" : "reused"}; back this file up outside git - losing it means a new extension id)`,
  );
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  await main();
}
