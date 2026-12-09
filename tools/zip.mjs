/**
 * Minimal ZIP writer.
 *
 * The office formats are ZIP archives, so the smoke test and the screenshot
 * fixtures both have to build one. Entries are deflated by default; `deflate:
 * false` stores them, which the smoke test uses to cover both paths.
 */
import { deflateRawSync } from "node:zlib";

export function zipFiles(files, { deflate = true } = {}) {
  const parts = [];
  const central = [];
  const names = Object.keys(files);
  let offset = 0;

  for (const name of names) {
    const content = Buffer.from(files[name], "utf8");
    const data = deflate ? deflateRawSync(content) : content;
    const nameBytes = Buffer.from(name, "utf8");
    const method = deflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    parts.push(local, nameBytes, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(content.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);

    offset += local.length + nameBytes.length + data.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...parts, directory, end]);
}
