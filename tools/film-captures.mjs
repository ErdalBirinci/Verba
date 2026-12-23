/**
 * Extra real product frames for the launch film (tools/film/):
 *   07-original-article.png  the untranslated English article page, 1280×800
 *   08-xlsx-reader.png       an Excel workbook translated in Verba's reader
 *
 *   node tools/film-captures.mjs            both frames
 *   node tools/film-captures.mjs article    only 07
 *   node tools/film-captures.mjs xlsx       only 08
 *
 * The xlsx frame drives the real unpacked extension in Chrome through the
 * DevTools pipe, the same way tools/screenshots.mjs does, and uses MyMemory's
 * free API. If the quota is spent the xlsx frame fails and nothing is written.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { salesXlsx } from "./doc-fixtures.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const SHOTS = resolve(ROOT, "store", "screenshots");
const ARTICLE = "https://danluu.com/teach-debugging/";
const EXT = resolve(ROOT, "extension").replaceAll("\\", "/");
const WANT = new Set(process.argv.slice(2).filter((a) => !a.startsWith("-")));
const WANTED = (name) => (WANT.size ? WANT.has(name) : true);
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

mkdirSync(SHOTS, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "verba-film-cap-"));
const child = spawn(
  CHROME,
  [
    `--user-data-dir=${profile.replaceAll("\\", "/")}`,
    "--enable-unsafe-extension-debugging",
    "--remote-debugging-pipe",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-search-engine-choice-screen",
    "--headless=new",
    "--hide-scrollbars",
    "--window-size=1280,800",
    "--lang=en-US",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] }
);
let stderr = "";
child.stderr?.setEncoding("utf8");
child.stderr?.on("data", (chunk) => (stderr += chunk));

const toChrome = child.stdio[3];
const fromChrome = child.stdio[4];
let buffer = "";
let nextId = 1;
const pending = new Map();
const contexts = new Map();

function send(method, params = {}, sessionId, timeoutMs = 60000) {
  const id = nextId++;
  const message = { id, method, params };
  if (sessionId) message.sessionId = sessionId;
  return new Promise((res, rej) => {
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`timeout: ${method}`)); }, timeoutMs);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); res(value); },
      reject: (error) => { clearTimeout(timer); rej(error); },
    });
    toChrome.write(JSON.stringify(message) + "\u0000");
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
    try { message = JSON.parse(raw); } catch { continue; }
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
const note = (text) => process.stderr.write(`[film-cap] ${text}\n`);

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await fn();
    if (value) return value;
    await sleep(300);
  }
  throw new Error(`gave up waiting for ${label}`);
}

async function openTab(url, width = 1280, height = 800, deviceScaleFactor = 1) {
  const { targetId } = await send("Target.createTarget", { url });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  contexts.set(sessionId, []);
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false }, sessionId);
  const evaluate = async (expression, timeoutMs = 60000) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId, timeoutMs);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  };
  return { targetId, sessionId, evaluate };
}

async function capture(sessionId, file) {
  const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
  const png = Buffer.from(data, "base64");
  writeFileSync(join(SHOTS, file), png);
  return { file: `store/screenshots/${file}`, width: png.readUInt32BE(16), height: png.readUInt32BE(20), bytes: png.length };
}

async function shootArticle() {
  const tab = await openTab("about:blank");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, tab.sessionId);
  await send("Page.navigate", { url: ARTICLE }, tab.sessionId);
  await waitFor(async () => (await tab.evaluate("document.readyState")) === "complete", 45000, "article load");
  await sleep(1200);
  const title = await tab.evaluate("document.querySelector('h1')?.textContent?.trim() ?? ''");
  const shot = await capture(tab.sessionId, "07-original-article.png");
  note(`article: ${title}`);
  return shot;
}

async function shootXlsx(extensionId) {
  const dir = mkdtempSync(join(tmpdir(), "verba-xlsx-"));
  const file = join(dir, "regional-sales.xlsx").replaceAll("\\", "/");
  writeFileSync(file, salesXlsx());
  try {
    const viewer = await openTab(`chrome-extension://${extensionId}/src/viewer.html`);
    await waitFor(async () => await viewer.evaluate('!document.getElementById("start").hidden'), 20000, "reader");
    const { root } = await send("DOM.getDocument", {}, viewer.sessionId);
    const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#pick" }, viewer.sessionId);
    await send("DOM.setFileInputFiles", { files: [file], nodeId }, viewer.sessionId);
    await waitFor(
      async () => (await viewer.evaluate('document.querySelectorAll("#doc table tr").length')) > 0,
      25000,
      "excel grid"
    );
    await viewer.evaluate('document.getElementById("translate").click()');

    const deadline = Date.now() + 180000;
    let state = null;
    let tries = 0;
    while (!state) {
      if (Date.now() > deadline) throw new Error("gave up waiting for xlsx translation");
      const now = await viewer.evaluate(`({
        running: document.getElementById("translate").dataset.running,
        status: document.getElementById("status").textContent.trim(),
        error: document.getElementById("error").hidden ? "" : document.getElementById("error").textContent.trim(),
        translated: document.querySelectorAll("#doc .is-translated").length,
      })`);
      if (now.error) {
        tries += 1;
        if (tries > 3) throw new Error(`xlsx reader: ${now.error}`);
        note(`xlsx: ${now.error} — retry ${tries}`);
        await viewer.evaluate('document.getElementById("translate").click()');
        await sleep(2500);
        continue;
      }
      if (now.running === "false" && now.translated > 0 && now.status) state = now;
      else await sleep(400);
    }
    await sleep(500);
    note(`xlsx: ${state.status}, ${state.translated} cells`);
    return { ...(await capture(viewer.sessionId, "08-xlsx-reader.png")), status: state.status, translated: state.translated };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const report = {};
try {
  report.chrome = (await send("Browser.getVersion")).product;
  if (WANTED("article")) {
    note("article frame");
    report.article = await shootArticle();
  }
  if (WANTED("xlsx")) {
    const { id: extensionId } = await send("Extensions.loadUnpacked", { path: EXT });
    report.extensionId = extensionId;
    await waitFor(async () => {
      const { targetInfos } = await send("Target.getTargets");
      return targetInfos.some((info) => info.type === "service_worker" && info.url.includes(extensionId));
    }, 20000, "extension service worker");
    await sleep(1000);
    const bridge = await openTab(`chrome-extension://${extensionId}/src/welcome.html`);
    report.engine = await bridge.evaluate(
      `(async () => { const mod = await import("./lib/settings.js"); const s = await mod.saveSettings({ engine: "mymemory", targetLanguage: "tr" }); return s.engine + ":" + s.targetLanguage; })()`
    );
    note(`extension ${extensionId}, engine ${report.engine}`);
    note("xlsx frame");
    try {
      report.xlsx = await shootXlsx(extensionId);
    } catch (error) {
      report.xlsxError = error.message;
    }
  }
} catch (error) {
  report.error = error.message;
  report.stderrTail = stderr.slice(-1500);
  process.exitCode = 1;
} finally {
  try { await send("Browser.close"); } catch { child.kill(); }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}
console.log(JSON.stringify(report, null, 2));
if (report.xlsxError) process.exitCode = 1;
