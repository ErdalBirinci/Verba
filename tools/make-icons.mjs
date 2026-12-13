import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(here, "..", "extension", "icons");
mkdirSync(iconsDir, { recursive: true });

/* ---------- PNG encoding ---------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = -1;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------- Logo geometry ---------- */

function insideRoundedRect(u, v, radius) {
  const cx = Math.min(Math.max(u, radius), 1 - radius);
  const cy = Math.min(Math.max(v, radius), 1 - radius);
  const dx = u - cx;
  const dy = v - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const STOPS = [
  [0.0, [0.36, 0.32, 0.98]],
  [0.55, [0.68, 0.36, 0.95]],
  [1.0, [0.13, 0.83, 0.93]],
];

function gradient(u, v) {
  const t = Math.min(1, Math.max(0, u * 0.45 + v * 0.65));
  for (let i = 0; i < STOPS.length - 1; i += 1) {
    const [p0, c0] = STOPS[i];
    const [p1, c1] = STOPS[i + 1];
    if (t >= p0 && t <= p1) return mix(c0, c1, (t - p0) / (p1 - p0));
  }
  return STOPS[STOPS.length - 1][1];
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy || 1;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

function chevronCoverage(u, v, points, halfWidth) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    best = Math.min(best, distanceToSegment(u, v, ax, ay, bx, by));
  }
  const edge = halfWidth - best;
  return Math.min(1, Math.max(0, edge / 0.012));
}

const CHEVRON_ONE = [
  [0.335, 0.3],
  [0.515, 0.5],
  [0.335, 0.7],
];

const CHEVRON_TWO = [
  [0.555, 0.3],
  [0.735, 0.5],
  [0.555, 0.7],
];

function shade(u, v) {
  if (!insideRoundedRect(u, v, 0.235)) return [0, 0, 0, 0];

  let [r, g, b] = gradient(u, v);
  const glow = Math.max(0, 1 - Math.hypot(u - 0.24, v - 0.16) / 0.62);
  r = Math.min(1, r + glow * 0.16);
  g = Math.min(1, g + glow * 0.1);
  b = Math.min(1, b + glow * 0.12);

  const wash = chevronCoverage(u, v, CHEVRON_ONE, 0.052);
  const second = chevronCoverage(u, v, CHEVRON_TWO, 0.052) * 0.72;
  const glyph = Math.max(wash, second);

  r = r * (1 - glyph) + 1 * glyph;
  g = g * (1 - glyph) + 1 * glyph;
  b = b * (1 - glyph) + 1 * glyph;

  return [r, g, b, 1];
}

function renderIcon(size, supersample = 4, padding = 0) {
  const big = size * supersample;
  const hi = new Float32Array(big * big * 4);
  const art = (size - padding * 2) * supersample;

  for (let y = 0; y < big; y += 1) {
    for (let x = 0; x < big; x += 1) {
      const u = (x + 0.5 - padding * supersample) / art;
      const v = (y + 0.5 - padding * supersample) / art;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const [r, g, b, a] = shade(u, v);
      const index = (y * big + x) * 4;
      hi[index] = r * a;
      hi[index + 1] = g * a;
      hi[index + 2] = b * a;
      hi[index + 3] = a;
    }
  }

  const out = Buffer.alloc(size * size * 4);
  const area = supersample * supersample;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < supersample; sy += 1) {
        for (let sx = 0; sx < supersample; sx += 1) {
          const index = ((y * supersample + sy) * big + (x * supersample + sx)) * 4;
          r += hi[index];
          g += hi[index + 1];
          b += hi[index + 2];
          a += hi[index + 3];
        }
      }
      r /= area;
      g /= area;
      b /= area;
      a /= area;
      const index = (y * size + x) * 4;
      const alpha = a > 0 ? a : 0;
      out[index] = Math.round((r / (alpha || 1)) * 255);
      out[index + 1] = Math.round((g / (alpha || 1)) * 255);
      out[index + 2] = Math.round((b / (alpha || 1)) * 255);
      out[index + 3] = Math.round(alpha * 255);
    }
  }

  return encodePng(size, size, out);
}

// The store icon is 96x96 of artwork inside a 128x128 image with 16 px of
// transparent padding on every side (Chrome Web Store, "Supplying Images").
for (const size of [16, 32, 48, 128]) {
  const file = join(iconsDir, `icon${size}.png`);
  writeFileSync(file, renderIcon(size, 4, size === 128 ? 16 : 0));
  console.log(`wrote ${file}`);
}
