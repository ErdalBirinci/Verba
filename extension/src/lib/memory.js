const KEY = "memory";
const LIMIT = 400;
const FLUSH_DELAY = 700;

let entries = null;
let flushTimer = null;

function available() {
  return typeof chrome !== "undefined" && Boolean(chrome?.storage?.local);
}

export async function loadMemory() {
  if (entries) return entries;
  if (!available()) {
    entries = [];
    return entries;
  }
  try {
    const stored = await chrome.storage.local.get(KEY);
    entries = Array.isArray(stored?.[KEY]) ? stored[KEY] : [];
  } catch {
    entries = [];
  }
  return entries;
}

export async function memoryLookup(key) {
  const list = await loadMemory();
  const hit = list.find((entry) => entry?.k === key);
  if (!hit?.text) return null;
  return {
    text: hit.text,
    engine: hit.engine,
    engineLabel: hit.engineLabel,
    detected: hit.detected ?? null,
    source: hit.source,
    target: hit.target,
    tone: hit.tone,
  };
}

export async function memoryRemember(key, result) {
  if (!result?.text) return;
  const list = await loadMemory();
  if (list.some((entry) => entry?.k === key)) return;
  list.unshift({
    k: key,
    text: result.text,
    engine: result.engine,
    engineLabel: result.engineLabel,
    detected: result.detected ?? null,
    source: result.source,
    target: result.target,
    tone: result.tone,
    at: Date.now(),
  });
  if (list.length > LIMIT) list.length = LIMIT;
  scheduleFlush();
}

function scheduleFlush() {
  if (!available()) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    try {
      chrome.storage.local.set({ [KEY]: entries.slice(0, LIMIT) });
    } catch {
      // Storage is unavailable; memory simply stays in RAM.
    }
  }, FLUSH_DELAY);
}

export async function memoryCount() {
  return (await loadMemory()).length;
}

export async function clearMemory() {
  entries = [];
  clearTimeout(flushTimer);
  if (!available()) return;
  try {
    await chrome.storage.local.remove(KEY);
  } catch {
    // Nothing to clean up.
  }
}
