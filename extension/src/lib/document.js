/**
 * Which reader handles a file, for both a URL and a local file name.
 *
 * The reader page needs this before it fetches anything: a PDF goes through
 * pdf.js, an OOXML file through the ZIP readers, and the old binary formats
 * get their own message instead of a raw parse failure.
 */

export class DocumentError extends Error {
  constructor(code) {
    super(code);
    this.name = "DocumentError";
    this.code = code;
  }
}

/** "pdf" | "docx" | "xlsx" | "legacy" | null */
export function documentKind(value) {
  let path = String(value ?? "");
  try {
    path = new URL(path).pathname;
  } catch {
    path = path.split(/[?#]/)[0];
  }
  try {
    path = decodeURIComponent(path);
  } catch {
    // A malformed escape is not worth a failure; the raw path still has the suffix.
  }

  const match = /\.([a-z0-9]{2,5})$/i.exec(path);
  const extension = match ? match[1].toLowerCase() : "";

  if (extension === "pdf") return "pdf";
  if (extension === "docx" || extension === "docm") return "docx";
  if (extension === "xlsx" || extension === "xlsm") return "xlsx";
  if (extension === "doc" || extension === "xls") return "legacy";
  return null;
}
