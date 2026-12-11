import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(root, "public", "icons");
const sizes = [16, 32, 48, 128];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const PANEL = hexColor("#131313");
const ORANGE = hexColor("#ff5b00");

function hexColor(hex) {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
    255,
  ];
}

function insideRoundedRect(px, py, x, y, width, height, radius) {
  if (px < x || py < y || px > x + width || py > y + height) return false;

  const clampedX =
    px < x + radius
      ? x + radius
      : px > x + width - radius
        ? x + width - radius
        : px;
  const clampedY =
    py < y + radius
      ? y + radius
      : py > y + height - radius
        ? y + height - radius
        : py;
  const dx = px - clampedX;
  const dy = py - clampedY;
  return dx * dx + dy * dy <= radius * radius;
}

function renderIcon(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const panelSize = size - pad * 2;
  const panelRadius = size * 0.18;
  const stripeX = pad + size * 0.09;
  const stripeWidth = Math.max(1, size * 0.12);
  const stripeY = pad + size * 0.22;
  const stripeHeight = panelSize - size * 0.44;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      let color = [0, 0, 0, 0];

      if (
        insideRoundedRect(px, py, pad, pad, panelSize, panelSize, panelRadius)
      ) {
        color = PANEL;
      }

      if (
        px >= stripeX &&
        px <= stripeX + stripeWidth &&
        py >= stripeY &&
        py <= stripeY + stripeHeight
      ) {
        color = ORANGE;
      }

      const offset = (y * size + x) * 4;
      pixels[offset] = color[0] ?? 0;
      pixels[offset + 1] = color[1] ?? 0;
      pixels[offset + 2] = color[2] ?? 0;
      pixels[offset + 3] = color[3] ?? 0;
    }
  }

  return pixels;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);

  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);

  return Buffer.concat([length, typeBytes, data, checksum]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0; // compression
  header[11] = 0; // filter
  header[12] = 0; // interlace

  const stride = size * 4;
  const scanlines = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (stride + 1);
    scanlines[rowStart] = 0; // filter: none
    pixels.copy(scanlines, rowStart + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

await mkdir(outputDir, { recursive: true });

for (const size of sizes) {
  const outputPath = resolve(outputDir, `icon-${size}.png`);
  const png = encodePng(size, renderIcon(size));
  await writeFile(outputPath, png);

  const written = await readFile(outputPath);
  if (written.subarray(0, PNG_SIGNATURE.length).compare(PNG_SIGNATURE) !== 0) {
    throw new Error(`PNG header verification failed: ${outputPath}`);
  }
  if (written.readUInt32BE(16) !== size || written.readUInt32BE(20) !== size) {
    throw new Error(`PNG dimensions verification failed: ${outputPath}`);
  }

  console.log(`generated ${outputPath}`);
}
