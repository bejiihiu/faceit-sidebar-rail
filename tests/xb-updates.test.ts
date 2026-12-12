// Self-hosted update system: CRX3 packer (verified independently here, not via the
// packer's own reader) + update.json/updates.xml generation in a temp dir.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readStoredZip } from "./rel-zip";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");

const GECKO_ID = "faceit-sidebar-rail@bejiihiu.github.io";
const REPO = "bejiihiu/faceit-sidebar-rail";

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

const pkg = readJson(resolve(repoRoot, "package.json"));
const VERSION = typeof pkg.version === "string" ? pkg.version : "";
expect(VERSION).toBeTruthy();

// ---- independent minimal protobuf reader (test-side, on purpose) ----
function readVarint(buf: Buffer, start: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let pos = start;
  for (;;) {
    const byte = buf[pos] ?? 0;
    value += (byte & 0x7f) * 2 ** shift;
    pos += 1;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value, next: pos };
}

function decodeLengthDelimited(buf: Buffer): Map<number, Buffer[]> {
  const fields = new Map<number, Buffer[]>();
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const fieldNo = Math.floor(tag.value / 8);
    const wire = tag.value % 8;
    expect(wire, `field ${fieldNo} wire type`).toBe(2);
    const len = readVarint(buf, pos);
    pos = len.next;
    const bytes = Buffer.from(buf.subarray(pos, pos + len.value));
    expect(bytes.length).toBe(len.value);
    pos += len.value;
    const list = fields.get(fieldNo) ?? [];
    list.push(bytes);
    fields.set(fieldNo, list);
  }
  return fields;
}

// extension id derivation, reimplemented here from the spec (SHA-256 of the
// SPKI DER, first 16 bytes, each nibble mapped 0-15 -> a-p)
function extensionIdFromSpki(spki: Buffer): string {
  const digest = createHash("sha256").update(spki).digest();
  let id = "";
  for (const byte of digest.subarray(0, 16)) {
    id += String.fromCharCode(97 + Math.floor(byte / 16));
    id += String.fromCharCode(97 + (byte % 16));
  }
  return id;
}

function parseCrx(crx: Buffer): {
  proofPubkey: Buffer;
  proofSignature: Buffer;
  signedHeaderData: Buffer;
  crxIdBytes: Buffer;
  zipBytes: Buffer;
} {
  expect(crx.subarray(0, 4).toString("latin1")).toBe("Cr24");
  expect(crx.readUInt32LE(4)).toBe(3);
  const headerLen = crx.readUInt32LE(8);
  const header = decodeLengthDelimited(crx.subarray(12, 12 + headerLen));
  const proofs = header.get(2) ?? [];
  expect(proofs.length).toBeGreaterThanOrEqual(1);
  const proof = decodeLengthDelimited(proofs[0] as Buffer);
  const signedHeaderData = header.get(10000)?.[0] as Buffer;
  expect(signedHeaderData).toBeTruthy();
  const signed = decodeLengthDelimited(signedHeaderData);
  return {
    proofPubkey: proof.get(1)?.[0] as Buffer,
    proofSignature: proof.get(2)?.[0] as Buffer,
    signedHeaderData,
    crxIdBytes: signed.get(1)?.[0] as Buffer,
    zipBytes: Buffer.from(crx.subarray(12 + headerLen)),
  };
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

let tmp = "";
let fixtureDir = "";
let keyPath = "";
let crxPath = "";
let updatesOut = "";
let derivedId = "";

beforeAll(() => {
  tmp = mkdtempSync(resolve(tmpdir(), "xb-updates-"));
  fixtureDir = resolve(tmp, "dist-fixture");
  mkdirSync(resolve(fixtureDir, "icons"), { recursive: true });
  writeFileSync(
    resolve(fixtureDir, "manifest.json"),
    JSON.stringify({ manifest_version: 3, version: VERSION }) + "\n",
    "utf8",
  );
  writeFileSync(resolve(fixtureDir, "hello.txt"), "hello rail\n", "utf8");
  writeFileSync(resolve(fixtureDir, "icons", "icon-16.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  keyPath = resolve(tmp, "keys", "crx-private.pem");
  crxPath = resolve(tmp, "faceit.crx");
  updatesOut = resolve(tmp, "updates");

  execFileSync(
    process.execPath,
    [
      resolve(repoRoot, "scripts", "pack-crx.mjs"),
      "--dir",
      fixtureDir,
      "--key",
      keyPath,
      "--out",
      crxPath,
    ],
    { cwd: repoRoot, stdio: "pipe", encoding: "utf8" },
  );

  execFileSync(
    process.execPath,
    [
      resolve(repoRoot, "scripts", "generate-updates.mjs"),
      "--channel",
      "both",
      "--out-dir",
      updatesOut,
      "--crx",
      crxPath,
    ],
    { cwd: repoRoot, stdio: "pipe", encoding: "utf8" },
  );
}, 120_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("CRX3 packer (independent verification)", () => {
  it("header magic/version, pubkey->crx_id derivation, and PKCS1-SHA256 signature all verify test-side", () => {
    const crx = readFileSync(crxPath);
    const parsed = parseCrx(crx);
    derivedId = extensionIdFromSpki(parsed.proofPubkey);
    expect(parsed.crxIdBytes.length).toBe(16);
    // crx_id bytes are the first 16 bytes of SHA-256(SPKI)
    const digest = createHash("sha256").update(parsed.proofPubkey).digest();
    expect(parsed.crxIdBytes.equals(digest.subarray(0, 16))).toBe(true);
    expect(derivedId).toMatch(/^[a-p]{32}$/);

    // signature over "CRX3 SignedData\0" + LE32(len) + signedHeaderData + zip,
    // RSA PKCS#1 v1.5 with SHA-256 (Chromium's RSA_PKCS1_SHA256 signer)
    const lenBytes = Buffer.alloc(4);
    lenBytes.writeUInt32LE(parsed.signedHeaderData.length, 0);
    const toSign = Buffer.concat([
      Buffer.from("CRX3 SignedData\0", "utf8"),
      lenBytes,
      parsed.signedHeaderData,
      parsed.zipBytes,
    ]);
    const pub = createPublicKey({ key: parsed.proofPubkey, format: "der", type: "spki" });
    const ok = cryptoVerify("RSA-SHA256", toSign, pub, parsed.proofSignature);
    expect(ok).toBe(true);

    // payload is exactly the fixture dir files
    const entries = readStoredZip(parsed.zipBytes)
      .map((e) => e.name)
      .sort();
    expect(entries).toEqual(["hello.txt", "icons/icon-16.png", "manifest.json"]);
  });

  it("embedded pubkey matches the generated private key file; key reuse keeps id + bytes stable", () => {
    const pemBefore = readFileSync(keyPath);
    const priv = createPrivateKey(pemBefore);
    const spki = createPublicKey(priv).export({ type: "spki", format: "der" }) as Buffer;
    const parsed = parseCrx(readFileSync(crxPath));
    expect(parsed.proofPubkey.equals(spki)).toBe(true);
    expect(extensionIdFromSpki(spki)).toBe(extensionIdFromSpki(parsed.proofPubkey));

    const crx2Path = resolve(tmp, "faceit-2.crx");
    execFileSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts", "pack-crx.mjs"),
        "--dir",
        fixtureDir,
        "--key",
        keyPath,
        "--out",
        crx2Path,
      ],
      { cwd: repoRoot, stdio: "pipe", encoding: "utf8" },
    );
    expect(readFileSync(keyPath).equals(pemBefore)).toBe(true); // existing key untouched
    expect(readFileSync(crx2Path).equals(readFileSync(crxPath))).toBe(true); // deterministic zip + PKCS#1
  });

  it("tampering with the payload zip breaks the test-side signature check", () => {
    const crx = Buffer.from(readFileSync(crxPath));
    const last = crx.length - 1;
    crx[last] = (crx[last] as number) ^ 0xff;
    const parsed = parseCrx(crx);
    const lenBytes = Buffer.alloc(4);
    lenBytes.writeUInt32LE(parsed.signedHeaderData.length, 0);
    const toSign = Buffer.concat([
      Buffer.from("CRX3 SignedData\0", "utf8"),
      lenBytes,
      parsed.signedHeaderData,
      parsed.zipBytes,
    ]);
    const pub = createPublicKey({ key: parsed.proofPubkey, format: "der", type: "spki" });
    expect(cryptoVerify("RSA-SHA256", toSign, pub, parsed.proofSignature)).toBe(false);
  });
});

describe("generated update manifests (temp dir)", () => {
  it("firefox update.json: exact shape, gecko id key, version, release xpi link, applications.gecko floor", () => {
    const doc = readJson(resolve(updatesOut, "firefox", "update.json"));
    const expectedLink = `https://github.com/${REPO}/releases/download/v${VERSION}/faceit-sidebar-rail-${VERSION}-firefox-selfhosted.xpi`;
    expect(doc).toEqual({
      addons: {
        [GECKO_ID]: {
          updates: [
            {
              version: VERSION,
              update_link: expectedLink,
              applications: { gecko: { strict_min_version: "140.0" } },
            },
          ],
        },
      },
    });
  });

  it("chrome updates.xml: declaration, gupdate/app/updatecheck attrs, appid == derived id, hashes == sha256(crx)", () => {
    const xml = readFileSync(resolve(updatesOut, "chrome", "updates.xml"), "utf8");
    const crxBytes = readFileSync(crxPath);
    const hash = sha256Hex(crxBytes);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    // minimal honest well-formedness: strip declaration, then tags must balance in order
    const tagRe = /<(\/?)([a-zA-Z][\w.-]*)((?:\s+[^<>]*?)?)(\/?)>/g;
    const stack: string[] = [];
    let m: RegExpExecArray | null;
    const body = xml.replace(/<\?xml[^>]*\?>/, "");
    while ((m = tagRe.exec(body)) !== null) {
      const closing = m[1] === "/";
      const name = m[2] as string;
      const selfClose = m[4] === "/";
      if (closing) {
        expect(stack.pop()).toBe(name);
      } else if (!selfClose) {
        stack.push(name);
      }
    }
    expect(stack).toEqual([]);

    expect(xml).toContain('<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">');
    expect(xml).toContain(`<app appid="${derivedId}">`);
    expect(xml).toContain(
      `codebase="https://github.com/${REPO}/releases/download/v${VERSION}/faceit-sidebar-rail-${VERSION}-chrome.crx"`,
    );
    expect(xml).toContain(`version="${VERSION}"`);
    expect(xml).toContain(`hash_sha256="${hash}"`);
    expect(xml).toContain(`codehash="${hash}"`);
    expect(xml).toContain(`size="${crxBytes.length}"`);
  });

  it("generation is deterministic: second run produces identical files", () => {
    const out2 = resolve(tmp, "updates-2");
    execFileSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts", "generate-updates.mjs"),
        "--channel",
        "both",
        "--out-dir",
        out2,
        "--crx",
        crxPath,
      ],
      { cwd: repoRoot, stdio: "pipe", encoding: "utf8" },
    );
    for (const rel of ["firefox/update.json", "chrome/updates.xml"]) {
      expect(readFileSync(resolve(out2, rel)).equals(readFileSync(resolve(updatesOut, rel)))).toBe(
        true,
      );
    }
  });

  it("chrome channel without a crx fails loudly instead of inventing a hash", () => {
    const run = spawnSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts", "generate-updates.mjs"),
        "--channel",
        "chrome",
        "--out-dir",
        resolve(tmp, "nope"),
        "--crx",
        resolve(tmp, "missing.crx"),
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    expect(run.status).not.toBe(0);
    expect(`${run.stdout}${run.stderr}`).toMatch(/crx/i);
  });
});

// CI regenerates these manifests after a tag and bot-commits them to main,
// so at any release tag the committed copies may still name the PREVIOUS
// version (that is exactly what browsers should keep polling until the new
// release assets exist). Assert integrity + self-consistency of the
// committed version, and that it never exceeds the package version.
function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

describe("committed updates/ (served by GitHub Pages)", () => {
  it("firefox update.json is committed, self-consistent, and not ahead of the package version", () => {
    const path = resolve(repoRoot, "updates", "firefox", "update.json");
    expect(existsSync(path)).toBe(true);
    const doc = readJson(path);
    const addons = doc.addons as Record<string, unknown>;
    const entry = addons[GECKO_ID] as { updates: Array<Record<string, unknown>> } | undefined;
    expect(entry).toBeTruthy();
    const update = entry?.updates[0];
    const rawVersion: unknown = update?.version;
    const committed = typeof rawVersion === "string" ? rawVersion : "";
    expect(committed).toMatch(/^\d+\.\d+\.\d+$/);
    expect(compareVersions(committed, VERSION)).toBeLessThanOrEqual(0);
    expect(update?.update_link).toBe(
      `https://github.com/${REPO}/releases/download/v${committed}/faceit-sidebar-rail-${committed}-firefox-selfhosted.xpi`,
    );
    expect(update?.applications).toEqual({ gecko: { strict_min_version: "140.0" } });
  });

  it("chrome updates.xml is committed, self-consistent, appid/hash shaped (key-specific values are not pinned here)", () => {
    const path = resolve(repoRoot, "updates", "chrome", "updates.xml");
    expect(existsSync(path)).toBe(true);
    const xml = readFileSync(path, "utf8");
    const versionMatch = /version="(\d+\.\d+\.\d+)"/.exec(xml);
    expect(versionMatch).toBeTruthy();
    const committed = versionMatch?.[1] ?? "";
    expect(compareVersions(committed, VERSION)).toBeLessThanOrEqual(0);
    expect(xml).toContain(
      `codebase="https://github.com/${REPO}/releases/download/v${committed}/faceit-sidebar-rail-${committed}-chrome.crx"`,
    );
    expect(xml).toMatch(/appid="[a-p]{32}"/);
    expect(xml).toMatch(/hash_sha256="[0-9a-f]{64}"/);
    expect(xml).toMatch(/codehash="[0-9a-f]{64}"/);
  });
});
