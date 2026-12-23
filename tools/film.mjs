/**
 * Verba — 120-second launch film renderer.
 *
 *   node tools/film.mjs                       full render (4K UHD, 24 fps) + audio mux
 *   node tools/film.mjs --stills "3,31.3,47.8"  PNG stills at 1920×1080 for review
 *   node tools/film.mjs --stills "30.8" --out ./some/dir
 *   node tools/film.mjs --web                 rebuild only the landing copy and poster
 *
 * Visuals: tools/film/index.html (real screenshots from store/screenshots/ and the
 * official logo), driven frame by frame through window.__seek(t) in headless Chrome
 * and streamed from Page.startScreencast straight into ffmpeg.
 * Audio: tools/film-audio.mjs writes store/film/verba-launch-film-voiceover-en.mp3,
 * verba-launch-film-music.mp3 and the mixed WAV used for the mux.
 *
 * Final file: store/film/verba-launch-film-120s.mp4
 * Landing copy: landing/assets/verba-film.mp4 (1080p, 8-bit H.264 + AAC) and
 * landing/assets/verba-film-poster.jpg. GitHub Pages does not serve Git LFS
 * objects, so the page gets its own smaller copy. A default render refreshes
 * both files; `--web` does only that from an existing master.
 * Needs: Chrome 116+, ffmpeg/ffprobe on PATH, Node 20+.
 */
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { once } from "node:events";

const ROOT = resolve(import.meta.dirname, "..");
const FILM_OUT = resolve(ROOT, "store/film/verba-launch-film-120s.mp4");
const WEB_OUT = resolve(ROOT, "landing/assets/verba-film.mp4");
const POSTER_OUT = resolve(ROOT, "landing/assets/verba-film-poster.jpg");
const POSTER_AT = 37.1;
const FPS = 24, DURATION = 120, FRAMES = FPS * DURATION;
const W = 1920, H = 1080;
const ARGS = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = ARGS.indexOf(name);
  return i === -1 ? fallback : (ARGS[i + 1] ?? fallback);
};
const STILLS = opt("--stills", null);
const STILL_DIR = resolve(opt("--out", join(tmpdir(), "verba-film-stills")));
const OUT = resolve(opt("--out-file", FILM_OUT));
const DSF = Number(opt("--dsf", STILLS ? 1 : 2));
// Chrome's screencast caps frames at CSS resolution, so a 4K render lays the page out at 2× zoom
// (3840×2160 CSS pixels, pixel ratio 1) instead of rendering at 1920×1080 and scaling up.
const NATIVE4K = !STILLS && DSF === 2;
const VW = NATIVE4K ? W * 2 : W;
const VH = NATIVE4K ? H * 2 : H;
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".wav": "audio/wav",
};
function ffmpeg(args) {
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: "inherit" });
}

// The landing page is served by GitHub Pages, which does not resolve Git LFS
// pointers. Give it a 1080p H.264 copy it can stream and offer as a download,
// plus a poster from the film. The 4K master stays in store/film/.
function writeLandingCopy(master) {
  mkdirSync(resolve(WEB_OUT, ".."), { recursive: true });
  ffmpeg(["-i", master, "-vf", "scale=1920:1080:flags=lanczos",
    "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-r", String(FPS), "-g", "48",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", WEB_OUT]);
  ffmpeg(["-ss", String(POSTER_AT), "-i", master, "-frames:v", "1", "-vf", "scale=1280:720:flags=lanczos", "-q:v", "3", POSTER_OUT]);
  const mb = (statSync(WEB_OUT).size / 1048576).toFixed(1);
  console.log(`[film] landing copy ${WEB_OUT} (${mb} MB) and poster ${POSTER_OUT} (frame at ${POSTER_AT} s)`);
}

if (ARGS.includes("--web")) {
  if (!existsSync(FILM_OUT)) { console.error(`[film] missing master: ${FILM_OUT}`); process.exit(1); }
  writeLandingCopy(FILM_OUT);
  process.exit(0);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const file = resolve(join(ROOT, normalize(pathname)));
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404); res.end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;

const profile = mkdtempSync(join(tmpdir(), "verba-film-chrome-"));
const child = spawn(
  CHROME,
  [
    `--user-data-dir=${profile.replaceAll("\\", "/")}`,
    "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check",
    "--disable-search-engine-choice-screen", "--headless=new", "--hide-scrollbars",
    "--allow-file-access-from-files", "--lang=en-US", "--window-size=1920,1080", "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] }
);
let stderr = "";
child.stderr?.setEncoding("utf8");
child.stderr?.on("data", (c) => (stderr += c));

const toChrome = child.stdio[3];
const fromChrome = child.stdio[4];
let buffer = "";
let nextId = 1;
const pending = new Map();
const listeners = new Map();
function send(method, params = {}, sessionId, timeoutMs = 120000) {
  const id = nextId++;
  const message = { id, method, params };
  if (sessionId) message.sessionId = sessionId;
  return new Promise((res, rej) => {
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`timeout: ${method}`)); }, timeoutMs);
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); res(v); },
      reject: (e) => { clearTimeout(timer); rej(e); },
    });
    toChrome.write(JSON.stringify(message) + "\u0000");
  });
}
fromChrome.setEncoding("utf8");
fromChrome.on("data", (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf("\u0000")) >= 0) {
    const raw = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 1);
    if (!raw) continue;
    let m;
    try { m = JSON.parse(raw); } catch { continue; }
    if (m.method && listeners.has(m.method)) { listeners.get(m.method)(m.params, m.sessionId); if (m.id == null) continue; }
    const waiter = m.id != null ? pending.get(m.id) : null;
    if (!waiter) continue;
    pending.delete(m.id);
    if (m.error) waiter.reject(new Error(m.error.message));
    else waiter.resolve(m.result);
  }
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const note = (text) => console.log(`[film] ${text}`);

function probeDuration(file) {
  return execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim();
}
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

let sessionId = null;
try {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: NATIVE4K ? 1 : DSF, mobile: false }, sessionId);
  await send("Page.navigate", { url: `http://127.0.0.1:${PORT}/tools/film/index.html${NATIVE4K ? "?zoom=2" : ""}` }, sessionId);

  const evaluate = async (expression, awaitPromise = false, timeoutMs = 120000) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true }, sessionId, timeoutMs);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value;
  };

  // Wait for fonts, images and the first paint.
  let info = null;
  for (let attempt = 0; attempt < 240; attempt++) {
    await sleep(250);
    const raw = await evaluate("JSON.stringify({ ready: Boolean(window.__ready), font: window.__font ?? null, errors: window.__errors ?? [], broken: [...document.images].filter((i) => i.complete && !i.naturalWidth).map((i) => i.src.split('/').slice(-2).join('/')) })");
    info = JSON.parse(raw);
    if (info.ready) break;
    if (attempt === 239) throw new Error("film page never became ready");
  }
  note(`page ready; fonts Inter=${info.font?.inter} serif=${info.font?.serif} errors=${info.errors.length} broken=${info.broken.length}`);
  if (info.errors.length) note(`page errors: ${JSON.stringify(info.errors.slice(0, 5))}`);
  if (info.broken.length) note(`broken images: ${JSON.stringify(info.broken)}`);

  if (STILLS) {
    mkdirSync(STILL_DIR, { recursive: true });
    const times = String(STILLS).split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      await evaluate(`(async () => { window.__seek(${t}); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })()`, true);
      const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, sessionId);
      const file = join(STILL_DIR, `${String(i).padStart(2, "0")}-t${t.toFixed(1).padStart(5, "0")}.png`);
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      note(`still ${t}s -> ${file}`);
    }
  } else {
    // ---- full render ----
    const work = mkdtempSync(join(tmpdir(), "verba-film-render-"));
    const videoPath = join(work, "video.mp4");
    const mixPath = join(work, "mix.wav");
    try {
      note("audio: voiceover + score + sound design");
      execFileSync(process.execPath, [join(ROOT, "tools/film-audio.mjs"), "--mix", mixPath], { stdio: "inherit" });

      // Screencast frame queue
      const queue = [];
      const waiters = [];
      listeners.set("Page.screencastFrame", (p) => {
        const buf = Buffer.from(p.data, "base64");
        send("Page.screencastFrameAck", { sessionId: p.sessionId }, sessionId, 10000).catch(() => {});
        if (waiters.length) waiters.shift()(buf);
        else queue.push(buf);
      });
      const nextFrame = (timeoutMs = 20000) => new Promise((res, rej) => {
        if (queue.length) { res(queue.shift()); return; }
        const timer = setTimeout(() => rej(new Error("screencast frame timeout")), timeoutMs);
        waiters.push((buf) => { clearTimeout(timer); res(buf); });
      });

      await send("Page.startScreencast", { format: "jpeg", quality: 96, maxWidth: W * DSF, maxHeight: H * DSF, everyNthFrame: 1 }, sessionId);
      const seek = (t) => evaluate(`(async () => { window.__seek(${t}); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })()`, true, 20000);

      // Warm-up frame (state 0) and size discovery.
      await seek(0);
      await sleep(120);
      while (queue.length) queue.shift();
      let frameBuf;
      for (let attempt = 0; attempt < 3; attempt++) {
        await seek(0);
        try { frameBuf = await nextFrame(6000); break; } catch { /* retry */ }
      }
      if (!frameBuf) throw new Error("no screencast frame received");
      const size = jpegSize(frameBuf) ?? { width: W * DSF, height: H * DSF };
      note(`frame size ${size.width}x${size.height} (target ${W * DSF}x${H * DSF})`);
      const targetW = W * DSF, targetH = H * DSF;
      const vf = size.width === targetW && size.height === targetH ? [] : ["-vf", `scale=${targetW}:${targetH}:flags=lanczos`];

      const ff = spawn("ffmpeg", [
        "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", String(FPS), "-i", "pipe:0",
        ...vf,
        "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
        "-r", String(FPS), "-g", "48", "-movflags", "+faststart", videoPath,
      ], { stdio: ["pipe", "ignore", "inherit"] });
      let ffErr = null;
      ff.on("error", (e) => (ffErr = e));
      const ffClosed = once(ff, "close");

      const started = Date.now();
      let written = 0;
      for (let i = 0; i < FRAMES; i++) {
        const t = i / FPS;
        await seek(t);
        let buf;
        try {
          buf = await nextFrame(15000);
        } catch {
          // A repaint nudge: shift the grain by one pixel and wait again.
          await evaluate(`(() => { const g = document.getElementById("grain"); g.style.backgroundPosition = "${(i % 3) + 1}px ${(i % 2) + 1}px"; return true; })()`);
          buf = await nextFrame(15000);
        }
        if (ffErr) throw ffErr;
        if (ff.stdin.write(buf) === false) await once(ff.stdin, "drain");
        written += 1;
        if (written % 120 === 0 || written === FRAMES) {
          const secs = (Date.now() - started) / 1000;
          note(`frames ${written}/${FRAMES}  t=${(written / FPS).toFixed(1)}s  ${(written / secs).toFixed(1)} fps  elapsed ${secs.toFixed(0)}s`);
        }
      }
      ff.stdin.end();
      const [code] = await ffClosed;
      if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
      const vDur = probeDuration(videoPath);
      note(`silent video ${vDur}s written`);

      mkdirSync(resolve(OUT, ".."), { recursive: true });
      ffmpeg(["-i", videoPath, "-i", mixPath, "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", "2",
        "-t", String(DURATION), "-movflags", "+faststart", OUT]);
      const pj = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,channels,sample_rate", "-of", "json", OUT], { encoding: "utf8" }));
      const parts = pj.streams.map((s) => s.codec_type === "video" ? `video ${s.codec_name} ${s.width}x${s.height} ${s.r_frame_rate}` : `audio ${s.codec_name} ${s.channels}ch ${s.sample_rate}Hz`);
      note(`wrote ${OUT}`);
      note(`${Number(pj.format.duration).toFixed(2)} s, ${(Number(pj.format.size) / 1048576).toFixed(1)} MB, ${parts.join(" + ")}`);
      if (OUT === FILM_OUT) writeLandingCopy(FILM_OUT);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
} catch (error) {
  console.error(`[film] failed: ${error.message}`);
  if (stderr.trim()) console.error(stderr.slice(-1200));
  process.exitCode = 1;
} finally {
  try { await send("Browser.close", {}, undefined, 5000); } catch { child.kill(); }
  server.close();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}
