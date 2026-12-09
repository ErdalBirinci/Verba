/**
 * PDF URL handling shared by the service worker.
 *
 * Chrome's PDF viewer is a browser-internal page, so a PDF tab cannot be
 * scripted. The worker notices such navigations and reopens them in
 * `src/viewer.html`, which may run scripts. `verba=original` asks for the
 * opposite: the file in Chrome's own viewer, to download or print it.
 */
export const ORIGINAL_FLAG = "original";

/** Whether the browser would hand this URL to its own PDF viewer. */
export function isPdfUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get("verba") === ORIGINAL_FLAG) return false;
    return /\.pdf$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

/** The viewer address for a PDF, optionally translating right away. */
export function viewerUrl(viewerBase, fileUrl, translate) {
  const url = new URL(viewerBase);
  url.searchParams.set("file", fileUrl);
  if (translate) url.searchParams.set("translate", "1");
  return url.toString();
}
