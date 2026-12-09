import { LANGUAGES, isRtl } from "./lib/languages.js";
import { ENGINES, TONES } from "./lib/engines.js";
import { loadSettings, saveSettings } from "./lib/settings.js";
import "./lib/stream.js";
import "./lib/i18n.js";
import { CONTENT_FILES } from "./lib/content-files.js";

const { requestTranslateStream, downloadPercent } = globalThis.VerbaStream;
const t = globalThis.VerbaI18n.t;

const el = (id) => document.getElementById(id);

const nodes = {
  source: el("source"),
  counter: el("counter"),
  grab: el("grab-selection"),
  clear: el("clear"),
  sourceLang: el("source-lang"),
  targetLang: el("target-lang"),
  engines: el("engines"),
  tone: el("tone"),
  translatePage: el("translate-page"),
  openDocument: el("open-document"),
  translate: el("translate"),
  error: el("error"),
  result: el("result"),
  resultEngine: el("result-engine"),
  resultMeta: el("result-meta"),
  resultText: el("result-text"),
  copy: el("copy"),
  speak: el("speak"),
  toInput: el("to-input"),
  openOptions: el("open-options"),
  settingsLink: el("settings-link"),
};

let settings = null;
let busy = false;

function fillLanguages() {
  nodes.sourceLang.append(new Option(t("languageAuto"), "auto"));

  for (const language of [...LANGUAGES].sort((a, b) => a.name.localeCompare(b.name))) {
    nodes.sourceLang.append(new Option(`${language.name} · ${language.native}`, language.code));
    nodes.targetLang.append(new Option(`${language.name} · ${language.native}`, language.code));
  }

  nodes.sourceLang.value = "auto";
  nodes.targetLang.value = settings.targetLanguage;
}

function renderEngines() {
  nodes.engines.replaceChildren();
  for (const engine of ENGINES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "engine";
    button.dataset.engine = engine.id;
    button.textContent = engine.label;
    button.title = engine.blurb;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(settings.engine === engine.id));
    button.addEventListener("click", async () => {
      settings = await saveSettings({ engine: engine.id });
      renderEngines();
    });
    nodes.engines.append(button);
  }
}

function renderTones() {
  nodes.tone.replaceChildren();
  for (const tone of TONES) {
    nodes.tone.append(new Option(tone.label, tone.id));
  }
  nodes.tone.value = settings.tone;
}

function updateCounter() {
  nodes.counter.textContent = t("popupCounter", [nodes.source.value.length.toLocaleString()]);
}

function showError(message) {
  nodes.error.textContent = message;
  nodes.error.hidden = false;
}

function clearError() {
  nodes.error.hidden = true;
  nodes.error.textContent = "";
}

function showResult(result) {
  nodes.result.hidden = false;
  nodes.resultEngine.textContent = result.engineLabel ?? t("engineAutoLabel");
  const parts = [];
  if (result.tone && result.tone !== "neutral") parts.push(result.tone);
  // Nothing was translated when the text already is in the target language, so
  // name that state instead of reporting a source language.
  if (result.detected && result.detected === result.target) parts.push(t("popupMetaSameLanguage"));
  else if (result.detected) parts.push(t("popupMetaFrom", [result.detected]));
  if (result.fromMemory) parts.push(t("popupMetaMemory"));
  if (typeof result.elapsed === "number") parts.push(result.cached ? t("popupMetaCached") : `${result.elapsed} ms`);
  nodes.resultMeta.textContent = parts.join(" · ");
  nodes.resultText.textContent = result.text;
  nodes.resultText.dir = isRtl(result.target) ? "rtl" : "auto";

  if (settings.speakOnTranslate) speak(result.text, result.target);
}

function showMissingKey() {
  const link = document.createElement("button");
  link.type = "button";
  link.className = "link";
  link.style.marginTop = "8px";
  link.textContent = t("popupAddKey");
  link.addEventListener("click", () => chrome.runtime.openOptionsPage());
  nodes.error.append(document.createElement("br"), link);
}

async function translate() {
  const text = nodes.source.value.trim();
  if (!text || busy) {
    if (!text) nodes.source.focus();
    return;
  }

  busy = true;
  nodes.translate.disabled = true;
  nodes.translate.textContent = t("popupTranslating");
  clearError();
  nodes.result.hidden = false;
  nodes.resultEngine.textContent = t("popupWorking");
  nodes.resultMeta.textContent = "";
  nodes.resultText.textContent = "";
  nodes.resultText.dir = "auto";

  const payload = {
    text,
    source: nodes.sourceLang.value,
    target: nodes.targetLang.value,
    engine: settings.engine,
  };

  let streamed = "";
  try {
    const result = await requestTranslateStream(
      payload,
      (delta) => {
        streamed += delta;
        nodes.resultEngine.textContent = t("popupStreaming");
        nodes.resultText.textContent = streamed;
      },
      (status) => {
        if (status?.stage !== "downloading") return;
        nodes.resultEngine.textContent = t("engineOnDeviceLabel");
        nodes.resultMeta.textContent = t("cardDownloading", [downloadPercent(status)]);
      }
    );
    showResult(result);
  } catch (error) {
    const portIssue = error?.code === "port";

    if (portIssue) {
      const response = await chrome.runtime.sendMessage({ type: "verba:translate", payload });
      if (response?.ok) {
        showResult(response.result);
      } else {
        nodes.result.hidden = true;
        showError(response?.error?.message ?? t("popupErrorGeneric"));
      }
    } else {
      nodes.result.hidden = true;
      showError(error?.message ?? t("popupErrorGeneric"));
      if (error?.code === "missing-key") showMissingKey();
    }
  } finally {
    busy = false;
    nodes.translate.disabled = false;
    nodes.translate.innerHTML = t("popupTranslateButton");
  }
}

function speak(text, lang) {
  if (!text || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  if (lang) utterance.lang = lang;
  utterance.rate = 0.98;
  window.speechSynthesis.speak(utterance);
}

async function copy() {
  const text = nodes.resultText.textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    nodes.copy.textContent = t("popupCopied");
    setTimeout(() => (nodes.copy.textContent = t("popupCopy")), 1200);
  } catch {
    showError(t("popupClipboardError"));
  }
}

async function grabSelection() {
  clearError();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error(t("popupNoTab"));
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => String(window.getSelection() ?? ""),
    });
    const text = String(injection?.result ?? "").trim();
    if (!text) {
      showError(t("popupNoSelection"));
      return;
    }
    nodes.source.value = text.slice(0, 5000);
    updateCounter();
    translate();
  } catch {
    showError(t("popupPageBlocked"));
  }
}

async function translatePage() {
  clearError();
  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error(t("popupNoTab"));

    try {
      await chrome.tabs.sendMessage(tab.id, { type: "verba:translate-page" });
    } catch {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: CONTENT_FILES,
      });
      await chrome.tabs.sendMessage(tab.id, { type: "verba:translate-page" });
    }
    window.close();
  } catch {
    // A PDF tab cannot be injected; the viewer there can run the translation.
    if (/\.pdf(?:$|[?#])/i.test(tab?.url ?? "")) {
      await chrome.runtime.sendMessage({ type: "verba:open-pdf", tabId: tab.id, translate: true });
      window.close();
      return;
    }
    showError(t("popupInjectionBlocked"));
  }
}

async function init() {
  document.documentElement.lang = globalThis.VerbaI18n.lang();
  globalThis.VerbaI18n.apply();
  settings = await loadSettings();
  fillLanguages();
  renderEngines();
  renderTones();
  updateCounter();
  nodes.source.focus();

  nodes.source.addEventListener("input", () => {
    updateCounter();
    clearError();
  });

  nodes.source.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      translate();
    }
  });

  nodes.translate.addEventListener("click", translate);
  nodes.clear.addEventListener("click", () => {
    nodes.source.value = "";
    updateCounter();
    clearError();
    nodes.result.hidden = true;
    nodes.source.focus();
  });
  nodes.grab.addEventListener("click", grabSelection);
  nodes.translatePage.addEventListener("click", translatePage);
  nodes.openDocument.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/viewer.html") });
    window.close();
  });
  nodes.copy.addEventListener("click", copy);
  nodes.speak.addEventListener("click", () => speak(nodes.resultText.textContent, nodes.targetLang.value));
  nodes.toInput.addEventListener("click", () => {
    nodes.source.value = nodes.resultText.textContent;
    updateCounter();
    nodes.result.hidden = true;
    nodes.source.focus();
  });

  nodes.targetLang.addEventListener("change", async () => {
    settings = await saveSettings({ targetLanguage: nodes.targetLang.value });
  });

  nodes.tone.addEventListener("change", async () => {
    settings = await saveSettings({ tone: nodes.tone.value });
  });

  const openSettings = () => chrome.runtime.openOptionsPage();
  nodes.openOptions.addEventListener("click", openSettings);
  nodes.settingsLink.addEventListener("click", openSettings);
}

init().catch((error) => showError(String(error?.message ?? error)));
