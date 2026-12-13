#!/usr/bin/env node
/**
 * Store promo tiles — renders the two Chrome Web Store promo images with the
 * same colours and fonts as the landing page and writes them into store/promo/.
 *
 *   node tools/promo.mjs
 *
 * Both tiles are drawn by Chrome at device pixel ratio 1 and captured at their
 * exact size: 440×280 for the small tile, 1400×560 for the marquee. The page is
 * plain HTML with the brand tokens from landing/styles.css, so re-running it
 * after a brand change keeps the tiles in step.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const OUT = join(root, "store/promo");
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

const MARK = `<svg viewBox="0 0 64 64" role="img" aria-label="Verba">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#5b52fa" /><stop offset="0.55" stop-color="#ad5cf2" />
    <stop offset="1" stop-color="#21d4ed" />
  </linearGradient></defs>
  <rect width="64" height="64" rx="15" fill="url(#g)" />
  <path d="M21 19 L33 32 L21 45" fill="none" stroke="#fff" stroke-width="6.5"
    stroke-linecap="round" stroke-linejoin="round" />
  <path d="M36 19 L48 32 L36 45" fill="none" stroke="#fff" stroke-opacity="0.72"
    stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" />
</svg>`;

const HEAD = (width, height, css) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@300;400;500;600;700&display=swap">
<style>
  :root{
    --bg:#06050b; --text:#f5f2fc; --muted:#a6a1c0;
    --grad:linear-gradient(120deg,#8b93ff,#c084fc 52%,#67e8f9);
    --sans:"Inter",-apple-system,"Segoe UI",system-ui,sans-serif;
    --serif:"Instrument Serif","Iowan Old Style",Georgia,serif;
  }
  *{box-sizing:border-box;margin:0}
  html,body{width:${width}px;height:${height}px;overflow:hidden}
  body{background:var(--bg);color:var(--text);font-family:var(--sans);
    -webkit-font-smoothing:antialiased}
  .stage{position:relative;width:100%;height:100%;overflow:hidden}
  .glow{position:absolute;inset:0;pointer-events:none;
    background:
      radial-gradient(60% 80% at 12% 0%, rgba(139,147,255,.30) 0%, rgba(139,147,255,0) 62%),
      radial-gradient(55% 70% at 88% 100%, rgba(33,212,237,.22) 0%, rgba(33,212,237,0) 64%),
      radial-gradient(50% 60% at 62% 18%, rgba(173,92,242,.22) 0%, rgba(173,92,242,0) 70%)}
  .rule{position:absolute;left:0;right:0;height:1px;background:rgba(255,255,255,.08)}
  ${css}
</style></head><body><div class="stage"><div class="glow"></div>`;

const SMALL = HEAD(440, 280, `
  .body{position:absolute;left:36px;top:0;right:36px;bottom:0;
    display:flex;flex-direction:column;justify-content:center;gap:18px}
  .row{display:flex;align-items:center;gap:14px}
  .mark{width:58px;height:58px;flex:none}
  .mark svg{width:100%;height:100%;display:block;filter:drop-shadow(0 10px 24px rgba(91,82,250,.35))}
  .word{font-size:42px;font-weight:600;letter-spacing:-0.025em;line-height:1}
  .tag{font-size:17px;font-weight:400;line-height:1.45;color:var(--muted);max-width:19em}
  .bar{position:absolute;left:36px;right:36px;bottom:26px;height:3px;border-radius:2px;background:var(--grad)}
`) + `
  <div class="body">
    <div class="row"><div class="mark">${MARK}</div><div class="word">Verba</div></div>
    <p class="tag">Read the world in your language.</p>
  </div>
  <div class="bar"></div>
</div></body></html>`;

const MARQUEE = HEAD(1400, 560, `
  .body{position:absolute;left:96px;top:0;bottom:0;display:flex;flex-direction:column;
    justify-content:center;gap:26px;max-width:760px}
  .row{display:flex;align-items:center;gap:24px}
  .mark{width:104px;height:104px;flex:none}
  .mark svg{width:100%;height:100%;display:block;filter:drop-shadow(0 18px 44px rgba(91,82,250,.4))}
  .word{font-size:96px;font-weight:600;letter-spacing:-0.03em;line-height:1}
  .tag{font-family:var(--serif);font-size:46px;line-height:1.2;color:var(--muted)}
  .tag em{font-style:italic;color:#f5f2fc}
  .wide{position:absolute;right:-40px;top:50%;transform:translateY(-50%);
    width:440px;height:440px;opacity:.12}
  .wide svg{width:100%;height:100%;display:block}
  .bar{position:absolute;left:96px;bottom:64px;width:180px;height:4px;border-radius:2px;background:var(--grad)}
`) + `
  <div class="wide">${MARK}</div>
  <div class="body">
    <div class="row"><div class="mark">${MARK}</div><div class="word">Verba</div></div>
    <p class="tag">Read the world in <em>your language.</em></p>
  </div>
  <div class="bar"></div>
</div></body></html>`;

const TILES = [
  { file: "small-verba-440x280.png", width: 440, height: 280, html: SMALL },
  { file: "marquee-verba-1400x560.png", width: 1400, height: 560, html: MARQUEE },
];

/* ---------------------------------------------------------------- *
 * Chrome over the DevTools pipe
 * ---------------------------------------------------------------- */

const profile = mkdtempSync(join(tmpdir(), "verba-promo-"));
const child = spawn(
  CHROME,
  [
    `--user-data-dir=${profile.replaceAll("\\", "/")}`,
    "--remote-debugging-pipe",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-search-engine-choice-screen",
    "--headless=new",
    "--hide-scrollbars",
    "--allow-file-access-from-files",
    "--lang=en-US",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] }
);

const toChrome = child.stdio[3];
const fromChrome = child.stdio[4];
let buffer = "";
let nextId = 1;
const pending = new Map();

function send(method, params = {}, sessionId, timeoutMs = 60000) {
  const id = nextId++;
  const message = { id, method, params };
  if (sessionId) message.sessionId = sessionId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`timeout: ${method}`));
    }, timeoutMs);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    toChrome.write(`${JSON.stringify(message)}\u0000`);
  });
}

fromChrome.setEncoding("utf8");
fromChrome.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\u0000")) >= 0) {
    const raw = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (!raw) continue;
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      continue;
    }
    const waiter = message.id != null ? pending.get(message.id) : null;
    if (!waiter) continue;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  }
});

/* ---------------------------------------------------------------- *
 * Run
 * ---------------------------------------------------------------- */

mkdirSync(OUT, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "verba-promo-html-"));

try {
  for (const tile of TILES) {
    const file = join(work, `${tile.width}x${tile.height}.html`);
    writeFileSync(file, tile.html, "utf8");

    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);
    await send(
      "Emulation.setDeviceMetricsOverride",
      { width: tile.width, height: tile.height, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await send("Page.navigate", { url: `file:///${file.replaceAll("\\", "/")}` }, sessionId);

    // The fonts come from Google Fonts, so wait for the load, the webfonts and
    // two animation frames before the picture is taken.
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const ready = await send(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            if (document.readyState !== "complete") return false;
            await document.fonts.ready;
            const inter = document.fonts.check('600 42px "Inter"');
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            return inter;
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
      if (ready.result?.value === true) break;
      if (attempt === 59) throw new Error(`Inter did not load for ${tile.file}`);
      await new Promise((done) => setTimeout(done, 500));
    }

    const { data } = await send(
      "Page.captureScreenshot",
      {
        format: "png",
        captureBeyondViewport: false,
        clip: { x: 0, y: 0, width: tile.width, height: tile.height, scale: 1 },
      },
      sessionId
    );
    const png = Buffer.from(data, "base64");
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const colourType = png.readUInt8(25);
    writeFileSync(join(OUT, tile.file), png);
    console.log(
      `wrote store/promo/${tile.file} ${width}x${height} colour ${colourType} ${png.length} bytes`
    );
    if (width !== tile.width || height !== tile.height) throw new Error(`${tile.file}: wrong size`);
    if (colourType !== 2) throw new Error(`${tile.file}: not 24-bit RGB (colour type ${colourType})`);
    await send("Target.closeTarget", { targetId });
  }
} finally {
  try {
    await send("Browser.close");
  } catch {
    child.kill();
  }
}
