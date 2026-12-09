export const SCHEMA_VERSION = 2;

export const DEFAULT_SETTINGS = {
  schemaVersion: SCHEMA_VERSION,
  targetLanguage: "tr",
  engine: "auto",
  tone: "neutral",
  showFloatingButton: true,
  translateOnDoubleClick: false,
  speakOnTranslate: false,
  hoverTranslate: true,
  hoverModifier: "auto",
  aiProvider: "groq",
  aiModels: {},
  apiKeys: {},
  glossary: [],
  pageMode: "replace",
  siteRules: { always: [], never: [] },
  rememberHistory: false,
};

export const MAX_GLOSSARY = 40;
export const MAX_SITE_RULES = 50;

const LOCAL_KEY = "settings";
const SYNC_KEY = "preferences";

/** Preferences that travel between signed-in Chrome profiles. API keys never do. */
const SYNC_FIELDS = Object.keys(DEFAULT_SETTINGS).filter((field) => field !== "apiKeys");

export function sanitizeGlossary(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const entries = [];
  for (const entry of list) {
    const from = String(entry?.from ?? "").trim().slice(0, 60);
    const to = String(entry?.to ?? "").trim().slice(0, 60);
    if (!from || !to) continue;
    const key = from.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ from, to });
    if (entries.length >= MAX_GLOSSARY) break;
  }
  return entries;
}

export function sanitizeSiteRules(rules) {
  const clean = (list) => {
    const seen = new Set();
    const out = [];
    for (const entry of Array.isArray(list) ? list : []) {
      const host = String(entry ?? "")
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .split("/")[0]
        .replace(/^www\./, "");
      if (!host || seen.has(host)) continue;
      seen.add(host);
      out.push(host);
      if (out.length >= MAX_SITE_RULES) break;
    }
    return out;
  };
  return { always: clean(rules?.always), never: clean(rules?.never) };
}

function pickSync(settings) {
  const payload = {};
  for (const field of SYNC_FIELDS) payload[field] = settings[field];
  payload.glossary = sanitizeGlossary(payload.glossary);
  return payload;
}

/** Keeps older profiles readable now that settings carry a schema version. */
function normalize(raw) {
  const settings = { ...DEFAULT_SETTINGS, ...raw };
  settings.pageMode = raw?.pageMode === "bilingual" ? "bilingual" : "replace";
  settings.siteRules = sanitizeSiteRules(raw?.siteRules);
  settings.schemaVersion = SCHEMA_VERSION;
  return settings;
}

function withoutKeys(value) {
  if (!value || typeof value !== "object") return {};
  const { apiKeys, ...rest } = value;
  return rest;
}

async function readLocal() {
  try {
    return (await chrome.storage.local.get(LOCAL_KEY))?.[LOCAL_KEY] ?? {};
  } catch {
    return {};
  }
}

async function readSync() {
  try {
    if (!chrome.storage?.sync) return {};
    return (await chrome.storage.sync.get(SYNC_KEY))?.[SYNC_KEY] ?? {};
  } catch {
    return {};
  }
}

export async function loadSettings() {
  const [local, sync] = await Promise.all([readLocal(), readSync()]);
  const legacy = withoutKeys(local);
  const merged = normalize({ ...legacy, ...sync });

  merged.apiKeys = { ...(local.apiKeys ?? {}) };
  merged.aiModels = { ...(legacy.aiModels ?? {}), ...(sync.aiModels ?? {}) };
  merged.glossary = sanitizeGlossary(sync.glossary ?? legacy.glossary);
  return merged;
}

export async function saveSettings(patch = {}) {
  const current = await loadSettings();
  const next = {
    ...current,
    ...patch,
    // A patch that carries these maps replaces them; "Reset settings" relies on
    // that to clear stored keys, so callers editing one entry send the whole map.
    aiModels: patch && "aiModels" in patch ? { ...patch.aiModels } : { ...current.aiModels },
    apiKeys: patch && "apiKeys" in patch ? { ...patch.apiKeys } : { ...current.apiKeys },
    glossary: patch.glossary ? sanitizeGlossary(patch.glossary) : current.glossary,
    siteRules: patch.siteRules ? sanitizeSiteRules(patch.siteRules) : current.siteRules,
    schemaVersion: SCHEMA_VERSION,
  };
  next.pageMode = next.pageMode === "bilingual" ? "bilingual" : "replace";

  const preferences = pickSync(next);

  try {
    await chrome.storage.sync.set({ [SYNC_KEY]: preferences });
  } catch {
    // Quota or a signed-out profile: the local mirror below still persists.
  }

  try {
    await chrome.storage.local.set({ [LOCAL_KEY]: { ...preferences, apiKeys: next.apiKeys } });
  } catch {
    // Nothing else to do; the caller keeps its in-memory copy.
  }

  return next;
}
