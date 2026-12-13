import { AUTO_LANGUAGE, languageByCode } from "./languages.js";
import { memoryLookup, memoryRemember } from "./memory.js";
import { sanitizeGlossary } from "./settings.js";
import "./i18n.js";

const t = globalThis.VerbaI18n.t;

export const ENGINES = [
  { id: "auto", label: t("engineAutoLabel"), blurb: t("engineAutoBlurb") },
  { id: "ondevice", label: t("engineOnDeviceLabel"), blurb: t("engineOnDeviceBlurb") },
  { id: "mymemory", label: t("engineFreeApiLabel"), blurb: t("engineFreeApiBlurb") },
  { id: "ai", label: t("engineAiLabel"), blurb: t("engineAiBlurb") },
];

export const AI_PROVIDERS = {
  groq: {
    label: "Groq",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "llama-3.3-70b-versatile",
    keyUrl: "https://console.groq.com/keys",
    note: t("providerGroqNote"),
  },
  gemini: {
    label: "Google Gemini",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    model: "gemini-2.5-flash",
    keyUrl: "https://aistudio.google.com/apikey",
    note: t("providerGeminiNote"),
  },
  openrouter: {
    label: "OpenRouter",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "meta-llama/llama-3.3-70b-instruct:free",
    keyUrl: "https://openrouter.ai/keys",
    note: t("providerOpenRouterNote"),
  },
};

export const TONES = [
  { id: "neutral", label: t("toneNeutral"), prompt: "Keep a neutral, natural register." },
  {
    id: "formal",
    label: t("toneFormal"),
    prompt: "Use a formal, professional register suitable for business or academic writing.",
  },
  {
    id: "casual",
    label: t("toneCasual"),
    prompt: "Use a casual, conversational register, the way a native speaker would talk to a friend.",
  },
  {
    id: "technical",
    label: t("toneTechnical"),
    prompt: "Use precise technical vocabulary and keep established domain terms in their conventional form.",
  },
];

export class TranslateError extends Error {
  constructor(message, code = "error") {
    super(message);
    this.name = "TranslateError";
    this.code = code;
  }
}

export function engineLabel(id) {
  return ENGINES.find((engine) => engine.id === id)?.label ?? "Auto";
}

export function toneLabel(id) {
  return TONES.find((tone) => tone.id === id)?.label ?? "Neutral";
}

function tonePrompt(id) {
  return TONES.find((tone) => tone.id === id)?.prompt ?? TONES[0].prompt;
}

const MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get";
const MYMEMORY_CHUNK = 450;
const MAX_CHARS = 5000;
const CACHE_LIMIT = 100;
const cache = new Map();

/* ------------------------------------------------------------------ *
 * Glossary
 * ------------------------------------------------------------------ */

export function glossarySignature(glossary) {
  return sanitizeGlossary(glossary)
    .map((entry) => `${entry.from}>${entry.to}`)
    .join("|");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Best-effort term fix for engines we cannot prompt (on-device, free API):
 * replaces literal source terms that survived translation. The AI engine also
 * receives the glossary in its prompt, where the guarantee is much stronger.
 */
export function applyGlossary(text, glossary) {
  let output = String(text ?? "");
  for (const { from, to } of sanitizeGlossary(glossary)) {
    if (from.toLowerCase() === to.toLowerCase()) continue;
    let pattern;
    try {
      pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(from)}(?![\\p{L}\\p{N}_])`, "giu");
    } catch {
      continue;
    }
    output = output.replace(pattern, to);
  }
  return output;
}

/* ------------------------------------------------------------------ *
 * Text helpers
 * ------------------------------------------------------------------ */

const ENTITIES = {
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
};

function decodeEntities(value) {
  return String(value)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&(amp|quot|#39|apos|lt|gt|nbsp);/g, (match) => ENTITIES[match] ?? match);
}

/** Split long text into chunks the free API accepts, preferring sentence breaks. */
export function splitChunks(text, max = MYMEMORY_CHUNK) {
  const chunks = [];
  const push = (value) => {
    const trimmed = value.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const paragraph of String(text).split(/\n{2,}/)) {
    if (paragraph.trim().length <= max) {
      push(paragraph);
      continue;
    }
    const sentences = paragraph.match(/[^.!?…]+[.!?…]+["'”’)]?\s*|[^.!?…]+$/g) ?? [paragraph];
    let current = "";
    for (const sentence of sentences) {
      if (sentence.length > max) {
        push(current);
        current = "";
        // Cut at a word boundary near the limit: the answers come back joined,
        // so a word cut in half would stay cut in the translation.
        let start = 0;
        while (start < sentence.length) {
          let end = Math.min(sentence.length, start + max);
          if (end < sentence.length) {
            const space = sentence.lastIndexOf(" ", end);
            if (space > start + Math.floor(max * 0.6)) end = space;
          }
          push(sentence.slice(start, end));
          start = end;
        }
        continue;
      }
      if ((current + sentence).length > max) {
        push(current);
        current = sentence;
      } else {
        current += sentence;
      }
    }
    push(current);
  }

  return chunks.length ? chunks : [String(text).trim()];
}

function normalizeText(value) {
  return String(value ?? "").replace(/[ \t]+/g, " ").trim();
}

/* ------------------------------------------------------------------ *
 * Engine: MyMemory (free, keyless)
 * ------------------------------------------------------------------ */

function myMemoryQuotaError() {
  return new TranslateError(
    "The free daily limit for this translation service is used up. Switch to on-device or add an AI key in Settings.",
    "quota"
  );
}

export async function translateWithMyMemory({ text, source, target, signal }) {
  if (source !== "auto" && source === target) return { text, detected: source };

  const sourceCode = source === "auto" ? "Autodetect" : (languageByCode(source)?.mm ?? source);
  const targetCode = languageByCode(target)?.mm ?? target;
  const chunks = splitChunks(text);
  const parts = [];
  let detected = null;

  for (const chunk of chunks) {
    const url = new URL(MYMEMORY_ENDPOINT);
    url.searchParams.set("q", chunk);
    url.searchParams.set("langpair", `${sourceCode}|${targetCode}`);

    const response = await fetch(url.toString(), { signal, headers: { Accept: "application/json" } });
    // A spent allowance comes back as HTTP 429 wrapped around the same warning
    // body the service also sends with a 200, so the body is read before the
    // status is judged. A generic "http" code would only mark the block as
    // skipped, and page mode would walk the whole page without translating it;
    // "quota" is what stops the run and offers another engine.
    const body = await response.text().catch(() => "");
    let data = null;
    try {
      data = JSON.parse(body);
    } catch {
      data = null;
    }
    const status = Number(data?.responseStatus ?? 0);
    const details = String(data?.responseDetails ?? "");
    const translated = String(data?.responseData?.translatedText ?? "");

    if (data?.quotaFinished === true || /MYMEMORY WARNING|AVAILABLE FREE/i.test(`${details} ${translated}`)) {
      throw myMemoryQuotaError();
    }
    if (response.status === 429) {
      throw new TranslateError("The free translation service is rate limiting requests. Try again in a moment.", "rate-limit");
    }

    // The service answers 403 with this when the text already is in the target
    // language. There is nothing to translate, so the text stays as it is.
    if (/DISTINCT LANGUAGES/i.test(details)) {
      parts.push(chunk);
      detected = detected ?? target;
      continue;
    }

    if (!response.ok) {
      throw new TranslateError(`The free translation service returned ${response.status}.`, "http");
    }
    if (status && status !== 200) {
      throw new TranslateError("The free translation service could not translate this text.", "api");
    }
    if (!translated) throw new TranslateError("The free translation service sent back an empty result.", "empty");

    parts.push(decodeEntities(translated));
    detected = data?.responseData?.detectedLanguage ?? detected;
  }

  return { text: parts.join(" "), detected };
}

/* ------------------------------------------------------------------ *
 * Engine: Chrome built-in AI (on-device, free)
 * ------------------------------------------------------------------ */

function translatorApi() {
  return globalThis.Translator ?? globalThis.ai?.translator ?? null;
}

/** Test hook: drops the cached instances and the remembered source language. */
export function resetOnDeviceCache() {
  translators.clear();
  detectorInstance = null;
  lastSourceLanguage = "";
}

// The source language that worked for the last automatic on-device call. Short
// labels are the ones detection gets wrong, and the block after one of them is
// almost always in the same language as the block before it.
let lastSourceLanguage = "";

// Chrome builds a translator from the language pack each time, which costs far
// more than the translation itself. One instance per pair serves the whole run.
const translators = new Map();

// One detector for the whole run: building it costs more than the detection.
let detectorInstance = null;

async function detectorFor(Detector) {
  if (!detectorInstance) detectorInstance = await Detector.create();
  return detectorInstance;
}

async function translatorFor(Translator, { source, target, onStatus }) {
  const key = `${source}|${target}`;
  const ready = translators.get(key);
  if (ready) return ready;

  const translator = await Translator.create({
    sourceLanguage: source,
    targetLanguage: target,
    monitor(monitor) {
      if (typeof onStatus !== "function") return;
      try {
        monitor.addEventListener("downloadprogress", (event) => {
          onStatus({ stage: "downloading", progress: Number(event?.loaded ?? 0) });
        });
      } catch {
        // Older Chrome builds do not emit download progress.
      }
    },
  });
  translators.set(key, translator);
  return translator;
}

/**
 * The source language to hand to the model.
 *
 * Detection on a short label goes wrong more often than on a sentence: "Mekong"
 * inside an English article comes back as Malay. A pair the model cannot do
 * must not end a run either, so the detected language is tried first, then the
 * source of the previous block, then English.
 */
async function pickSource(Translator, { source, detected, target }) {
  const availability = (code) =>
    code === target
      ? Promise.resolve("available")
      : Translator.availability({ sourceLanguage: code, targetLanguage: target });

  if (source !== "auto") return { code: source, availability: await availability(source) };

  // The detected language may genuinely be the target: nothing to translate.
  if (detected && detected === target) return { code: target, availability: "available" };

  const tried = new Set();
  for (const code of [detected, lastSourceLanguage, "en"]) {
    // A fallback is never the target. "I do not know the language" must not
    // become "it is already English" and hand a Turkish word back unchanged.
    if (!code || code === target || tried.has(code)) continue;
    tried.add(code);
    const state = await availability(code);
    if (state !== "unavailable") return { code, availability: state };
  }

  return { code: detected ?? "en", availability: "unavailable" };
}

export function onDeviceSupported() {
  return typeof translatorApi()?.create === "function";
}

export async function translateOnDevice({ text, source, target, onStatus }) {
  const Translator = translatorApi();
  if (!Translator) {
    throw new TranslateError(
      "On-device translation is not available in this Chrome version. Use the free API or an AI model instead.",
      "ondevice-unavailable"
    );
  }

  let detected = null;

  if (source === "auto") {
    // A word or a short label says too little about its language, and detection
    // on one is what goes wrong. The language of the text around it wins.
    // Detection is skipped for short labels only when the remembered language
    // can be used: a remembered language that is the target would dead-end.
    if (text.trim().length >= 24 || !lastSourceLanguage || lastSourceLanguage === target) {
      const Detector = globalThis.LanguageDetector;
      if (typeof Detector?.create !== "function") {
        throw new TranslateError(
          "On-device translation needs a known source language in this Chrome build. Pick one, or use Auto.",
          "ondevice-source"
        );
      }
      const detector = await detectorFor(Detector);
      const results = await detector.detect(text);
      const best = Array.isArray(results) ? results[0] : null;
      if (!best?.detectedLanguage) {
        throw new TranslateError("Could not detect the source language on this device.", "ondevice-detect");
      }
      detected = best.detectedLanguage;
    }
  }

  const picked = await pickSource(Translator, { source, detected, target });
  const sourceCode = picked.code;

  if (sourceCode === target) return { text, detected: sourceCode };

  if (picked.availability === "unavailable") {
    throw new TranslateError(
      `Chrome's on-device model does not support ${sourceCode} → ${target} yet. Try the free API instead.`,
      "ondevice-unsupported"
    );
  }

  onStatus?.({ stage: picked.availability });

  const translator = await translatorFor(Translator, { source: sourceCode, target, onStatus });

  onStatus?.({ stage: "ready" });

  try {
    const translated = await translator.translate(text);
    // Remembered for the next block: one wrong detection on a short label is
    // then corrected by the language of the text around it.
    if (source === "auto") lastSourceLanguage = sourceCode;
    // The language that produced the translation, not the one detection first
    // guessed: a corrected short label must not be labelled with the wrong one.
    return { text: translated, detected: source === "auto" ? sourceCode : detected };
  } catch (error) {
    // A broken instance is dropped, so the next block builds a fresh one.
    translators.delete(`${sourceCode}|${target}`);
    throw error;
  }
}

/* ------------------------------------------------------------------ *
 * Engine: OpenAI-compatible AI providers (bring your own key)
 * ------------------------------------------------------------------ */

function buildSystemPrompt({ source, target, tone, glossary }) {
  const targetName = languageByCode(target)?.name ?? target;
  const sourceName = source === "auto" ? "the original language" : languageByCode(source)?.name ?? source;
  const terms = sanitizeGlossary(glossary);
  const glossaryBlock = terms.length
    ? ` Always render these terms exactly as given: ${terms
        .map((term) => `"${term.from}" → "${term.to}"`)
        .join("; ")}.`
    : "";

  return (
    `You are Verba, a precise translation engine. Translate the user's text from ${sourceName} into ${targetName}. ` +
    `${tonePrompt(tone)} Preserve meaning, formatting, line breaks and inline markup. Never explain, transliterate, ` +
    `answer questions or add commentary. Reply with the translation only.${glossaryBlock}`
  );
}

function stripFences(value) {
  return String(value)
    .replace(/^```[a-z]*\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

/** One place for the provider request and its status-to-error mapping. */
async function chatCompletion({ preset, apiKey, signal, body }) {
  const response = await fetch(preset.endpoint, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let detail = "";
    try {
      const data = await response.json();
      detail = data?.error?.message ?? data?.message ?? "";
    } catch {
      detail = "";
    }
    if (response.status === 401 || response.status === 403) {
      throw new TranslateError(`${preset.label} rejected that API key. Check it in Settings.`, "auth");
    }
    if (response.status === 429) {
      throw new TranslateError(`${preset.label} rate limit reached. Try again in a moment.`, "rate-limit");
    }
    throw new TranslateError(detail || `${preset.label} returned ${response.status}.`, "ai");
  }

  return response;
}

export async function translateWithAI({
  text,
  source,
  target,
  tone,
  glossary,
  provider,
  apiKey,
  model,
  signal,
  onDelta,
}) {
  const preset = AI_PROVIDERS[provider] ?? AI_PROVIDERS.groq;
  if (!apiKey) {
    throw new TranslateError("Add an API key in Settings to use an AI model.", "missing-key");
  }

  const stream = typeof onDelta === "function";
  const response = await chatCompletion({
    preset,
    apiKey,
    signal,
    body: {
      model: model || preset.model,
      temperature: tone === "formal" ? 0.1 : 0.25,
      stream,
      messages: [
        { role: "system", content: buildSystemPrompt({ source, target, tone, glossary }) },
        { role: "user", content: text },
      ],
    },
  });

  if (!stream || !response.body) {
    const data = await response.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new TranslateError(`${preset.label} returned an empty translation.`, "empty");
    return { text: stripFences(content), detected: null };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let collected = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const json = JSON.parse(payload);
        const delta = json?.choices?.[0]?.delta?.content;
        if (delta) {
          collected += delta;
          onDelta(delta);
        }
      } catch {
        // A partial SSE frame; the next read completes it.
      }
    }
  }

  const text2 = stripFences(collected);
  if (!text2) throw new TranslateError(`${preset.label} returned an empty translation.`, "empty");
  return { text: text2, detected: null };
}

/* ------------------------------------------------------------------ *
 * Dispatcher
 * ------------------------------------------------------------------ */

function prepare(request, settings) {
  const text = normalizeText(request?.text);
  if (!text) throw new TranslateError("There is no text to translate.", "empty-input");
  if (text.length > MAX_CHARS) {
    throw new TranslateError(`Select up to ${MAX_CHARS.toLocaleString()} characters at a time.`, "too-long");
  }

  const target = request?.target || settings?.targetLanguage || "tr";
  const source = request?.source || "auto";
  const tone = request?.tone || settings?.tone || "neutral";
  const glossary = sanitizeGlossary(request?.glossary ?? settings?.glossary);
  const requested = request?.engine || settings?.engine || "auto";
  const autoMode = requested === "auto";

  let engine = requested;
  if (engine === "auto") engine = onDeviceSupported() ? "ondevice" : "mymemory";

  return {
    text,
    source,
    target,
    tone,
    glossary,
    engine,
    autoMode,
    settings,
    cacheKey: [engine, source, target, tone, glossarySignature(glossary), text].join("|"),
  };
}

function keyFor(job, engine) {
  return [engine, job.source, job.target, job.tone, glossarySignature(job.glossary), job.text].join("|");
}

async function runEngine(job, { onDelta, signal, onStatus } = {}) {
  if (job.engine === "ondevice") {
    const result = await translateOnDevice({ text: job.text, source: job.source, target: job.target, onStatus });
    return { ...result, text: applyGlossary(result.text, job.glossary) };
  }

  if (job.engine === "mymemory") {
    const result = await translateWithMyMemory({
      text: job.text,
      source: job.source,
      target: job.target,
      signal,
    });
    return { ...result, text: applyGlossary(result.text, job.glossary) };
  }

  if (job.engine === "ai") {
    const provider = job.settings?.aiProvider ?? "groq";
    const result = await translateWithAI({
      text: job.text,
      source: job.source,
      target: job.target,
      tone: job.tone,
      glossary: job.glossary,
      provider,
      apiKey: job.settings?.apiKeys?.[provider] ?? "",
      model: job.settings?.aiModels?.[provider] ?? "",
      onDelta,
      signal,
    });
    return { ...result, text: applyGlossary(result.text, job.glossary) };
  }

  throw new TranslateError(`Unknown engine: ${job.engine}`, "engine");
}

function finalize(job, result, started) {
  return {
    ...result,
    engine: job.engine,
    engineLabel: engineLabel(job.engine),
    source: job.source,
    target: job.target,
    tone: job.tone,
    detected: result.detected ?? null,
    elapsed: Date.now() - started,
  };
}

function remember(job, payload) {
  cache.set(job.cacheKey, payload);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  void memoryRemember(job.cacheKey, payload);
}

async function fallbackJob(job) {
  return { ...job, engine: "mymemory", autoMode: false, cacheKey: keyFor(job, "mymemory") };
}

/**
 * Runs a job, retrying on the free API when Automatic chose on-device and it
 * failed. Returns the job that actually produced the result.
 */
async function execute(job, { onDelta, signal, onStatus } = {}) {
  try {
    const result = await runEngine(job, { onDelta: job.engine === "ai" ? onDelta : undefined, signal, onStatus });
    return { job, result };
  } catch (error) {
    if (!job.autoMode || job.engine !== "ondevice") throw error;
    const next = await fallbackJob(job);
    const result = await runEngine(next, { onDelta, signal, onStatus });
    return { job: next, result };
  }
}

function publish(original, ran, result, started) {
  const payload = finalize(ran, result, started);
  return ran === original ? payload : { ...payload, fellBackFrom: original.engine };
}

export async function translate(request, settings) {
  const started = Date.now();
  const job = prepare(request, settings);

  const cached = cache.get(job.cacheKey);
  if (cached) return { ...cached, elapsed: Date.now() - started, cached: true };

  const remembered = await memoryLookup(job.cacheKey);
  if (remembered) {
    const payload = { ...remembered, fromMemory: true };
    cache.set(job.cacheKey, payload);
    return { ...payload, elapsed: Date.now() - started };
  }

  const { job: ran, result } = await execute(job);
  const payload = publish(job, ran, result, started);
  remember(ran, payload);
  return payload;
}

/** Streaming variant used by the popup and the in-page card ports. */
export async function translateStream(request, settings, { onDelta, signal, onStatus } = {}) {
  const started = Date.now();
  const job = prepare(request, settings);

  const cached = cache.get(job.cacheKey) ?? (await memoryLookup(job.cacheKey));
  if (cached) {
    onDelta?.(cached.text);
    return { ...cached, elapsed: Date.now() - started, cached: true };
  }

  const { job: ran, result } = await execute(job, { onDelta, signal, onStatus });
  if (ran.engine !== "ai") onDelta?.(result.text);

  const payload = publish(job, ran, result, started);
  remember(ran, payload);
  return payload;
}

/* ------------------------------------------------------------------ *
 * Batch translation (AI only): one request for a page's segments
 * ------------------------------------------------------------------ */

function batchPrompt({ source, target, tone, glossary, count }) {
  return (
    `${buildSystemPrompt({ source, target, tone, glossary })} ` +
    `You receive ${count} numbered segments inside <segments> tags. Reply with exactly ${count} blocks. ` +
    `Start each block with a line exactly like "@@<number>@@" followed by the translation of that segment. ` +
    `Keep the original order; never merge, skip or explain anything.`
  );
}

function parseBatch(content, count) {
  const parts = String(content ?? "").split(/@@\s*(\d+)\s*@@/).slice(1);
  const found = new Map();
  for (let index = 0; index < parts.length; index += 2) {
    const number = Number(parts[index]);
    const text = stripFences(parts[index + 1] ?? "").trim();
    if (Number.isFinite(number) && number >= 1 && text) found.set(number, text);
  }
  if (found.size !== count) {
    throw new TranslateError(`The AI model returned ${found.size} of ${count} page segments.`, "batch-parse");
  }
  return Array.from({ length: count }, (_, index) => found.get(index + 1));
}

/**
 * Translates several short texts in one provider request. AI only: other
 * engines fall back to sequential calls so page mode works everywhere.
 */
export async function translateBatch(request, settings, { signal } = {}) {
  const items = (Array.isArray(request?.items) ? request.items : [])
    .map((item) => normalizeText(item))
    .filter(Boolean);
  if (!items.length) return { items: [], engine: request?.engine ?? "auto" };

  const job = prepare({ ...request, text: items[0] }, settings);

  if (job.engine !== "ai") {
    throw new TranslateError("Batch translation needs the AI engine.", "batch-engine");
  }

  const provider = job.settings?.aiProvider ?? "groq";
  const preset = AI_PROVIDERS[provider] ?? AI_PROVIDERS.groq;
  const apiKey = job.settings?.apiKeys?.[provider] ?? "";
  if (!apiKey) throw new TranslateError("Add an API key in Settings to use an AI model.", "missing-key");

  const started = Date.now();
  const response = await chatCompletion({
    preset,
    apiKey,
    signal,
    body: {
      model: job.settings?.aiModels?.[provider] || preset.model,
      temperature: 0.2,
      stream: false,
      messages: [
        { role: "system", content: batchPrompt({ ...job, count: items.length }) },
        {
          role: "user",
          content: `<segments>\n${items.map((text, index) => `@@${index + 1}@@\n${text}`).join("\n")}\n</segments>`,
        },
      ],
    },
  });

  const data = await response.json().catch(() => null);
  const texts = parseBatch(data?.choices?.[0]?.message?.content, items.length);

  const results = texts.map((text, index) => {
    const itemJob = prepare({ ...job, text: items[index] }, settings);
    const payload = finalize(itemJob, { text: applyGlossary(text, job.glossary), detected: null }, started);
    remember(itemJob, payload);
    return payload;
  });

  return { items: results, engine: "ai" };
}

export { AUTO_LANGUAGE, languageByCode };
