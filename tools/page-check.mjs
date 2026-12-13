#!/usr/bin/env node
/**
 * Browser regression check for whole-page translation.
 *
 * Two failures shipped once and must not come back: a paragraph that starts
 * with a link turned into one long link, and Restore had to return the exact
 * original markup. The offline suite has no DOM, so this needs a browser.
 *
 * Run: node tools/page-check.mjs
 *      node tools/page-check.mjs --engine mymemory   (no model download)
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const EXT = join(root, "extension");
const ENGINE = process.argv.includes("--engine")
  ? process.argv[process.argv.indexOf("--engine") + 1]
  : "ondevice";
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>River notes</title></head>
<body><main>
<p id="lead"><a href="/mekong">Mekong</a> is one of the great rivers of Asia. Its delta feeds more than twenty million people.</p>
<p id="plain">At dawn the water is quiet and the bridges cast long shadows on the stone.</p>
</main></body></html>`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const server = createServer((request, response) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(PAGE);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), "verba-page-check-"));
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
    "--window-size=1280,900",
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
const contexts = new Map();

function send(method, params = {}, sessionId, timeoutMs = 120000) {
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

async function openPage(url) {
  const { targetId } = await send("Target.createTarget", { url });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  contexts.set(sessionId, []);
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false },
    sessionId
  );

  const evaluate = async (expression, timeoutMs = 120000) => {
    const result = await send(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
      timeoutMs
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result?.value;
  };

  /** Runs in the isolated world, where the content script lives. */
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
        // A context can go away between the listing and the call.
      }
    }
    return undefined;
  };

  const click = async () => {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", { type, x: 40, y: 40, button: "left", clickCount: 1 }, sessionId);
    }
  };

  return { sessionId, evaluate, evaluateContent, click };
}

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await fn();
    if (value) return value;
    await sleep(500);
  }
  throw new Error(`gave up waiting for ${label}`);
}

const problems = [];
const check = (ok, message) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  if (!ok) problems.push(message);
};

const SNAPSHOT = `(() => {
  const element = document.getElementById("lead");
  return {
    html: element.innerHTML,
    text: element.textContent.replace(/\s+/g, " ").trim(),
    linkText: element.querySelector("a")?.textContent.trim() ?? "",
  };
})()`;

try {
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: EXT });
  console.log(`extension ${extensionId}, engine ${ENGINE}`);

  const bridge = await openPage(`chrome-extension://${extensionId}/src/welcome.html`);
  await bridge.click();
  await sleep(400);
  await bridge.evaluate(
    `(async () => {
      const mod = await import("./lib/settings.js");
      await mod.saveSettings({ engine: ${JSON.stringify(ENGINE)}, targetLanguage: "tr", pageMode: "replace" });
      return true;
    })()`
  );

  if (ENGINE !== "mymemory") {
    // A fresh profile downloads the language pack on the first call, and that
    // call can refuse once. Three tries, as the screenshot tool does.
    let warm = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      warm = await bridge.evaluate(`(async () => {
        const response = await chrome.runtime.sendMessage({
          type: "verba:translate",
          payload: { text: "Hello world, this is a warm up sentence.", source: "auto", target: "tr", engine: ${JSON.stringify(ENGINE)} },
        });
        return { ok: response?.ok === true, error: response?.error?.message ?? "" };
      })()`);
      if (warm.ok) break;
      await sleep(5000);
    }
    if (!warm?.ok) throw new Error(`on-device warm-up failed: ${warm?.error ?? "unknown"}`);
  }

  const tab = await openPage(origin);
  await sleep(2500);
  const before = await tab.evaluate(SNAPSHOT);
  check(Boolean(before.text), "the test page rendered");

  await bridge.evaluate(`(async () => {
    const tabs = await chrome.tabs.query({});
    const target = tabs.find((item) => (item.url || "").includes(${JSON.stringify(origin)}));
    if (!target) throw new Error("the test tab is not in the tab list");
    await chrome.tabs.sendMessage(target.id, { type: "verba:translate-page" });
    return true;
  })()`);

  const mode = await waitFor(
    () =>
      tab.evaluateContent(`(() => {
        const bar = globalThis.Verba?.state?.shadow?.querySelector(".verba-page");
        if (!bar || bar.hidden) return "";
        const state = bar.dataset.mode;
        return state === "done" || state === "paused" || state === "error" ? state : "";
      })()`),
    120000,
    "page translation"
  );
  check(mode !== "error", `the page translation finished (${mode})`);

  const after = await tab.evaluate(SNAPSHOT);
  check(after.text !== before.text, "the paragraph is translated");
  check(
    after.linkText.length < after.text.length / 2,
    `the link did not swallow the paragraph (link "${after.linkText}", text ${after.text.length} characters)`
  );

  await tab.evaluateContent(
    `(() => { globalThis.Verba.state.shadow.querySelector('[data-action="page-restore"]').click(); return true; })()`
  );
  await sleep(800);
  const restored = await tab.evaluate(SNAPSHOT);
  check(restored.html === before.html, "Restore brought the exact original HTML back");
  check(restored.text === before.text, "Restore brought the exact original text back");
} catch (error) {
  problems.push(error.message);
  console.log(`FAIL ${error.message}`);
} finally {
  child.kill();
  server.close();
}

if (problems.length) {
  console.log(`\n${problems.length} check(s) failed`);
  process.exit(1);
}
console.log("\npage check passed");
