import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "landing");
// Ignore the shell's PORT variable: it is often set to 0 by the tool runner.
const port = Number(process.argv[3] ?? process.env.VERBA_PORT ?? 4173);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".zip": "application/zip",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".vtt": "text/vtt; charset=utf-8",
};

createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";

    const filePath = resolve(join(root, normalize(pathname)));
    if (!filePath.startsWith(root)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Forbidden");
      return;
    }

    const body = await readFile(filePath);
    const type = TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";

    // Byte ranges let the browser's video player start and seek without
    // downloading the whole clip first. GitHub Pages does this in production.
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
    if (range && (range[1] || range[2])) {
      const size = body.length;
      const start = Math.max(0, range[1] ? Number(range[1]) : size - Number(range[2]));
      const end = Math.min(size - 1, range[1] && range[2] ? Number(range[2]) : size - 1);
      if (start > end) {
        response.writeHead(416, { "Content-Range": `bytes */${size}` });
        response.end();
        return;
      }
      const chunk = body.subarray(start, end + 1);
      response.writeHead(206, {
        "Content-Type": type,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunk.length,
        "Cache-Control": "no-store",
      });
      response.end(chunk);
      return;
    }

    response.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store" });
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    response.end("<!doctype html><title>404</title><h1>404 — not found</h1>");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Verba landing ready on http://127.0.0.1:${port} (pid ${process.pid})`);
});
