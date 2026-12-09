const KEY = "history";
const LIMIT = 100;

function available() {
  return typeof chrome !== "undefined" && Boolean(chrome?.storage?.local);
}

export async function loadHistory() {
  if (!available()) return [];
  try {
    const stored = await chrome.storage.local.get(KEY);
    return Array.isArray(stored?.[KEY]) ? stored[KEY] : [];
  } catch {
    return [];
  }
}

/** Newest first, de-duplicated against the last entry, capped at LIMIT. */
export async function addHistory(entry) {
  if (!entry?.source || !entry?.text) return;
  const list = await loadHistory();
  const latest = list[0];
  if (latest?.source === entry.source && latest?.text === entry.text) return;

  const next = [
    {
      source: entry.source.slice(0, 2000),
      text: entry.text.slice(0, 2000),
      sourceLang: entry.sourceLang ?? "auto",
      target: entry.target ?? "",
      engine: entry.engine ?? "",
    },
    ...list,
  ].slice(0, LIMIT);

  try {
    await chrome.storage.local.set({ [KEY]: next });
  } catch {
    // Storage full or unavailable: history is a convenience, not a requirement.
  }
}

export async function clearHistory() {
  try {
    await chrome.storage.local.remove(KEY);
  } catch {
    // Nothing to clear.
  }
}
