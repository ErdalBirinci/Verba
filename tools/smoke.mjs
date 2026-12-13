#!/usr/bin/env node
/**
 * Offline smoke test for the pieces that do not need a browser:
 * settings persistence, engine fallbacks, AI batch parsing, the stream
 * client, and the files the manifest points at.
 *
 * Run: node tools/smoke.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { zipFiles as zip } from "./zip.mjs";

const extensionDir = new URL("../extension/", import.meta.url);
const src = (name) => new URL(`../extension/src/${name}`, import.meta.url);

/* ------------------------------------------------------------------ */
/* chrome.storage stub                                                 */
/* ------------------------------------------------------------------ */

const store = { local: {}, sync: {} };

function area(name) {
  return {
    async get(key) {
      if (key == null) return { ...store[name] };
      if (typeof key === "string") return { [key]: store[name][key] };
      const out = {};
      for (const item of key) out[item] = store[name][item];
      return out;
    },
    async set(values) {
      Object.assign(store[name], values);
    },
    async remove(key) {
      delete store[name][key];
    },
  };
}

const localesDir = new URL("../extension/_locales/", import.meta.url);
const readMessages = (locale) =>
  JSON.parse(readFileSync(new URL(`${locale}/messages.json`, localesDir), "utf8"));
const englishMessages = readMessages("en");

/** Same contract as chrome.i18n.getMessage, so module-level labels resolve. */
function translateMessage(key, substitutions) {
  const entry = englishMessages[key];
  if (!entry) return "";
  const values = Array.isArray(substitutions) ? substitutions : substitutions == null ? [] : [substitutions];
  return entry.message.replace(/\$([A-Z_]+)\$/g, (match, name) => {
    const index = Object.keys(entry.placeholders ?? {}).indexOf(name);
    return index === -1 ? match : String(values[index] ?? "");
  });
}

globalThis.chrome = {
  storage: { local: area("local"), sync: area("sync") },
  runtime: { connect: () => null, getManifest: () => ({ version: "smoke" }) },
  i18n: { getMessage: translateMessage, getUILanguage: () => "en" },
};

/* ------------------------------------------------------------------ */
/* tiny test runner                                                    */
/* ------------------------------------------------------------------ */

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

/* ------------------------------------------------------------------ */
/* settings                                                            */
/* ------------------------------------------------------------------ */

const settingsModule = await import(src("lib/settings.js"));
const { DEFAULT_SETTINGS, MAX_GLOSSARY, loadSettings, sanitizeGlossary, saveSettings } = settingsModule;

test("defaults are complete and key-free", async () => {
  const settings = await loadSettings();
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    assert.ok(key in settings, `missing default ${key}`);
  }
  assert.deepEqual(settings.apiKeys, {});
});

test("scalar patches keep API keys", async () => {
  await saveSettings({ apiKeys: { groq: "g-key" } });
  await saveSettings({ targetLanguage: "de" });
  const settings = await loadSettings();
  assert.equal(settings.targetLanguage, "de");
  assert.equal(settings.apiKeys.groq, "g-key");
});

test("an explicit empty key map clears keys (reset)", async () => {
  await saveSettings({ apiKeys: {} });
  const settings = await loadSettings();
  assert.deepEqual(settings.apiKeys, {});
});

test("one provider edit keeps every other provider key and model", async () => {
  await saveSettings({
    apiKeys: { groq: "groq-key", gemini: "gemini-key" },
    aiModels: { groq: "groq-model" },
  });

  // Same shape options.js sends for a keystroke: the whole map, one entry changed.
  let current = await loadSettings();
  current = await saveSettings({ apiKeys: { ...current.apiKeys, openrouter: "openrouter-key" } });
  current = await saveSettings({ aiModels: { ...current.aiModels, gemini: "gemini-model" } });

  const stored = await loadSettings();
  assert.deepEqual(stored.apiKeys, {
    groq: "groq-key",
    gemini: "gemini-key",
    openrouter: "openrouter-key",
  });
  assert.deepEqual(stored.aiModels, { groq: "groq-model", gemini: "gemini-model" });
});

test("site rules are normalised and deduplicated", async () => {
  const rules = settingsModule.sanitizeSiteRules({
    always: ["https://www.News.Example.com/path", "news.example.com", "", "example.org"],
    never: ["bank.example.com", "BANK.example.com"],
  });
  assert.deepEqual(rules.always, ["news.example.com", "example.org"]);
  assert.deepEqual(rules.never, ["bank.example.com"]);
});

test("page mode is validated on save", async () => {
  let settings = await saveSettings({ pageMode: "bilingual" });
  assert.equal(settings.pageMode, "bilingual");
  assert.equal(settings.schemaVersion, 2);

  settings = await saveSettings({ pageMode: "nonsense" });
  assert.equal(settings.pageMode, "replace");
});

test("legacy settings without a schema version still load", async () => {
  await chrome.storage.local.set({ settings: { targetLanguage: "de" } });
  await chrome.storage.sync.set({ preferences: { targetLanguage: "de", engine: "mymemory" } });

  const settings = await loadSettings();
  assert.equal(settings.schemaVersion, 2);
  assert.equal(settings.engine, "mymemory");
  assert.deepEqual(settings.siteRules, { always: [], never: [] });
});

test("glossary is deduped and capped", async () => {
  const list = Array.from({ length: MAX_GLOSSARY + 5 }, (_, index) => ({ from: `w${index}`, to: `x${index}` }));
  list.push({ from: "W0", to: "dup" }, { from: "", to: "skip" });
  const cleaned = sanitizeGlossary(list);
  assert.equal(cleaned.length, MAX_GLOSSARY);
  assert.equal(cleaned[0].to, "x0");
});

/* ------------------------------------------------------------------ */
/* history                                                             */
/* ------------------------------------------------------------------ */

const historyModule = await import(src("lib/history.js"));

test("history keeps the newest entries and skips immediate repeats", async () => {
  await historyModule.clearHistory();
  await historyModule.addHistory({ source: "one", text: "bir", target: "tr" });
  await historyModule.addHistory({ source: "one", text: "bir", target: "tr" });
  await historyModule.addHistory({ source: "two", text: "iki", target: "tr" });

  const items = await historyModule.loadHistory();
  assert.equal(items.length, 2);
  assert.equal(items[0].source, "two");

  await historyModule.clearHistory();
  assert.deepEqual(await historyModule.loadHistory(), []);
});

/* ------------------------------------------------------------------ */
/* engines                                                             */
/* ------------------------------------------------------------------ */

const engines = await import(src("lib/engines.js"));

test("MyMemory translation is parsed", async () => {
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes("mymemory.translated.net"), "unexpected endpoint");
    assert.ok(String(url).includes("langpair=Autodetect%7Ctr"), "target language missing");
    return new Response(
      JSON.stringify({ responseData: { translatedText: "merhaba", detectedLanguage: "en" }, responseStatus: 200 }),
      { status: 200 }
    );
  };
  const result = await engines.translate(
    { text: "hello smoke one" },
    { ...DEFAULT_SETTINGS, engine: "mymemory" }
  );
  assert.equal(result.text, "merhaba");
  assert.equal(result.engine, "mymemory");
});

test("MyMemory keeps text that already is in the target language", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        responseData: { translatedText: "PLEASE SELECT TWO DISTINCT LANGUAGES" },
        responseDetails: "PLEASE SELECT TWO DISTINCT LANGUAGES",
        responseStatus: "403",
      }),
      { status: 200 }
    );
  const result = await engines.translate(
    { text: "zaten türkçe olan bir cümle", target: "tr" },
    { ...DEFAULT_SETTINGS, engine: "mymemory" }
  );
  assert.equal(result.text, "zaten türkçe olan bir cümle");
  assert.equal(result.detected, "tr");
});

test("MyMemory turns a daily-limit body into a quota error", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY." },
        responseStatus: 200,
        quotaFinished: true,
      }),
      { status: 200 }
    );
  await assert.rejects(
    () => engines.translate({ text: "kota testi cümlesi", target: "tr" }, { ...DEFAULT_SETTINGS, engine: "mymemory" }),
    (error) => error.code === "quota"
  );
});

test("MyMemory turns the HTTP 429 daily-limit answer into a quota error", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        responseData: {
          translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.",
        },
        responseDetails:
          "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY. NEXT AVAILABLE IN 24 HOURS.",
        responseStatus: 429,
      }),
      { status: 429 }
    );
  await assert.rejects(
    () =>
      engines.translate({ text: "kota testi cümlesi, 429", target: "tr" }, { ...DEFAULT_SETTINGS, engine: "mymemory" }),
    (error) => error.code === "quota"
  );
});

test("MyMemory reports a bare HTTP 429 as a rate limit", async () => {
  globalThis.fetch = async () => new Response("slow down", { status: 429 });
  await assert.rejects(
    () =>
      engines.translate({ text: "hız sınırı testi cümlesi", target: "tr" }, { ...DEFAULT_SETTINGS, engine: "mymemory" }),
    (error) => error.code === "rate-limit"
  );
});

test("MyMemory skips the request when source and target match", async () => {
  globalThis.fetch = async () => {
    throw new Error("the free API should not be called");
  };
  const result = await engines.translateWithMyMemory({ text: "aynı dildeki metin", source: "tr", target: "tr" });
  assert.equal(result.text, "aynı dildeki metin");
  assert.equal(result.detected, "tr");
});

test("on-device reports download progress", async () => {
  const events = [];
  globalThis.Translator = {
    availability: async () => "downloadable",
    create: async ({ monitor }) => {
      monitor?.({ addEventListener: (_type, handler) => handler({ loaded: 0.42 }) });
      return { translate: async () => "merhaba" };
    },
  };
  const result = await engines.translateOnDevice({
    text: "hello",
    source: "en",
    target: "tr",
    onStatus: (status) => events.push(status),
  });
  assert.equal(result.text, "merhaba");
  assert.ok(events.some((event) => event.stage === "downloadable"));
  assert.ok(events.some((event) => event.stage === "downloading" && event.progress === 0.42));
  delete globalThis.Translator;
});

test("on-device recovers when a short label is detected as another language", async () => {
  const asked = [];
  globalThis.LanguageDetector = {
    create: async () => ({
      detect: async () => [{ detectedLanguage: "ms", confidence: 0.31 }],
      destroy() {},
    }),
  };
  globalThis.Translator = {
    availability: async ({ sourceLanguage, targetLanguage }) => {
      asked.push(`${sourceLanguage}>${targetLanguage}`);
      return sourceLanguage === "en" && targetLanguage === "de" ? "available" : "unavailable";
    },
    create: async ({ sourceLanguage }) => ({
      translate: async () => (sourceLanguage === "en" ? "Mekong" : "salah"),
      destroy() {},
    }),
  };

  // "Mekong" comes back as Malay inside an English article. Malay is not a pair
  // the model can do, and that used to end a whole page run.
  // A target of its own keeps this test off the translator cache.
  const result = await engines.translateOnDevice({ text: "Mekong", source: "auto", target: "de" });
  assert.equal(result.text, "Mekong");
  assert.equal(asked[0], "ms>de", "the detected language is tried first");
  assert.ok(asked.includes("en>de"), "then the language of the text around it");

  delete globalThis.Translator;
  delete globalThis.LanguageDetector;
});

test("a short label is not handed back as the target language", async () => {
  engines.resetOnDeviceCache();
  globalThis.LanguageDetector = {
    create: async () => ({
      detect: async (value) => [{ detectedLanguage: value.length > 24 ? "en" : "tr" }],
      destroy() {},
    }),
  };
  globalThis.Translator = {
    availability: async () => "available",
    create: async () => ({
      translate: async () => "book",
      destroy() {},
    }),
  };

  // An English run first, so the remembered source language is the target of
  // the next call. The Turkish word must still be detected and translated.
  const first = await engines.translateOnDevice({
    text: "This English sentence is long enough to be detected on its own.",
    source: "auto",
    target: "tr",
  });
  assert.equal(first.text, "book");

  const second = await engines.translateOnDevice({ text: "kitap", source: "auto", target: "en" });
  assert.equal(second.text, "book", "a short label must not be passed through unchanged");
  assert.equal(second.detected, "tr");

  engines.resetOnDeviceCache();
  delete globalThis.Translator;
  delete globalThis.LanguageDetector;
});

test("the free API chunks never cut a word in half", () => {
  const words = Array.from({ length: 220 }, (_, index) => `kelime${index}`).join(" ");
  const chunks = engines.splitChunks(words, 450);
  assert.ok(chunks.length > 1, "the sample is long enough to need more than one chunk");
  for (const chunk of chunks) {
    assert.ok(/^kelime\d+(\s|$)/.test(chunk), `chunk starts mid-word: ${chunk.slice(0, 24)}`);
  }
  assert.equal(chunks.join(" ").replace(/\s+/g, " ").trim(), words);
});

test("on-device still reports a pair it cannot do at all", async () => {
  globalThis.LanguageDetector = {
    create: async () => ({ detect: async () => [{ detectedLanguage: "ms" }], destroy() {} }),
  };
  globalThis.Translator = {
    availability: async () => "unavailable",
    create: async () => ({ translate: async () => "x", destroy() {} }),
  };
  await assert.rejects(
    () => engines.translateOnDevice({ text: "Mekong", source: "auto", target: "de" }),
    (error) => error.code === "ondevice-unsupported"
  );
  delete globalThis.Translator;
  delete globalThis.LanguageDetector;
});

test("page mode does not stop on one block the model cannot do", () => {
  const source = readFileSync(src("content/page.js"), "utf8");
  const block = source.match(/const PAGE_FATAL_CODES = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? "";
  assert.ok(block, "PAGE_FATAL_CODES is where a run decides to stop");
  assert.ok(
    !block.includes('"ondevice-unsupported"'),
    "one unsupported block must skip itself, not end the page"
  );
});

test("AI batch parses numbered blocks", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: "@@1@@\nBir\n@@2@@\nİki" } }] }),
      { status: 200 }
    );
  const result = await engines.translateBatch(
    { items: ["one smoke", "two smoke"], target: "tr" },
    { ...DEFAULT_SETTINGS, engine: "ai", apiKeys: { groq: "g-key" } }
  );
  assert.deepEqual(result.items.map((item) => item.text), ["Bir", "İki"]);
});

test("AI batch drift fails with batch-parse", async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: "Bir" } }] }), { status: 200 });
  await assert.rejects(
    () =>
      engines.translateBatch(
        { items: ["one", "two"], target: "tr" },
        { ...DEFAULT_SETTINGS, engine: "ai", apiKeys: { groq: "g-key" } }
      ),
    (error) => error.code === "batch-parse"
  );
});

test("missing AI key is reported before any request", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("{}", { status: 200 });
  };
  await assert.rejects(
    () => engines.translateBatch({ items: ["one"], target: "tr" }, { ...DEFAULT_SETTINGS, engine: "ai", apiKeys: {} }),
    (error) => error.code === "missing-key"
  );
  assert.equal(calls, 0);
});

/* ------------------------------------------------------------------ */
/* stream client                                                       */
/* ------------------------------------------------------------------ */

await import(src("lib/stream.js"));

function fakePort(script) {
  const messages = [];
  const disconnects = [];
  return {
    _messages: messages,
    _disconnects: disconnects,
    onMessage: { addListener: (fn) => messages.push(fn) },
    onDisconnect: { addListener: (fn) => disconnects.push(fn) },
    postMessage() {
      for (const step of script) setTimeout(() => messages.forEach((fn) => fn(step)), 0);
    },
    disconnect() {},
  };
}

test("stream forwards status, deltas and the result", async () => {
  const deltas = [];
  const statuses = [];
  chrome.runtime.connect = () =>
    fakePort([
      { type: "status", stage: "downloading", progress: 0.5 },
      { type: "delta", text: "mer" },
      { type: "delta", text: "haba" },
      { type: "done", result: { text: "merhaba" } },
    ]);

  const result = await globalThis.VerbaStream.requestTranslateStream(
    { text: "hello" },
    (delta) => deltas.push(delta),
    (status) => statuses.push(status)
  );

  assert.equal(result.text, "merhaba");
  assert.deepEqual(deltas, ["mer", "haba"]);
  assert.equal(statuses[0].progress, 0.5);
});

test("a dropped port rejects with code port", async () => {
  const port = fakePort([]);
  chrome.runtime.connect = () => port;
  const promise = globalThis.VerbaStream.requestTranslateStream({ text: "x" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const fn of port._disconnects) fn();
  await assert.rejects(promise, (error) => error.code === "port");
});

/* ------------------------------------------------------------------ */
/* PDF URLs                                                            */
/* ------------------------------------------------------------------ */

const { isPdfUrl, viewerUrl } = await import(src("lib/pdf.js"));

test("PDF navigations are recognised", async () => {
  assert.equal(isPdfUrl("https://example.com/paper.pdf"), true);
  assert.equal(isPdfUrl("https://example.com/paper.PDF?token=1#page=4"), true);
  assert.equal(isPdfUrl("https://example.com/paper.pdf?verba=original"), false);
  assert.equal(isPdfUrl("https://example.com/paper.pdf/preview"), false);
  assert.equal(isPdfUrl("https://example.com/report"), false);
  assert.equal(isPdfUrl("chrome-extension://abc/src/viewer.html?file=x.pdf"), false);
  assert.equal(isPdfUrl("not a url"), false);
});

test("the viewer address carries the file and the translate flag", async () => {
  const plain = new URL(viewerUrl("chrome-extension://abc/src/viewer.html", "https://example.com/a.pdf?x=1", false));
  assert.equal(plain.pathname, "/src/viewer.html");
  assert.equal(plain.searchParams.get("file"), "https://example.com/a.pdf?x=1");
  assert.equal(plain.searchParams.has("translate"), false);

  const translating = new URL(viewerUrl("chrome-extension://abc/src/viewer.html", "https://example.com/a.pdf", true));
  assert.equal(translating.searchParams.get("translate"), "1");
});

/* ------------------------------------------------------------------ */
/* document readers                                                    */
/* ------------------------------------------------------------------ */

const { unzip } = await import(src("lib/unzip.js"));
const { readDocx } = await import(src("lib/docx.js"));
const { readXlsx } = await import(src("lib/xlsx.js"));
const { documentKind } = await import(src("lib/document.js"));

const DOCX_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Report title</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">First </w:t></w:r><w:r><w:t>paragraph &amp; more</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Third line</w:t></w:r><w:br/><w:r><w:t>after a break</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>Term</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Value</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>Score</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr>
    </w:tbl>
    <w:p/>
  </w:body>
</w:document>`;

test("the ZIP reader returns stored and deflated parts", async () => {
  for (const deflate of [false, true]) {
    const entries = await unzip(zip({ "word/document.xml": "<a>ok</a>", "dir/skip/": "" }, { deflate }));
    assert.equal(new TextDecoder().decode(entries.get("word/document.xml")), "<a>ok</a>");
  }

  // Only the named parts are unpacked, so images and fonts stay untouched.
  const xmlOnly = await unzip(
    zip({ "word/document.xml": "<a/>", "word/media/image1.png": "large" }, { deflate: true }),
    (name) => name.endsWith(".xml")
  );
  assert.deepEqual([...xmlOnly.keys()], ["word/document.xml"]);

  await assert.rejects(() => unzip(new Uint8Array([1, 2, 3])), (error) => error.code === "not-zip");
});

test("the Word reader keeps headings, paragraphs and tables", async () => {
  const result = await readDocx(zip({ "word/document.xml": DOCX_XML }, { deflate: true }));
  const blocks = result.pages[0].blocks;

  assert.equal(blocks[0].text, "Report title");
  assert.equal(blocks[0].heading, 1);
  assert.equal(blocks[1].text, "First paragraph & more");
  assert.equal(blocks[2].text, "Third line\nafter a break");

  const table = blocks.filter((block) => block.table);
  assert.deepEqual(
    table.map((block) => [block.row, block.column, block.text, block.header]),
    [
      [0, 0, "Term", true],
      [0, 1, "Value", true],
      [1, 0, "Score", false],
      [1, 1, "", false],
    ]
  );

  await assert.rejects(() => readDocx(zip({ "word/other.xml": "<x/>" })), (error) => error.code === "not-word");
});

const XLSX_FILES = {
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="worksheet"/></Relationships>`,
  "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Item</t></si><si><r><t>Ap</t></r><r><t>ple</t></r></si></sst>`,
  "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Banana</t></is></c><c r="B2"><v>12</v></c></row></sheetData></worksheet>`,
};

test("the Excel reader resolves shared strings, cells and sheets", async () => {
  const result = await readXlsx(zip(XLSX_FILES, { deflate: true }));
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].name, "Prices");
  assert.equal(result.pages[0].sheet, true);

  const cells = result.pages[0].blocks.map((block) => [block.text, block.row, block.column, block.skip]);
  assert.deepEqual(cells, [
    ["Item", 1, 0, false],
    ["Apple", 1, 1, false],
    ["Banana", 2, 0, false],
    ["12", 2, 1, true],
  ]);

  await assert.rejects(() => readXlsx(zip({ "xl/other.xml": "<x/>" })), (error) => error.code === "not-excel");
});

test("a file name or URL maps to one reader", async () => {
  assert.equal(documentKind("https://example.com/a.pdf"), "pdf");
  assert.equal(documentKind("https://example.com/a.DOCX?token=1"), "docx");
  assert.equal(documentKind("https://example.com/rapor%20x.xlsx#sheet2"), "xlsx");
  assert.equal(documentKind("report.docx"), "docx");
  assert.equal(documentKind("notes.txt"), null);
  assert.equal(documentKind("report.doc"), "legacy");
  assert.equal(documentKind("report.xls"), "legacy");
  assert.equal(documentKind("chrome-extension://abc/src/viewer.html?file=x.pdf"), null);
});

/* ------------------------------------------------------------------ */
/* packaged files                                                      */
/* ------------------------------------------------------------------ */

test("every manifest path exists", async () => {
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", extensionDir), "utf8"));
  const paths = new Set();
  const add = (value) => value && paths.add(value);

  add(manifest.background?.service_worker);
  add(manifest.action?.default_popup);
  add(manifest.options_ui?.page);
  add(manifest.options_page);
  add(manifest.side_panel?.default_path);
  for (const entry of manifest.content_scripts ?? []) {
    for (const file of [...(entry.js ?? []), ...(entry.css ?? [])]) add(file);
  }
  for (const icon of Object.values(manifest.icons ?? {})) add(icon);
  for (const entry of manifest.web_accessible_resources ?? []) {
    for (const file of entry.resources ?? []) if (!file.includes("*")) add(file);
  }

  for (const path of paths) {
    assert.ok(existsSync(new URL(path, extensionDir)), `manifest references a missing file: ${path}`);
  }

  // The welcome page is opened by URL, so its own assets are checked here.
  const welcome = readFileSync(new URL("src/welcome.html", extensionDir), "utf8");
  for (const match of welcome.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
    assert.ok(existsSync(new URL(match[1], new URL("src/", extensionDir))), `welcome references ${match[1]}`);
  }
});

test("the viewer ships its page and pdf.js", async () => {
  for (const path of ["src/viewer.html", "vendor/pdf.min.js", "vendor/pdf.worker.min.js"]) {
    assert.ok(existsSync(new URL(path, extensionDir)), `missing ${path}`);
  }

  const html = readFileSync(new URL("src/viewer.html", extensionDir), "utf8");
  for (const match of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
    assert.ok(existsSync(new URL(match[1], new URL("src/", extensionDir))), `viewer references ${match[1]}`);
  }
});

test("injected files match the manifest order", async () => {
  // The manifest cannot import lib/content-files.js, so the two lists must agree.
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", extensionDir), "utf8"));
  const { CONTENT_FILES } = await import(src("lib/content-files.js"));
  assert.deepEqual(manifest.content_scripts[0].js, CONTENT_FILES);
});

/* ------------------------------------------------------------------ */
/* localisation                                                        */
/* ------------------------------------------------------------------ */

test("every manifest __MSG__ reference resolves", async () => {
  const manifest = readFileSync(new URL("manifest.json", extensionDir), "utf8");
  const keys = new Set();
  for (const match of manifest.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) keys.add(match[1]);
  assert.ok(keys.size > 0, "manifest carries no localised strings");
  for (const key of keys) assert.ok(englishMessages[key], `manifest uses an unknown key: ${key}`);
});

test("the i18n helper resolves a key", async () => {
  await import(src("lib/i18n.js"));
  assert.equal(globalThis.VerbaI18n.t("pillTranslate"), "Translate");
});

test("every locale carries the same messages", async () => {
  const english = readMessages("en");
  const turkish = readMessages("tr");
  assert.deepEqual(Object.keys(turkish).sort(), Object.keys(english).sort());
  for (const key of Object.keys(english)) {
    const expected = Object.keys(english[key].placeholders ?? {}).sort();
    assert.deepEqual(Object.keys(turkish[key].placeholders ?? {}).sort(), expected, key);
    for (const name of expected) {
      assert.ok(turkish[key].message.includes(`$${name}$`), `${key} lost $${name}$`);
    }
  }
});

test("every marked string has a message", async () => {
  for (const file of ["popup.html", "options.html", "sidepanel.html", "welcome.html", "viewer.html"]) {
    const html = readFileSync(new URL(`src/${file}`, extensionDir), "utf8");
    for (const match of html.matchAll(/data-i18n(?:-html|-title|-placeholder|-aria-label)?="([^"]+)"/g)) {
      assert.ok(englishMessages[match[1]], `${file} marks an unknown key: ${match[1]}`);
    }
  }

  const scripts = [
    "popup.js",
    "options.js",
    "sidepanel.js",
    "welcome.js",
    "viewer.js",
    "background.js",
    "content/base.js",
    "content/page.js",
    "content/hover.js",
    "content/card.js",
    "lib/engines.js",
    "lib/languages.js",
  ];
  for (const file of scripts) {
    const source = readFileSync(new URL(`src/${file}`, extensionDir), "utf8");
    for (const match of source.matchAll(/\bt\(\s*["']([A-Za-z0-9_]+)["']/g)) {
      assert.ok(englishMessages[match[1]], `${file} uses an unknown key: ${match[1]}`);
    }
  }
});

/* ------------------------------------------------------------------ */
/* document run                                                        */
/* ------------------------------------------------------------------ */

const { translateChunk } = await import(src("lib/docrun.js"));

/** A message helper that refuses the blocks listed in `bad`. */
function engineThatRefuses(bad, seen = []) {
  return async (message) => {
    seen.push(message.payload.text);
    if (bad.includes(message.payload.text)) {
      return { ok: false, error: { code: "ondevice-unsupported", message: "Translation failed. Try another engine." } };
    }
    return { ok: true, result: { text: `TR:${message.payload.text}` } };
  };
}

test("one refused block does not end a document run", async () => {
  const seen = [];
  const chunk = ["Hello world", "Septa", "Table 1", "The rest of the page"];
  const { texts, failed, error } = await translateChunk({
    chunk,
    target: "tr",
    engine: "ondevice",
    send: engineThatRefuses(["Septa"], seen),
  });

  assert.equal(error, null, "a refused block must not raise a fatal error");
  assert.deepEqual(failed, [1]);
  assert.equal(texts[0], "TR:Hello world");
  assert.equal(texts[1], null);
  assert.equal(texts[2], "TR:Table 1");
  assert.equal(texts[3], "TR:The rest of the page");
  assert.deepEqual(seen, chunk, "every block is still offered to the engine");
});

test("a stopped run keeps the blocks it already did", async () => {
  const controller = { aborted: false };
  const { texts, failed } = await translateChunk({
    chunk: ["One", "Two", "Three"],
    target: "tr",
    engine: "mymemory",
    send: async (message) => {
      if (message.payload.text === "Two") controller.aborted = true;
      return { ok: true, result: { text: `TR:${message.payload.text}` } };
    },
    isAborted: () => controller.aborted,
  });

  assert.deepEqual(failed, []);
  assert.deepEqual(texts, ["TR:One", "TR:Two", null]);
});

test("a failed AI batch stays fatal", async () => {
  const { error } = await translateChunk({
    chunk: ["One", "Two"],
    target: "tr",
    engine: "ai",
    send: async () => ({ ok: false, error: { code: "ai-key", message: "Add a key first." } }),
  });

  assert.equal(error?.code, "ai-key");
});

/* ------------------------------------------------------------------ */
/* run                                                                 */
/* ------------------------------------------------------------------ */

let failures = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}`);
    console.error(error);
  }
}

console.log(`\n${tests.length - failures}/${tests.length} passed`);
process.exit(failures ? 1 : 0);
