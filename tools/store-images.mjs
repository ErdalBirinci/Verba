#!/usr/bin/env node
/**
 * One list of every image the Chrome Web Store upload needs, and a check of
 * each file against the store's image rules (developer.chrome.com/docs/webstore/images).
 *
 *   node tools/store-images.mjs
 *
 * Rules checked here:
 * - store icon: 128×128 PNG, artwork 96×96 with 16 px of transparent padding
 *   on every side, alpha channel kept.
 * - screenshots: 1280×800, 24-bit PNG without alpha (the store also takes
 *   640×400, but the larger size is preferred).
 * - promo tiles: 440×280 and 1400×560, 24-bit PNG without alpha.
 *
 * Exit code 1 means an image is missing or breaks a rule.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));

const IMAGES = [
  {
    label: "Store icon",
    file: "extension/icons/icon128.png",
    width: 128,
    height: 128,
    alpha: "required",
    padding: 16,
    rule: "128×128 PNG, 96×96 artwork, 16 px transparent padding",
  },
  {
    label: "Screenshot 01 · result card",
    file: "store/screenshots/01-hero-card.png",
    width: 1280,
    height: 800,
    alpha: "none",
    rule: "1280×800, 24-bit PNG, no alpha",
  },
  {
    label: "Screenshot 06 · Word reader",
    file: "store/screenshots/06-document-reader.png",
    width: 1280,
    height: 800,
    alpha: "none",
    rule: "1280×800, 24-bit PNG, no alpha",
  },
  {
    label: "Screenshot 04 · PDF reader",
    file: "store/screenshots/04-pdf-viewer.png",
    width: 1280,
    height: 800,
    alpha: "none",
    rule: "1280×800, 24-bit PNG, no alpha",
  },
  {
    label: "Screenshot 03 · page mode",
    file: "store/screenshots/03-page-translation.png",
    width: 1280,
    height: 800,
    alpha: "none",
    rule: "1280×800, 24-bit PNG, no alpha",
  },
  {
    label: "Screenshot 05 · popup",
    file: "store/screenshots/05-popup.png",
    width: 1280,
    height: 800,
    alpha: "none",
    rule: "1280×800, 24-bit PNG, no alpha",
  },
  {
    label: "Small promo tile",
    file: "store/promo/small-verba-440x280.png",
    width: 440,
    height: 280,
    alpha: "none",
    rule: "440×280, 24-bit PNG, no alpha",
  },
  {
    label: "Marquee promo tile",
    file: "store/promo/marquee-verba-1400x560.png",
    width: 1400,
    height: 560,
    alpha: "none",
    rule: "1400×560, 24-bit PNG, no alpha",
  },
];

/** Reads the IHDR of a PNG and decodes it when the alpha box is needed. */
function readPng(buffer) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i += 1) {
    if (buffer[i] !== signature[i]) throw new Error("not a PNG");
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const depth = buffer.readUInt8(24);
  const colour = buffer.readUInt8(25);

  const parts = [];
  let offset = 8;
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IDAT") parts.push(data);
    if (type === "IEND") break;
    offset += 12 + length;
  }
  return { width, height, depth, colour, pixels: inflateSync(Buffer.concat(parts)) };
}

/** Returns [left, top, right, bottom] of the non-transparent pixels. */
function alphaBox({ width, height, colour, pixels }) {
  const bpp = colour === 6 ? 4 : colour === 4 ? 2 : 0;
  if (!bpp) return null;
  const stride = width * bpp;
  const rows = Buffer.alloc(stride * height);
  let pos = 0;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = pixels[pos];
    pos += 1;
    const row = Buffer.from(pixels.subarray(pos, pos + stride));
    pos += stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      if (filter === 1) row[x] = (row[x] + a) & 0xff;
      else if (filter === 2) row[x] = (row[x] + b) & 0xff;
      else if (filter === 3) row[x] = (row[x] + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        row[x] = (row[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      }
    }
    row.copy(rows, y * stride);
    prev = row;
  }

  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rows[y * stride + x * bpp + (bpp - 1)] === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? null : [left, top, right + 1, bottom + 1];
}

const problems = [];
const rows = [];

for (const image of IMAGES) {
  const path = join(root, image.file);
  const notes = [];
  let ok = true;

  if (!existsSync(path)) {
    ok = false;
    notes.push("missing file");
  } else {
    const buffer = readFileSync(path);
    let png = null;
    try {
      png = readPng(buffer);
    } catch (error) {
      ok = false;
      notes.push(`not a PNG (${error.message})`);
    }
    if (png) {
      if (png.width !== image.width || png.height !== image.height) {
        ok = false;
        notes.push(`size is ${png.width}×${png.height}`);
      }
      if (png.depth !== 8) {
        ok = false;
        notes.push(`bit depth is ${png.depth}`);
      }
      const hasAlpha = png.colour === 4 || png.colour === 6;
      if (image.alpha === "none" && hasAlpha) {
        ok = false;
        notes.push("has an alpha channel");
      }
      if (image.alpha === "required" && !hasAlpha) {
        ok = false;
        notes.push("needs an alpha channel");
      }
      if (image.padding) {
        const box = alphaBox(png);
        const want = [image.padding, image.padding, image.width - image.padding, image.height - image.padding];
        if (!box) {
          ok = false;
          notes.push("artwork is empty");
        } else if (box.some((value, index) => value !== want[index])) {
          ok = false;
          notes.push(`artwork box is ${box.join(",")} not ${want.join(",")}`);
        }
      }
      notes.unshift(`${png.width}×${png.height}`);
      rows.push({
        ok,
        label: image.label,
        file: image.file,
        detail: ok ? image.rule : notes.join(", "),
        bytes: statSync(path).size,
      });
      if (!ok) problems.push(`${image.file}: ${notes.slice(1).join(", ")}`);
      continue;
    }
  }

  rows.push({ ok, label: image.label, file: image.file, detail: notes.join(", "), bytes: 0 });
  if (!ok) problems.push(`${image.file}: ${notes.join(", ")}`);
}

const width = Math.max(...rows.map((row) => row.label.length));
console.log(`${"image".padEnd(width)}  result  file`);
for (const row of rows) {
  console.log(`${row.label.padEnd(width)}  ${row.ok ? "ok    " : "FAIL  "}  ${row.file}`);
  console.log(`${"".padEnd(width)}          ${row.detail}${row.bytes ? `, ${(row.bytes / 1024).toFixed(1)} kB` : ""}`);
}

if (problems.length) {
  console.log(`\n${problems.length} image(s) break a store rule`);
  process.exit(1);
}
console.log(`\nall ${rows.length} images match the store rules`);
