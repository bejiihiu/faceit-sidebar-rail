import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

const testDir = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(testDir, "..", "public", "icons");
const sizes = [16, 32, 48, 128] as const;

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

type PngChunk = {
  type: string;
  data: Buffer;
};

function readChunks(png: Buffer): PngChunk[] {
  const chunks: PngChunk[] = [];
  let offset = PNG_SIGNATURE.length;

  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    const checksum = png.readUInt32BE(offset + 8 + length);
    const typeBytes = png.subarray(offset + 4, offset + 8);

    expect(crc32(Buffer.concat([typeBytes, data])), `${type} CRC`).toBe(
      checksum,
    );
    chunks.push({ type, data });
    offset += 12 + length;
    if (type === "IEND") break;
  }

  return chunks;
}

function readPixels(png: Buffer, size: number): Buffer {
  const chunks = readChunks(png);
  const idat = chunks
    .filter((chunk) => chunk.type === "IDAT")
    .map((chunk) => chunk.data);
  expect(idat.length).toBeGreaterThan(0);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = size * 4;
  expect(raw.length).toBe((stride + 1) * size);

  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (stride + 1);
    expect(raw[rowStart], `filter row ${y}`).toBe(0); // generated PNG uses no row filters
    raw.copy(pixels, y * stride, rowStart + 1, rowStart + 1 + stride);
  }

  return pixels;
}

function countColor(
  pixels: Buffer,
  predicate: (r: number, g: number, b: number, a: number) => boolean,
): number {
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      predicate(
        pixels[i] ?? 0,
        pixels[i + 1] ?? 0,
        pixels[i + 2] ?? 0,
        pixels[i + 3] ?? 0,
      )
    ) {
      count += 1;
    }
  }
  return count;
}

describe("generated extension icons", () => {
  for (const size of sizes) {
    it(`icon-${size}.png is a verified ${size}x${size} PNG with real artwork`, () => {
      const png = readFileSync(resolve(iconsDir, `icon-${size}.png`));
      expect(png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(
        true,
      );

      const chunks = readChunks(png);
      const ihdr = chunks.find((chunk) => chunk.type === "IHDR");
      expect(ihdr).toBeTruthy();
      if (!ihdr) throw new Error("IHDR chunk missing");

      expect(ihdr.data.readUInt32BE(0)).toBe(size);
      expect(ihdr.data.readUInt32BE(4)).toBe(size);
      expect(ihdr.data[8]).toBe(8); // bit depth
      expect(ihdr.data[9]).toBe(6); // RGBA
      expect(ihdr.data[10]).toBe(0);
      expect(ihdr.data[11]).toBe(0);
      expect(ihdr.data[12]).toBe(0);
      expect(chunks.some((chunk) => chunk.type === "IEND")).toBe(true);

      const pixels = readPixels(png, size);
      expect(countColor(pixels, (_r, _g, _b, a) => a === 0)).toBeGreaterThan(0);
      expect(
        countColor(
          pixels,
          (r, g, b, a) => a === 255 && r < 40 && g < 40 && b < 40,
        ),
      ).toBeGreaterThan(0);
      expect(
        countColor(pixels, (r, g, b, a) => a > 0 && r > b + 30 && r > g + 30),
      ).toBeGreaterThan(0);
    });
  }
});
