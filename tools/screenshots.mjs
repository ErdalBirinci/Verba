/**
 * Store screenshots — drives the real unpacked extension in Chrome over the
 * DevTools pipe and writes 1280×800 PNGs into store/screenshots/.
 *
 *   node tools/screenshots.mjs            every frame this script takes
 *   node tools/screenshots.mjs page       only 03-page-translation.png
 *   node tools/screenshots.mjs pdf        only 04-pdf-viewer.png
 *   node tools/screenshots.mjs document   only 06-document-reader.png
 *   node tools/screenshots.mjs card hover
 *   node tools/screenshots.mjs --engine ondevice   every frame, without the API
 *   node tools/screenshots.mjs pdf --ext <unpacked verba-1.2.2.zip folder>
 *
 * Frames: card (01), hover (02), page (03), pdf (04), popup (05), document (06).
 * `--ext <dir>` loads another unpacked build instead of `extension/`, so a frame
 * can be taken from the package that ships.
 *
 * Branded Chrome ignores --load-extension, so the browser runs with
 * --enable-unsafe-extension-debugging and the extension is loaded through
 * Extensions.loadUnpacked. Set CHROME_PATH if Chrome lives elsewhere.
 *
 * Frames use MyMemory's free API by default, so its free daily allowance has to
 * be available while the script runs. When it is spent, pass
 * `--engine ondevice`: Chrome's on-device translator needs no quota and answers
 * the same way, at the cost of one model download per profile (about 30 s).
 *
 * Page mode needs a text-first page: on a Wikipedia article the first
 * PAGE_MAX_SEGMENTS blocks are site chrome, so the body never gets translated.
 * danluu.com/teach-debugging puts its paragraphs first, and the frame is caught
 * while the run is still going. A spent quota makes page mode walk
 * its blocks without translating them, so the frame is only written once the
 * page text has actually changed; otherwise the run fails and writes nothing.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { reportDocx } from "./doc-fixtures.mjs";

const FRAMES = ["card", "hover", "page", "pdf", "popup", "document"];

const ROOT = resolve(import.meta.dirname, "..");
const SHOTS = resolve(ROOT, "store", "screenshots");
const ARTICLE = "https://en.wikipedia.org/wiki/Sensory_system";
const PAGE_VIEW = "https://danluu.com/teach-debugging/";
const ARGS = process.argv.slice(2);
const OPTIONS = ["--engine", "--ext", "--pdf"];

function option(name, fallback) {
  const index = ARGS.indexOf(name);
  return index === -1 ? fallback : (ARGS[index + 1] ?? fallback);
}

const ENGINE = option("--engine", "mymemory");
const EXT = resolve(option("--ext", resolve(ROOT, "extension"))).replaceAll("\\", "/");
// A public PDF whose address ends in .pdf, which is how the reader picks the
// PDF path; the name in the bar is the last segment of the URL. `--pdf <url>`
// swaps in another one.
const PDF = option("--pdf", "https://css4.pub/2015/textbook/somatosensory.pdf");
// Drop the options and their values before the frame names are read.
const WANTED = parseArgs(
  ARGS.filter((arg, index) => !OPTIONS.includes(arg) && !OPTIONS.includes(ARGS[index - 1]))
);
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

function parseArgs(argv) {
  const names = argv.filter((arg) => !arg.startsWith("-"));
  if (!names.length) return new Set(FRAMES);
  const unknown = names.filter((name) => !FRAMES.includes(name));
  if (unknown.length) {
    console.error(`Unknown frame(s): ${unknown.join(", ")} — pick from ${FRAMES.join(", ")}.`);
    process.exit(2);
  }
  return new Set(names);
}

mkdirSync(SHOTS, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "verba-chrome-"));

const child = spawn(
  CHROME,
  [
    `--user-data-dir=${profile.replaceAll("\\", "/")}`,
    "--enable-unsafe-extension-debugging",
    "--remote-debugging-pipe",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-search-engine-choice-screen",
    // Component updates stay on: Chrome's on-device translator ships its model
    // as a component, and blocking it leaves the download waiting forever.
    "--headless=new",
    "--window-size=1280,800",
    "--lang=en-US",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] }
);

let stderr = "";
child.stderr?.setEncoding("utf8");
child.stderr?.on("data", (chunk) => (stderr += chunk));

/* ---------------------------------------------------------------- *
 * DevTools pipe transport
 * ---------------------------------------------------------------- */

const toChrome = child.stdio[3];
const fromChrome = child.stdio[4];
let buffer = "";
const pending = new Map();
const contexts = new Map();
let nextId = 1;

function send(method, params = {}, sessionId, timeoutMs = 40000) {
  const id = nextId++;
  const message = { id, method, params };
  if (sessionId) message.sessionId = sessionId;
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectPromise(new Error(`timeout: ${method}`));
    }, timeoutMs);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        rejectPromise(error);
      },
    });
    toChrome.write(`${JSON.stringify(message)}\0`);
  });
}

fromChrome.setEncoding("utf8");
fromChrome.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\0")) >= 0) {
    const raw = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (!raw) continue;
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      continue;
    }
    if (message.method === "Runtime.executionContextCreated" && message.sessionId) {
      const list = contexts.get(message.sessionId) ?? [];
      list.push(message.params.context);
      contexts.set(message.sessionId, list);
      continue;
    }
    const waiter = message.id != null ? pending.get(message.id) : null;
    if (!waiter) continue;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const note = (text) => process.stderr.write(`[shots] ${text}\n`);

function waitFor(fn, timeoutMs, label) {
  const started = Date.now();
  return (async () => {
    while (Date.now() - started < timeoutMs) {
      const value = await fn();
      if (value) return value;
      await sleep(300);
    }
    throw new Error(`gave up waiting for ${label}`);
  })();
}

/* ---------------------------------------------------------------- *
 * Tabs
 * ---------------------------------------------------------------- */

async function openTab(url, width = 1280, height = 800, deviceScaleFactor = 1) {
  const { targetId } = await send("Target.createTarget", { url });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  contexts.set(sessionId, []);
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width, height, deviceScaleFactor, mobile: false },
    sessionId
  );

  const evaluate = async (expression, timeoutMs) => {
    const result = await send(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
      timeoutMs
    );
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  };

  /** Evaluates inside the extension's content-script world (closed shadow root reachable). */
  const evaluateContent = async (expression) => {
    for (const context of contexts.get(sessionId) ?? []) {
      if (context.auxData?.type !== "isolated") continue;
      try {
        const result = await send(
          "Runtime.evaluate",
          { expression, contextId: context.id, returnByValue: true, awaitPromise: true },
          sessionId
        );
        if (result.exceptionDetails) continue;
        if (result.result?.value !== undefined) return result.result.value;
      } catch {
        // context went away between the listing and the call
      }
    }
    return undefined;
  };

  return { targetId, sessionId, evaluate, evaluateContent };
}

async function capture(sessionId, file) {
  const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
  const png = Buffer.from(data, "base64");
  writeFileSync(join(SHOTS, file), png);
  return {
    file: `store/screenshots/${file}`,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    bytes: png.length,
  };
}

const dismissTip = (tab) =>
  tab.evaluateContent(
    `(() => { const button = globalThis.Verba?.state?.shadow?.querySelector('[data-action="tip-close"]'); if (!button) return false; button.click(); return true; })()`
  );

/** Sends a content message to the tab whose address contains `match`. */
async function tellTab(bridge, match, message) {
  return bridge.evaluate(`(async () => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((item) => (item.url || "").includes(${JSON.stringify(match)}));
    if (!tab) return { ok: false, urls: tabs.map((item) => item.url).slice(0, 8) };
    try {
      await chrome.tabs.sendMessage(tab.id, ${JSON.stringify(message)});
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  })()`);
}

/* ---------------------------------------------------------------- *
 * Frames
 * ---------------------------------------------------------------- */

/**
 * The article frames are captured at 1:1. A 1.25x zoom was tried to make the
 * card text larger, but Wikipedia's header overlaps itself at the narrower
 * layout width, so the frame looked broken. The popup frame does scale, because
 * its page is plain markup.
 */
async function openArticle(zoom = 1) {
  const article = await openTab(ARTICLE, Math.round(1280 / zoom), Math.round(800 / zoom), zoom);
  await waitFor(
    async () => (await article.evaluate("document.readyState")) === "complete",
    45000,
    "article load"
  );
  await waitFor(
    async () => (await article.evaluateContent("Boolean(globalThis.Verba?.card)")) === true,
    25000,
    "content script"
  );
  await sleep(600);
  return article;
}

async function clearOverlays(article) {
  await send(
    "Input.dispatchKeyEvent",
    { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
    article.sessionId
  );
  await send(
    "Input.dispatchKeyEvent",
    { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
    article.sessionId
  );
  await article.evaluate("window.getSelection()?.removeAllRanges()");
  await send(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: 1270, y: 790, modifiers: 0 },
    article.sessionId
  );
  await sleep(500);
}

async function frameCard(bridge, article) {
  const selection = await article.evaluate(`(() => {
    const paragraph = [...document.querySelectorAll("#mw-content-text p")]
      .find((node) => node.textContent.trim().length > 220);
    if (!paragraph) return null;
    paragraph.scrollIntoView({ block: "center" });
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const selected = window.getSelection();
    selected.removeAllRanges();
    selected.addRange(range);
    const box = range.getBoundingClientRect();
    return {
      text: selected.toString().replace(/\\s+/g, " ").trim().slice(0, 900),
      x: Math.round(box.left + box.width / 2),
      y: Math.round(box.top + Math.min(box.height / 2, 60)),
    };
  })()`);
  if (!selection) throw new Error("no paragraph to select");

  await send(
    "Input.dispatchMouseEvent",
    { type: "mouseReleased", x: selection.x, y: selection.y, button: "left", clickCount: 1 },
    article.sessionId
  );
  await sleep(900);

  const sent = await tellTab(bridge, "wikipedia.org", {
    type: "verba:open-card",
    text: selection.text,
  });
  if (!sent?.ok) throw new Error(`card message failed: ${JSON.stringify(sent)}`);

  const result = await waitFor(async () => {
    const text = await article.evaluateContent(
      'globalThis.Verba?.state?.card?.querySelector(".verba-result")?.textContent?.trim() ?? ""'
    );
    return text && text.length > 3 ? text : null;
  }, 45000, "card translation");

  await dismissTip(article);
  await send(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: 1270, y: 790, modifiers: 0 },
    article.sessionId
  );
  await sleep(700);
  return {
    card: await capture(article.sessionId, "01-hero-card.png"),
    selection: selection.text.slice(0, 100),
    cardResult: result,
  };
}

async function frameHover(article) {
  const word = await article.evaluate(`(() => {
    const paragraph = [...document.querySelectorAll("#mw-content-text p")]
      .find((node) => node.textContent.trim().length > 220);
    paragraph.scrollIntoView({ block: "center" });
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const match = /\\b[A-Za-z]{7,}\\b/.exec(node.textContent);
      if (!match) continue;
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const box = range.getBoundingClientRect();
      if (!box.width || box.top < 120) continue;
      return { word: match[0], x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
    }
    return null;
  })()`);
  if (!word) throw new Error("no hover word found");

  await send(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: word.x - 60, y: word.y, modifiers: 2 },
    article.sessionId
  );
  await send(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: word.x, y: word.y, modifiers: 2 },
    article.sessionId
  );

  const hoverText = await waitFor(async () => {
    const text = await article.evaluateContent(
      'globalThis.Verba?.state?.shadow?.querySelector(".verba-hover__text")?.textContent?.trim() ?? ""'
    );
    if (!text) return null;
    const loading = await article.evaluateContent(
      'globalThis.Verba?.state?.shadow?.querySelector(".verba-hover")?.classList.contains("is-loading") ?? true'
    );
    return !loading && text.length > 2 ? text : null;
  }, 30000, "hover translation");

  await dismissTip(article);
  await sleep(300);
  return {
    hover: await capture(article.sessionId, "02-hover-tooltip.png"),
    hoverWord: word.word,
    hoverText,
  };
}

async function framePage(bridge) {
  const tab = await openTab(PAGE_VIEW);
  // A light article under the store's dark UI reads better than a dark one.
  await send(
    "Emulation.setEmulatedMedia",
    { features: [{ name: "prefers-color-scheme", value: "light" }] },
    tab.sessionId
  );
  await waitFor(
    async () => (await tab.evaluate("document.readyState")) === "complete",
    45000,
    "page view load"
  );
  await waitFor(
    async () => (await tab.evaluateContent("Boolean(globalThis.Verba?.page)")) === true,
    25000,
    "page view content script"
  );
  await sleep(800);
  const readLead = () =>
    tab.evaluate('document.querySelector("p")?.textContent?.trim().slice(0, 60) ?? ""');
  const originalLead = await readLead();

  await dismissTip(tab);

  const sent = await tellTab(bridge, "danluu.com", { type: "verba:translate-page" });
  if (!sent?.ok) throw new Error(`page message failed: ${JSON.stringify(sent)}`);

  const bar = await waitFor(async () => {
    const state = await tab.evaluateContent(`(() => {
      const node = globalThis.Verba?.state?.shadow?.querySelector('.verba-page');
      if (!node) return null;
      return {
        hidden: node.hidden,
        mode: node.dataset.mode,
        text: node.querySelector('.verba-page__text')?.textContent?.trim() ?? '',
        count: node.querySelector('.verba-page__count')?.textContent?.trim() ?? '',
      };
    })()`);
    if (!state || state.hidden) return null;
    if (state.mode === "error" || state.mode === "done") return state;
    // Caught early on purpose: the frame shows a run in progress, and one odd
    // block late in the article must not decide whether the frame exists.
    return Number(String(state.count || "").split("/")[0].trim()) >= 10 ? state : null;
  }, 120000, "page progress");
  if (bar.mode === "error") throw new Error(`page translation error: ${bar.text} (${bar.count})`);

  const pageLead = await readLead();
  if (pageLead === originalLead) {
    throw new Error(
      "page text is unchanged — the engine answered nothing (spent quota or a blocked request), so no frame was written"
    );
  }
  const paragraphs = await tab.evaluate(
    `[...document.querySelectorAll("p")].slice(0, 12).map((p) => p.textContent.trim().slice(0, 24))`
  );
  const shot = await capture(tab.sessionId, "03-page-translation.png");

  await tab.evaluateContent(
    `globalThis.Verba?.state?.shadow?.querySelector('[data-action="page-stop"]')?.click()`
  );
  await sleep(500);
  return { page: shot, bar, pageLead, paragraphs };
}

async function frameDocument(extensionId) {
  const dir = mkdtempSync(join(tmpdir(), "verba-doc-"));
  const file = join(dir, "quarterly-report.docx").replaceAll("\\", "/");
  writeFileSync(file, reportDocx());

  try {
    const viewer = await openTab(`chrome-extension://${extensionId}/src/viewer.html`);
    await waitFor(
      async () => (await viewer.evaluate('!document.getElementById("start").hidden')) === true,
      20000,
      "reader"
    );

    // The file goes in through the page's own picker, as a user would load it.
    const { root } = await send("DOM.getDocument", {}, viewer.sessionId);
    const { nodeId } = await send(
      "DOM.querySelector",
      { nodeId: root.nodeId, selector: "#pick" },
      viewer.sessionId
    );
    await send("DOM.setFileInputFiles", { files: [file], nodeId }, viewer.sessionId);

    await waitFor(
      async () => (await viewer.evaluate('Boolean(document.querySelector("#doc h1"))')) === true,
      25000,
      "word document"
    );

    await viewer.evaluate('document.getElementById("translate").click()');
    const done = await waitFor(
      async () => {
        const state = await viewer.evaluate(`({
          running: document.getElementById("translate").dataset.running,
          status: document.getElementById("status").textContent.trim(),
          error: document.getElementById("error").hidden ? "" : document.getElementById("error").textContent.trim(),
        })`);
        if (state.error) throw new Error(`document translation error: ${state.error}`);
        return state.running === "false" && state.status ? state : null;
      },
      90000,
      "document translation"
    );

    await sleep(500);
    return {
      document: await capture(viewer.sessionId, "06-document-reader.png"),
      documentStatus: done.status,
      documentText: await viewer.evaluate(
        `[...document.querySelectorAll("#doc .page__text > p:not(.page__label)")].map((node) => node.textContent).slice(0, 3)`
      ),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A PDF opened in the reader with `translate=1`, the same hand-off a PDF link
 * gets from the background worker. The frame is held until the run ends, so the
 * status line reads "Document translated" and "Show original" is in frame.
 */
async function framePdf(extensionId) {
  const viewer = await openTab(
    `chrome-extension://${extensionId}/src/viewer.html?file=${encodeURIComponent(PDF)}&translate=1`
  );
  const read = () =>
    viewer.evaluate(`({
      status: document.getElementById("status").textContent,
      error: document.getElementById("error").hidden ? "" : document.getElementById("error").textContent,
      restore: !document.getElementById("restore").hidden,
      blocks: document.querySelectorAll("#doc *").length,
    })`);

  // The on-device translator sometimes refuses the first call in a fresh
  // profile, so a fatal error from the run is retried from the same button.
  const deadline = Date.now() + 1800000;
  let state = null;
  let tries = 0;
  while (!state) {
    if (Date.now() > deadline) throw new Error("gave up waiting for pdf translation");
    const now = await read();
    if (now.error) {
      tries += 1;
      if (tries > 3) throw new Error(`pdf reader: ${now.error}`);
      note(`pdf: ${now.error} — retrying ${tries}`);
      await viewer.evaluate('document.getElementById("translate").click()');
      await sleep(3000);
      continue;
    }
    // A run that skipped a block ends with the same words plus a count.
    if (now.status.startsWith("Document translated") && now.blocks > 0) state = now;
    else await sleep(400);
  }
  await sleep(600);
  note(`pdf: ${state.status}, ${state.blocks} nodes`);
  return { pdf: await capture(viewer.sessionId, "04-pdf-viewer.png"), pdfStatus: state.status };
}

async function framePopup(extensionId) {
  const popup = await openTab(`chrome-extension://${extensionId}/src/popup.html`, 420, 900);
  await waitFor(
    async () => await popup.evaluate("Boolean(document.getElementById('source'))"),
    20000,
    "popup"
  );
  await popup.evaluate(`(() => {
    const source = document.getElementById("source");
    source.value = "The quietest part of the city is the river at dawn, where the water moves through stone it has touched for a thousand years.";
    source.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("translate").click();
    return true;
  })()`);

  let snap = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    snap = await waitFor(async () => {
      const state = await popup.evaluate(
        "({ text: document.getElementById('result-text').textContent, error: document.getElementById('error').hidden ? '' : document.getElementById('error').textContent })"
      );
      if (state.error) return { failed: state };
      return state.text && state.text.trim().length > 3 ? state : null;
    }, 30000, "popup translation").catch((error) => ({ failed: { message: error.message } }));
    if (!snap.failed) break;
    await sleep(3000);
    await popup.evaluate("document.getElementById('translate').click()");
  }
  if (snap.failed) throw new Error(`popup translation failed: ${JSON.stringify(snap.failed)}`);
  const popupResult = await popup.evaluate(
    "({ text: document.getElementById('result-text').textContent, meta: document.getElementById('result-meta').textContent, engine: document.getElementById('result-engine').textContent })"
  );
  await sleep(400);

  const { height } = await popup.evaluate(
    "({ height: Math.ceil(document.body.getBoundingClientRect().height) })"
  );
  // The popup is drawn as large as the 800 px frame allows and no larger, so
  // the whole popup stays in the picture and its text is still readable once
  // the store shows the frame at 640 px wide. 760 px of height are free.
  const popupHeight = Math.min(height, 860);
  const scale = Math.min(2, Math.round((760 / popupHeight) * 100) / 100);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 420, height: 900, deviceScaleFactor: scale, mobile: false },
    popup.sessionId
  );
  await sleep(300);
  const raw = await send(
    "Page.captureScreenshot",
    {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: 384, height: popupHeight, scale: 1 },
    },
    popup.sessionId
  );

  // The popup's natural 384 px width is too narrow for the store frame, so the
  // scaled capture is placed on a plain 1280×800 stage; the popup itself is
  // untouched and no frame, border or shadow is drawn around it.
  const stage = await openTab(
    `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;width:1280px;height:800px;overflow:hidden}
      body{background:radial-gradient(900px 520px at 22% 18%, #2a1e52 0%, #14101f 48%, #0b0910 100%);
        display:grid;place-items:center;font-family:Inter,system-ui,sans-serif}
      .frame img{display:block;width:${Math.round(384 * scale)}px}
    </style></head><body><div class="frame"><img id="popup" alt=""></div></body></html>`)}`
  );
  // The picture enters the stage through the page, so it never has to fit in a
  // navigation address.
  await stage.evaluate(
    `document.getElementById("popup").src = "data:image/png;base64,${raw.data}"`
  );
  await waitFor(
    async () => (await stage.evaluate('document.getElementById("popup").complete')) === true,
    15000,
    "stage image"
  );
  await sleep(300);
  return { popup: await capture(stage.sessionId, "05-popup.png"), popupResult };
}

/* ---------------------------------------------------------------- *
 * Run
 * ---------------------------------------------------------------- */

const report = {};

try {
  report.chrome = (await send("Browser.getVersion")).product;
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: EXT });
  report.extensionId = extensionId;

  await waitFor(async () => {
    const { targetInfos } = await send("Target.getTargets");
    return targetInfos.some(
      (info) => info.type === "service_worker" && info.url.includes(extensionId)
    );
  }, 20000, "extension service worker");
  await sleep(1200);
  note(`extension ${extensionId}, engine ${ENGINE}`);

  const bridge = await openTab(`chrome-extension://${extensionId}/src/welcome.html`);
  // `auto` is avoided on purpose: the model download would sit inside a frame's
  // own wait. The engine is chosen here, and on-device is warmed up below.
  report.engine = await bridge.evaluate(
    `(async () => { const mod = await import("./lib/settings.js"); const s = await mod.saveSettings({ engine: ${JSON.stringify(ENGINE)}, targetLanguage: "tr" }); return s.engine + ":" + s.targetLanguage; })()`
  );

  // The first on-device call downloads the language pack; doing it here keeps
  // that download out of a frame's wait and fails fast when the engine cannot run.
  if (ENGINE !== "mymemory") {
    // A fresh profile can refuse the first on-device call; the second usually
    // works, so the warm-up gets three tries.
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (attempt > 1) {
        note(`warm-up retry ${attempt}`);
        await sleep(5000);
      }
      report.warmup = await bridge.evaluate(
        `(async () => {
          const started = Date.now();
          const response = await chrome.runtime.sendMessage({
            type: "verba:translate",
            payload: { text: "Hello world", source: "auto", target: "tr", engine: ${JSON.stringify(ENGINE)} },
          });
          return {
            ms: Date.now() - started,
            ok: response?.ok === true,
            text: response?.result?.text ?? "",
            error: response?.error?.message ?? "",
          };
        })()`,
        300000
      );
      if (report.warmup.ok) break;
    }
    if (!report.warmup.ok) throw new Error(`engine warm-up failed: ${report.warmup.error}`);
    note(`warm-up ${report.warmup.ms} ms: ${report.warmup.text}`);
  }

  if (WANTED.has("card") || WANTED.has("hover")) {
    note("opening article");
    const article = await openArticle();
    if (WANTED.has("card")) {
      note("card frame");
      Object.assign(report, await frameCard(bridge, article));
      note("card written");
    }
    if (WANTED.has("hover")) {
      await clearOverlays(article);
      Object.assign(report, await frameHover(article));
    }
    await clearOverlays(article);
  }

  if (WANTED.has("page")) {
    note("page frame");
    Object.assign(report, await framePage(bridge));
    note("page written");
  }
  if (WANTED.has("document")) {
    note("document frame");
    Object.assign(report, await frameDocument(extensionId));
    note("document written");
  }
  if (WANTED.has("pdf")) {
    note("pdf frame");
    Object.assign(report, await framePdf(extensionId));
    note("pdf written");
  }
  if (WANTED.has("popup")) Object.assign(report, await framePopup(extensionId));
} catch (error) {
  report.error = error.message;
  report.stderrTail = stderr.slice(-2000);
  process.exitCode = 1;
} finally {
  try {
    await send("Browser.close");
  } catch {
    child.kill();
  }
  // Chrome can still hold the profile for a moment after the close reply.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    /* a leftover temp profile is harmless */
  }
}

console.log(JSON.stringify(report, null, 2));
