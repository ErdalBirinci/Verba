#!/usr/bin/env node
/**
 * Builds the Chrome Web Store package from `extension/` and checks it.
 *
 *   node tools/package.mjs
 *
 * The manifest is the only place the version lives, and every check below is
 * derived from it, so the version and the package cannot drift apart:
 *
 * - the archive is `landing/download/verba-<manifest version>.zip`, and no
 *   other zip sits in that folder (an old release left behind fails the run),
 * - the hand-written version strings in `landing/index.html`, `store/listing.md`,
 *   `README.md` and the two extension page footers name the same version, so no
 *   page or document points at an older version,
 * - `manifest.json` is at the root of the zip and carries the same version,
 * - every file under `extension/` is in the zip with the same bytes, and the
 *   zip holds nothing else.
 *
 * A package that no longer matches its sources fails instead of being silently
 * replaced. To rebuild on purpose, delete the zip and run the script again.
 *
 * Exit code 1 means a check failed.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { deflateRawSync } from "node:zlib";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "extension");
const downloadDir = join(root, "landing", "download");

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Every file under `extension/`, as forward-slash entry names. */
function collect(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collect(path));
    else if (entry.isFile()) {
      files.push({
        name: relative(source, path).replaceAll("\\", "/"),
        data: readFileSync(path),
      });
    }
  }
  return files.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * Writes a zip with forward-slash names and a fixed timestamp, so the same
 * sources always give the same archive.
 */
function zipFiles(entries) {
  const parts = [];
  const central = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    parts.push(local, nameBytes, packed);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(checksum, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);

    offset += local.length + nameBytes.length + packed.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...parts, directory, end]);
}

/** Reads the central directory of a zip: name, CRC-32 and uncompressed size. */
function readEntries(buffer) {
  const end = buffer.length - 22;
  if (end < 0 || buffer.readUInt32LE(end) !== 0x06054b50) {
    throw new Error("not a zip (no end-of-central-directory record)");
  }
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries = new Map();

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`broken central directory at entry ${index + 1}`);
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    entries.set(buffer.toString("utf8", offset + 46, offset + 46 + nameLength), {
      crc: buffer.readUInt32LE(offset + 16),
      size: buffer.readUInt32LE(offset + 24),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const manifest = JSON.parse(readFileSync(join(source, "manifest.json"), "utf8"));
const version = manifest.version;
const expected = `verba-${version}.zip`;
const target = join(downloadDir, expected);
const problems = [];
const note = (ok, message) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  if (!ok) problems.push(message);
};

/** Every `1.2.3`-style version a page or sheet writes by hand. */
const VERSION_REFS = [
  {
    file: "landing/index.html",
    pattern: /verba-(\d+\.\d+\.\d+)\.zip/g,
    what: "download link",
  },
  {
    file: "landing/index.html",
    pattern: /\bv(\d+\.\d+\.\d+)\b/g,
    what: "version label",
  },
  {
    file: "store/listing.md",
    pattern: /\*\*Version:\*\*\s*(\d+\.\d+\.\d+)/g,
    what: "version line",
  },
  {
    file: "store/listing.md",
    pattern: /verba-(\d+\.\d+\.\d+)\.zip/g,
    what: "package path",
  },
  {
    file: "store/listing.md",
    pattern: /^## Release notes for (\d+\.\d+\.\d+)$/gm,
    what: "release notes heading",
    first: true,
  },
  {
    file: "README.md",
    pattern: /badge\/version-(\d+\.\d+\.\d+)-/g,
    what: "version badge",
  },
  {
    file: "README.md",
    pattern: /\[Download (\d+\.\d+\.\d+)\]/g,
    what: "download label",
  },
  {
    file: "README.md",
    pattern: /verba-(\d+\.\d+\.\d+)\.zip/g,
    what: "package name",
  },
  {
    file: "extension/src/options.html",
    pattern: /Verba (\d+\.\d+\.\d+)/g,
    what: "footer version",
  },
  {
    file: "extension/src/welcome.html",
    pattern: /Verba (\d+\.\d+\.\d+)/g,
    what: "footer version",
  },
];

function checkVersionRefs({ file, pattern, what, first = false }) {
  const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/);
  const found = [];
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(pattern)) {
      found.push({ line: index + 1, value: match[1] });
    }
  }
  const seen = first ? found.slice(0, 1) : found;
  const wrong = seen.filter((item) => item.value !== version);

  if (!seen.length) {
    note(false, `${file} has no ${what}`);
    return;
  }
  note(
    wrong.length === 0,
    wrong.length === 0
      ? `${file}: ${seen.length} ${what}(s) all say ${version}`
      : `${file} line ${wrong[0].line} has a ${what} for ${wrong[0].value}, expected ${version}`
  );
}

const files = collect(source);
const entries = new Map(files.map((file) => [file.name, file]));

// 1. The name comes from the manifest, and no older release may sit beside it.
note(
  /^verba-\d+\.\d+\.\d+\.zip$/.test(expected),
  `file name is ${expected}`
);
const others = existsSync(downloadDir)
  ? readdirSync(downloadDir).filter((name) => name.endsWith(".zip") && name !== expected)
  : [];
if (!existsSync(downloadDir)) mkdirSync(downloadDir, { recursive: true });
note(
  others.length === 0,
  others.length === 0
    ? `no other zip in landing/download`
    : `landing/download still holds ${others.join(", ")}; delete the old archive`
);
for (const spec of VERSION_REFS) checkVersionRefs(spec);

// 2. manifest.json is at the root and carries this version.
const shippedManifest = entries.get("manifest.json");
let shippedVersion = "";
if (shippedManifest) {
  try {
    shippedVersion = JSON.parse(shippedManifest.data.toString("utf8")).version;
  } catch {
    shippedVersion = "";
  }
}
note(Boolean(shippedManifest), "manifest.json is at the root of the package");
note(
  shippedVersion === version,
  shippedVersion === version
    ? `root manifest.json says ${version}`
    : `root manifest.json says ${shippedVersion || "nothing"}, expected ${version}`
);
note(
  ![...entries.keys()].some((name) => name.startsWith("/") || name.includes("\\")),
  "every entry name is forward-slash and relative"
);

// 3. Every file is inside, and the archive holds nothing else.
const onDisk = existsSync(target);
let built = null;
if (!onDisk) {
  built = zipFiles(files);
  writeFileSync(target, built);
  note(true, `wrote ${expected} (${files.length} files, ${built.length} bytes)`);
} else {
  const archive = readEntries(readFileSync(target));
  const missing = [...entries.keys()].filter((name) => !archive.has(name));
  const extra = [...archive.keys()].filter((name) => !entries.has(name));
  const changed = [...entries.keys()].filter((name) => {
    const entry = archive.get(name);
    return entry && (entry.crc !== crc32(entries.get(name).data) || entry.size !== entries.get(name).data.length);
  });

  note(
    missing.length === 0,
    missing.length === 0
      ? `all ${files.length} files are in the zip`
      : `the zip is missing ${missing.length} file(s): ${missing.slice(0, 5).join(", ")}`
  );
  note(extra.length === 0, extra.length === 0 ? "the zip holds nothing extra" : `the zip holds extra entries: ${extra.slice(0, 5).join(", ")}`);
  note(
    changed.length === 0,
    changed.length === 0
      ? "every entry matches its source file byte for byte"
      : `${changed.length} entr(y/ies) differ from extension/: ${changed.slice(0, 5).join(", ")}`
  );
  note(
    archive.get("manifest.json")?.size === entries.get("manifest.json").data.length,
    "the zip's manifest.json is the current file"
  );
  if (changed.length || missing.length || extra.length) {
    console.log(`\ndelete landing/download/${expected} and run this again to rebuild it from the sources`);
  } else {
    console.log(`${expected} is up to date (${files.length} files, ${readFileSync(target).length} bytes)`);
  }
}

if (problems.length) {
  console.log(`\n${problems.length} packaging check(s) failed`);
  process.exit(1);
}
console.log("\npackage check passed");
