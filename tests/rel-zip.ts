// Minimal independent reader for the stored (uncompressed) ZIP files produced by scripts/package.mjs.
import { crc32 } from "node:zlib";

export type ZipEntry = { name: string; data: Buffer };

function findEndOfCentralDirectory(buffer: Buffer): number {
  const minimum = Math.max(0, buffer.length - 22 - 65535);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error("Zip end-of-central-directory record not found");
}

export function readStoredZip(buffer: Buffer): ZipEntry[] {
  const eocd = findEndOfCentralDirectory(buffer);
  const count = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let offset = centralOffset;

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Bad central directory record");
    const method = buffer.readUInt16LE(offset + 10);
    const checksum = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");

    if (method !== 0) throw new Error(`Expected stored zip entry: ${name}`);
    if (compressedSize !== uncompressedSize) throw new Error(`Stored size mismatch: ${name}`);
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Bad local header: ${name}`);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = Buffer.from(buffer.subarray(dataStart, dataStart + compressedSize));
    if (data.length !== uncompressedSize) throw new Error(`Truncated zip entry: ${name}`);
    if (crc32(data) !== checksum) throw new Error(`CRC mismatch: ${name}`);

    entries.push({ name, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

/**
 * Real secret shapes. Bare substrings (`sk-`, `password`, `token`) also occur inside
 * framework code and design-token names, so literal scans below triage by context
 * instead of pretending those substrings can never appear.
 */
export const SECRET_SHAPE_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  // `sk-` at a token boundary followed by a long key body; `mask-start`/`task-...` stay word-internal.
  { name: "sk- key", regex: /(?<![A-Za-z0-9_-])sk-(?:proj-|live_|test_)?[A-Za-z0-9_-]{16,}/i },
  { name: "AKIA aws key", regex: /AKIA[0-9A-Z]{16}/ },
  { name: "private key block", regex: /BEGIN(?: [A-Z]+)? PRIVATE KEY/i },
  { name: "RSA private key block", regex: /BEGIN RSA PRIVATE KEY/i },
  { name: "password assignment", regex: /\bpassword\b\s*[:=]\s*["'][^"'\s]{8,}["']/i },
  { name: "password env assignment", regex: /\bpassword\s*=\s*[^\s"'`,;)\]]{8,}/i },
  { name: "api token assignment", regex: /\b(?:api[_-]?token|auth[_-]?token|access[_-]?token|refresh[_-]?token|secret[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}/i },
  { name: "apikey assignment", regex: /\bapikey\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}/i },
  { name: "api_key assignment", regex: /\bapi_key\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}/i },
  { name: "secret assignment", regex: /\bsecret\b\s*[:=]\s*["'][^"'\s]{8,}["']/i },
  { name: "secret env assignment", regex: /\bsecret\s*=\s*[^\s"'`,;)\]]{8,}/i },
  { name: "token string assignment", regex: /\btoken\s*[:=]\s*["'][^"'\s]{8,}["']/i },
];

export function findSecretShapes(text: string): string[] {
  return SECRET_SHAPE_PATTERNS.filter((pattern) => pattern.regex.test(text)).map((pattern) => pattern.name);
}

export const LITERAL_SCAN_WORDS = [
  "sk-",
  "AKIA",
  "BEGIN PRIVATE KEY",
  "password",
  "token",
  "apikey",
  "api_key",
  "secret",
] as const;

export type LiteralHit = {
  word: string;
  index: number;
  snippet: string;
  benign: boolean;
};

// benign = design-token prose (CSS custom-property docs), never a credential
// assignment; `token = "..."` style hits still fail the strict shape scan above
const BENIGN_TOKEN_SNIPPET =
  /rounded-token|tokens\.css|design[-\s]tokens?|shared tokens?|semantic tokens?|Tailwind v4 tokens|### Tokens|token\s+(?:sRGB|pairs?|values?|hex|names?)|tokens?\s+(?:including|pairs?|values?)|css-tokenizer|js-tokens|--radius-token|suggested token|--rail-z/i;
const BENIGN_PASSWORD_SNIPPET =
  /password\s*[:=]\s*!(?:0|1)\b|password\s*[:=]\s*(?:true|false)\b|["'`]password["'`]\s*[:=]\s*!(?:0|1)\b|type\s*===?\s*["'`]password["'`]/;

function isBenignLiteralHit(word: string, text: string, index: number, snippet: string): boolean {
  const lowerWord = word.toLowerCase();
  if (lowerWord === "sk-") {
    // word-internal occurrences such as React's `mask-start` SVG property name
    const before = index > 0 ? text[index - 1] : "";
    return /[A-Za-z0-9_-]/.test(before ?? "");
  }
  if (lowerWord === "password") return BENIGN_PASSWORD_SNIPPET.test(snippet);
  if (lowerWord === "token") {
    if (BENIGN_TOKEN_SNIPPET.test(snippet)) return true;
    // fall through to the slot-naming triage below (env names, secrets.*)
  }
  // Angle-bracket placeholders in documented commands (e.g. `--api-key <AMO_API_KEY>`
  // in docs/updates.md) name a value to supply later - they are not credentials.
  if (
    (lowerWord === "api_key" || lowerWord === "apikey" || lowerWord === "secret") &&
    /<[A-Z][A-Z0-9_ -]*>/.test(snippet)
  )
    return true;
  // CI credential slots (added deliberately with the release workflow):
  // naming a slot is not a credential value - `EDGE_CLIENT_SECRET`,
  // `secrets.GITHUB_TOKEN`, `gh secret set`, `clientSecret` all *refer* to
  // a value supplied later. A bare word, or an assignment of a literal,
  // stays flagged (and the strict shape scan above still fails literals).
  if (["secret", "token", "apikey", "api_key"].includes(lowerWord)) {
    if (/gh secret\b/i.test(snippet)) return true;
    if (/missing required secrets?/i.test(snippet)) return true;
    // the documented Edge header scheme name (`Authorization: ApiKey ...`)
    // labels the slot type, never a value; assignment shapes still fail above
    if (lowerWord === "apikey" && /\bApiKey\b/.test(snippet)) return true;
    // the OAuth endpoint path segment (/oauth2/v2.0/token) names a route
    if (lowerWord === "token" && /oauth2/i.test(snippet)) return true;
    const identifiers = snippet.match(/[A-Za-z0-9_]+/g) ?? [];
    return identifiers.some((id) => id.toLowerCase().includes(lowerWord) && id.length > lowerWord.length);
  }
  return false; // AKIA / BEGIN PRIVATE KEY have no benign context here
}

export function scanLiteralWords(text: string): LiteralHit[] {
  const hits: LiteralHit[] = [];
  const lower = text.toLowerCase();
  for (const word of LITERAL_SCAN_WORDS) {
    const needle = word.toLowerCase();
    let index = -1;
    while ((index = lower.indexOf(needle, index + 1)) !== -1) {
      const snippet = text.slice(Math.max(0, index - 50), index + word.length + 60);
      hits.push({
        word,
        index,
        snippet,
        benign: isBenignLiteralHit(word, text, index, snippet),
      });
    }
  }
  return hits;
}
