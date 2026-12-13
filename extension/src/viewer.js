/**
 * Verba's document reader.
 *
 * Chrome's built-in PDF viewer is a browser-internal page, so no extension
 * script can run inside it. PDF links therefore open here: pdf.js draws each
 * page exactly as the file defines it, and the text layer it extracts is laid
 * out again in the text view.
 *
 * Word (.docx) and Excel (.xlsx) files have no viewer an extension can reach
 * either, so this page unpacks them itself: the parsers turn their XML parts
 * into paragraphs and tables, and the same translate loop fills them in place.
 * A file from the disk opens the same way through the file picker or a drop.
 *
 * Pages without a text layer (scans) render, but there is nothing to translate;
 * OCR is a separate step and not part of this page.
 */
import { loadSettings } from "./lib/settings.js";
import { DocumentError, documentKind } from "./lib/document.js";
import { readDocx } from "./lib/docx.js";
import { readXlsx } from "./lib/xlsx.js";
import { translateChunk } from "./lib/docrun.js";
import "./lib/i18n.js";

const t = globalThis.VerbaI18n.t;
const el = (id) => document.getElementById(id);

const nodes = {
  file: el("file-name"),
  status: el("status"),
  error: el("error"),
  empty: el("empty"),
  start: el("start"),
  doc: el("doc"),
  translate: el("translate"),
  restore: el("restore"),
  source: el("source"),
  views: el("views"),
  layout: el("view-layout"),
  text: el("view-text"),
  pick: el("pick"),
  openFile: el("open-file"),
};

const params = new URLSearchParams(location.search);
const FILE_URL = params.get("file") ?? "";
const AUTO_TRANSLATE = params.get("translate") === "1";

// A whole document can be long; the budget keeps one press from turning into
// thousands of requests. The status line always shows what was translated.
const MAX_UNITS = 600;
const UNITS_PER_BATCH = 8;
const MIN_UNIT_LENGTH = 4;

const state = {
  blocks: [],
  translated: 0,
  running: false,
  aborted: false,
};

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function send(message) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

function setStatus(text) {
  nodes.status.textContent = text;
}

function showError(message) {
  nodes.error.textContent = message;
  nodes.error.hidden = false;
}

function setView(view) {
  document.body.dataset.view = view;
  nodes.layout.setAttribute("aria-pressed", String(view === "layout"));
  nodes.text.setAttribute("aria-pressed", String(view === "text"));
}

/**
 * Only a PDF has two views. A Word or Excel file has one rendering, so the
 * switch is hidden and the text view stays on.
 */
function setDocumentMode(kind) {
  if (kind === "pdf") {
    nodes.views.hidden = false;
    setView("layout");
    return;
  }
  nodes.views.hidden = true;
  document.body.dataset.view = "text";
}

function fileName(url) {
  try {
    const path = new URL(url).pathname;
    return decodeURIComponent(path.split("/").filter(Boolean).pop() ?? url);
  } catch {
    return url;
  }
}

/** The original URL without the redirect, so Chrome's own viewer can open it. */
function originalUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("verba", "original");
    return parsed.toString();
  } catch {
    return url;
  }
}

/* ------------------------------------------------------------------ *
 * PDF layout
 * ------------------------------------------------------------------ */

/** One line of text, from the pdf.js text items that sit on the same row. */
function groupLines(items) {
  const lines = [];
  let line = null;
  const flush = () => {
    if (line?.text.trim()) lines.push(line);
    line = null;
  };

  for (const item of items) {
    if (typeof item?.str !== "string") continue;
    const transform = item.transform ?? [];
    const y = Number(transform[5]) || 0;
    const height = Math.abs(Number(transform[3])) || Number(item.height) || 10;

    if (!line) {
      line = { text: item.str, y, height, x: Number(transform[4]) || 0 };
    } else if (Math.abs(line.y - y) > height * 0.5) {
      flush();
      line = { text: item.str, y, height, x: Number(transform[4]) || 0 };
    } else {
      line.text += item.str;
    }

    if (item.hasEOL) flush();
  }

  flush();
  return lines;
}

function mergeLines(lines) {
  let text = "";
  for (const line of lines) {
    const part = line.text.replace(/\s+/g, " ").trim();
    if (!part) continue;
    if (!text) {
      text = part;
    } else if (/[-\u2010\u2011]$/.test(text) && /^[\p{Ll}]/u.test(part)) {
      // A soft hyphen at a line break belongs to the word, not to the text.
      text = text.slice(0, -1) + part;
    } else {
      text += ` ${part}`;
    }
  }
  return text;
}

/** The page's usual distance between two lines, so double spacing still joins. */
function typicalGap(lines) {
  const gaps = [];
  for (let index = 1; index < lines.length; index += 1) {
    const gap = lines[index - 1].y - lines[index].y;
    if (gap > 0.5) gaps.push(gap);
  }
  if (!gaps.length) return 0;
  gaps.sort((a, b) => a - b);
  // Lower median: with only two gaps the tighter one is the line spacing.
  return gaps[Math.floor((gaps.length - 1) / 2)];
}

/** Paragraphs: lines that follow each other closely belong together. */
function buildBlocks(lines) {
  const blocks = [];
  const usual = typicalGap(lines);
  let group = [];
  let previous = null;

  for (const line of lines) {
    if (previous) {
      const gap = previous.y - line.y;
      // A heading followed by body text has a different height, so the line's
      // own size is the floor and the page's spacing sets the usual limit.
      const limit = Math.max(previous.height * 1.2, usual * 1.6);
      if (gap > limit) {
        blocks.push(mergeLines(group));
        group = [];
      }
    }
    group.push(line);
    previous = line;
  }
  blocks.push(mergeLines(group));

  return blocks.map((text) => text.trim()).filter(Boolean);
}

function renderTextPage(number, texts) {
  const sheet = document.createElement("div");
  sheet.className = "page__text";

  const label = document.createElement("p");
  label.className = "page__label";
  label.textContent = t("viewerPage", [number]);
  sheet.append(label);

  for (const text of texts) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    paragraph.dir = "auto";
    sheet.append(paragraph);
    state.blocks.push({ node: paragraph, original: text });
  }

  return sheet;
}

async function renderPage(pdf, number, width) {
  const page = await pdf.getPage(number);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.max(0.2, Math.min(3, width / base.width));

  const article = document.createElement("article");
  article.className = "page";
  article.dataset.page = String(number);

  const canvasHost = document.createElement("div");
  canvasHost.className = "page__canvas";
  const canvas = document.createElement("canvas");
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  canvasHost.append(canvas);
  article.append(canvasHost);

  const textContent = await page.getTextContent();
  const texts = buildBlocks(groupLines(textContent.items));
  article.append(renderTextPage(number, texts));

  nodes.doc.append(article);

  await page.render({
    canvasContext: canvas.getContext("2d"),
    viewport,
    transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
  }).promise;
}

/* ------------------------------------------------------------------ *
 * Word and Excel layout
 * ------------------------------------------------------------------ */

function addParagraph(parent, block) {
  const node = document.createElement(block.heading ? `h${Math.min(3, block.heading)}` : "p");
  node.textContent = block.text;
  node.dir = "auto";
  parent.append(node);
  state.blocks.push({ node, original: block.text });
}

/** Draws the blocks of one page, grouping cells into tables as they come. */
function renderBlocks(parent, blocks) {
  let table = null;
  let tableId = null;
  let row = null;
  let rowId = null;

  const closeTable = () => {
    table = null;
    tableId = null;
    row = null;
    rowId = null;
  };

  for (const block of blocks) {
    if (block.table) {
      if (!table || tableId !== block.table) {
        table = document.createElement("table");
        table.className = "page__table";
        parent.append(table);
        tableId = block.table;
        row = null;
      }
      if (!row || rowId !== block.row) {
        row = document.createElement("tr");
        table.append(row);
        rowId = block.row;
      }

      const cell = document.createElement(block.header ? "th" : "td");
      cell.textContent = block.text;
      cell.dir = "auto";
      row.append(cell);
      // A number, a date or an empty cell stays untouched.
      if (!block.skip) state.blocks.push({ node: cell, original: block.text });
      continue;
    }

    closeTable();
    if (block.text) addParagraph(parent, block);
  }
}

function renderDocument(pages) {
  for (const page of pages) {
    const article = document.createElement("article");
    article.className = page.sheet ? "page page--sheet" : "page";

    const sheet = document.createElement("div");
    sheet.className = "page__text";

    if (page.name) {
      const label = document.createElement("p");
      label.className = "page__label";
      label.textContent = page.name;
      sheet.append(label);
    }

    renderBlocks(sheet, page.blocks);
    article.append(sheet);
    nodes.doc.append(article);
  }
}

/* ------------------------------------------------------------------ *
 * Loading
 * ------------------------------------------------------------------ */

async function fetchBytes(url) {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function finishLoad() {
  nodes.empty.hidden = state.blocks.length > 0;
  nodes.translate.disabled = state.blocks.length === 0;
  setStatus("");
  if (AUTO_TRANSLATE && state.blocks.length) translateDocument();
}

async function loadPdf(data) {
  const width = Math.max(320, Math.min(920, nodes.doc.clientWidth - 32 || 880));
  const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  for (let number = 1; number <= pdf.numPages; number += 1) {
    await renderPage(pdf, number, width);
  }
  finishLoad();
}

async function openKind(data, kind) {
  setDocumentMode(kind);
  if (kind === "pdf") {
    await loadPdf(data);
    return;
  }
  const result = kind === "docx" ? await readDocx(data) : await readXlsx(data);
  renderDocument(result.pages);
  finishLoad();
}

function resetDocument() {
  state.aborted = true;
  state.blocks = [];
  state.translated = 0;
  nodes.doc.replaceChildren();
  nodes.error.hidden = true;
  nodes.empty.hidden = true;
  nodes.restore.hidden = true;
  nodes.start.hidden = true;
  nodes.translate.disabled = true;
}

function showLoadError(error) {
  setStatus("");
  nodes.translate.disabled = true;

  const code = error?.code;
  const keys = {
    legacy: "viewerLegacyFile",
    unsupported: "viewerUnsupported",
    "not-word": "viewerUnsupported",
    "not-excel": "viewerUnsupported",
    "not-zip": "viewerUnsupported",
    zip64: "viewerUnsupported",
  };
  if (keys[code]) showError(t(keys[code]));
  else showError(`${t("viewerFailed")} (${error?.message ?? error})`);
}

/** The reader kind of an address or file name, or the error that stops it. */
function kindFor(value) {
  const kind = documentKind(value);
  if (!kind || kind === "legacy") throw new DocumentError(kind === "legacy" ? "legacy" : "unsupported");
  return kind;
}

async function openUrl(url) {
  // The kind comes first, so an unsupported address is never downloaded.
  const kind = kindFor(url);
  await openKind(await fetchBytes(url), kind);
}

async function openLocalFile(file) {
  resetDocument();
  nodes.file.textContent = file.name;
  nodes.file.title = file.name;
  nodes.source.hidden = true;
  setStatus(t("viewerLoading"));

  try {
    await openKind(new Uint8Array(await file.arrayBuffer()), kindFor(file.name));
  } catch (error) {
    showLoadError(error);
  }
}

/* ------------------------------------------------------------------ *
 * Translation
 * ------------------------------------------------------------------ */

function resetButton() {
  nodes.translate.textContent = t("viewerTranslate");
  nodes.translate.dataset.running = "false";
}

function restore() {
  for (const block of state.blocks) {
    block.node.textContent = block.original;
    block.node.classList.remove("is-translated");
    block.done = false;
  }
  state.translated = 0;
  nodes.restore.hidden = true;
  setStatus("");
}

/**
 * One chunk, through the runner in `lib/docrun.js`. A block the engine refuses
 * comes back as `failed`, not as an error, so the rest of the document still
 * translates.
 */
function runChunk(chunk, target, engine) {
  return translateChunk({
    chunk,
    target,
    engine,
    send,
    isAborted: () => state.aborted,
  });
}

async function translateDocument() {
  if (state.running) {
    state.aborted = true;
    return;
  }

  // A second press continues after the blocks the first one finished, so the
  // budget never leaves the rest of a long file out of reach.
  const units = state.blocks
    .filter((block) => block.original.length >= MIN_UNIT_LENGTH && !block.done)
    .slice(0, MAX_UNITS);
  if (!units.length) {
    // A finished file has no blocks left; it is not an empty one.
    if (!state.translated) nodes.empty.hidden = false;
    return;
  }

  const settings = await loadSettings();
  const target = settings.targetLanguage || "tr";
  const engine = settings.engine || "auto";
  const chunkSize = engine === "ai" ? UNITS_PER_BATCH : 1;

  state.running = true;
  state.aborted = false;
  setView("text");
  nodes.translate.textContent = t("pageStop");
  nodes.translate.dataset.running = "true";

  let done = 0;
  let fatal = null;
  let skipped = 0;

  while (done < units.length && !state.aborted) {
    const chunk = units.slice(done, done + chunkSize);
    const { texts, failed, error } = await runChunk(chunk, target, engine);
    if (error) {
      fatal = error;
      break;
    }
    if (state.aborted) break;

    chunk.forEach((block, index) => {
      const text = texts?.[index];
      if (!text) return;
      block.node.textContent = text;
      block.node.dir = "auto";
      block.node.classList.add("is-translated");
      block.done = true;
      state.translated += 1;
    });
    skipped += failed.length;

    done += chunk.length;
    setStatus(t("viewerTranslating", [done, units.length]));
    if (chunkSize === 1) await new Promise((resolve) => setTimeout(resolve, 60));
  }

  state.running = false;
  resetButton();
  nodes.restore.hidden = state.translated === 0;

  if (fatal) {
    setStatus("");
    showError(fatal.message ?? t("errorGeneric"));
    return;
  }

  // Nothing came back at all: that is an engine problem, not one bad block, so
  // the error still shows instead of a finished label over an untouched file.
  if (state.translated === 0 && skipped > 0) {
    setStatus("");
    showError(t("errorGeneric"));
    return;
  }

  // Blocks this press did not reach: say so rather than claim the whole file.
  const remaining = state.blocks.some(
    (block) => block.original.length >= MIN_UNIT_LENGTH && !block.done
  );

  setStatus(
    state.aborted
      ? t("viewerStopped")
      : remaining
        ? t("viewerMoreBlocks", [String(state.translated)])
        : skipped > 0
          ? t("viewerDoneSkipped", [String(skipped)])
          : t("viewerDone")
  );
}

/* ------------------------------------------------------------------ *
 * Wiring
 * ------------------------------------------------------------------ */

function boot() {
  document.documentElement.lang = globalThis.VerbaI18n.lang();
  globalThis.VerbaI18n.apply();

  nodes.translate.addEventListener("click", translateDocument);
  nodes.restore.addEventListener("click", restore);
  nodes.layout.addEventListener("click", () => setView("layout"));
  nodes.text.addEventListener("click", () => setView("text"));
  // A real button, so Tab reaches it; the hidden input cannot take focus.
  nodes.openFile.addEventListener("click", () => nodes.pick.click());
  nodes.pick.addEventListener("change", () => {
    const file = nodes.pick.files?.[0];
    nodes.pick.value = "";
    if (file) openLocalFile(file);
  });
  window.addEventListener("beforeunload", () => {
    state.aborted = true;
  });

  window.addEventListener("dragover", (event) => {
    event.preventDefault();
    document.body.classList.add("is-dropping");
  });
  window.addEventListener("dragleave", (event) => {
    if (event.relatedTarget) return;
    document.body.classList.remove("is-dropping");
  });
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    document.body.classList.remove("is-dropping");
    const file = event.dataTransfer?.files?.[0];
    if (file) openLocalFile(file);
  });

  pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("vendor/pdf.worker.min.js");

  if (!FILE_URL) {
    nodes.start.hidden = false;
    nodes.translate.disabled = true;
    return;
  }

  nodes.file.textContent = fileName(FILE_URL);
  nodes.file.title = FILE_URL;
  // Chrome's own viewer is only a useful fallback for a PDF address.
  nodes.source.hidden = documentKind(FILE_URL) !== "pdf";
  nodes.source.href = originalUrl(FILE_URL);
  setStatus(t("viewerLoading"));

  openUrl(FILE_URL).catch(showLoadError);
}

boot();
