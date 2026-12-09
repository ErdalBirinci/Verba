/**
 * Small ZIP reader for the office formats.
 *
 * A .docx or .xlsx file is a ZIP archive of XML parts, so both readers start
 * here. Chrome's own DecompressionStream does the inflation, so no library has
 * to be packaged. The caller names the parts it needs, so a file's images and
 * fonts are never unpacked.
 */
import { DocumentError } from "./document.js";

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

function findEnd(view) {
  const lowest = Math.max(0, view.byteLength - 0xffff - 22);
  for (let offset = view.byteLength - 22; offset >= lowest; offset -= 1) {
    if (view.getUint32(offset, true) === END_SIGNATURE) return offset;
  }
  return -1;
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * A Map of entry name to bytes, for the entries `wanted` accepts.
 * Directory entries are always skipped.
 */
export async function unzip(input, wanted = () => true) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEnd(view);
  if (end === -1) throw new DocumentError("not-zip");

  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const entries = new Map();

  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== ENTRY_SIGNATURE) break;

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder("utf-8").decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;

    if (!name || name.endsWith("/") || !wanted(name)) continue;
    // Sizes of 0xFFFFFFFF live in a ZIP64 record, which these files never need.
    if (compressedSize === 0xffffffff || localOffset === 0xffffffff || localOffset === 0xfffffffe) {
      throw new DocumentError("zip64");
    }
    if (localOffset + 30 > view.byteLength || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) continue;

    const start =
      localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const raw = bytes.subarray(start, start + compressedSize);

    if (method === 0) entries.set(name, raw.slice());
    else if (method === 8) entries.set(name, await inflateRaw(raw));
  }

  return entries;
}

/** One UTF-8 text part, or null when the archive does not carry it. */
export function readText(entries, name) {
  const bytes = entries.get(name);
  if (!bytes) return null;
  return new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
}
