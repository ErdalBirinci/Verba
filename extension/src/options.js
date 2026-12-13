import { LANGUAGES } from "./lib/languages.js";
import { AI_PROVIDERS, ENGINES, TONES } from "./lib/engines.js";
import { clearMemory, memoryCount } from "./lib/memory.js";
import { DEFAULT_SETTINGS, MAX_GLOSSARY, loadSettings, sanitizeGlossary, saveSettings } from "./lib/settings.js";
import "./lib/i18n.js";

const el = (id) => document.getElementById(id);
const t = globalThis.VerbaI18n.t;
const nodes = {
  saveState: el("save-state"),
  target: el("default-target"),
  tone: el("tone"),
  engineList: el("engine-list"),
  floating: el("floating"),
  doubleClick: el("double-click"),
  speak: el("speak"),
  hover: el("hover"),
  hoverModifier: el("hover-modifier"),
  hoverMods: el("hover-mods"),
  pageMode: el("page-mode"),
  sitesAlways: el("sites-always"),
  sitesNever: el("sites-never"),
  rememberHistory: el("remember-history"),
  openPanel: el("open-panel"),
  glossaryList: el("glossary-list"),
  glossaryAdd: el("glossary-add"),
  glossaryExport: el("glossary-export"),
  glossaryImport: el("glossary-import"),
  glossaryFile: el("glossary-file"),
  glossaryCount: el("glossary-count"),
  providerList: el("provider-list"),
  apiKey: el("api-key"),
  reveal: el("reveal"),
  model: el("model"),
  test: el("test"),
  testResult: el("test-result"),
  keyLink: el("key-link"),
  memoryCount: el("memory-count"),
  clearMemory: el("clear-memory"),
  shortcut: el("shortcut"),
  shortcutHover: el("shortcut-hover"),
  shortcutPage: el("shortcut-page"),
  shortcutPanel: el("shortcut-panel"),
  shortcuts: el("shortcuts"),
  diagnostics: el("diagnostics"),
  reset: el("reset"),
  onDeviceDot: el("ondevice-dot"),
  onDeviceStatus: el("ondevice-status"),
};

let settings = null;
let saveTimer = null;

function setSaveState(text, active = false) {
  nodes.saveState.textContent = text;
  nodes.saveState.classList.toggle("save-state--active", active);
}

function scheduleSave(patch, immediate = false) {
  settings = { ...settings, ...patch };
  setSaveState(t("optionsSaving"), true);
  clearTimeout(saveTimer);
  // Persist the whole merged snapshot so a click that follows fast typing
  // cannot drop the earlier text (for example a just-typed API key).
  const snapshot = settings;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    settings = await saveSettings(snapshot);
    setSaveState(t("optionsSaved"));
  }, immediate ? 0 : 320);
}

/** Writes a pending snapshot now, so closing the page cannot lose a key press. */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  saveSettings(settings).catch(() => {});
  setSaveState(t("optionsSaved"));
}

window.addEventListener("pagehide", flushSave);

function renderTargets() {
  for (const language of [...LANGUAGES].sort((a, b) => a.name.localeCompare(b.name))) {
    nodes.target.append(new Option(`${language.name} · ${language.native}`, language.code));
  }
  nodes.target.value = settings.targetLanguage;
}

function renderTones() {
  nodes.tone.replaceChildren();
  for (const tone of TONES) nodes.tone.append(new Option(tone.label, tone.id));
  nodes.tone.value = settings.tone;
}

function renderEngines() {
  nodes.engineList.replaceChildren();
  for (const engine of ENGINES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option";
    button.dataset.engine = engine.id;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(settings.engine === engine.id));
    button.innerHTML = '<span class="option__title"></span><span class="option__note"></span>';
    button.querySelector(".option__title").textContent = engine.label;
    button.querySelector(".option__note").textContent = engine.blurb;
    button.addEventListener("click", () => {
      scheduleSave({ engine: engine.id }, true);
      renderEngines();
    });
    nodes.engineList.append(button);
  }
}

/* ------------------------------------------------------------------ *
 * Glossary
 * ------------------------------------------------------------------ */

function glossaryRow(from = "", to = "") {
  const row = document.createElement("div");
  row.className = "glossary__row";

  const fromInput = document.createElement("input");
  fromInput.className = "text-input";
  fromInput.placeholder = t("optionsSourceTerm");
  fromInput.value = from;
  fromInput.dataset.side = "from";
  fromInput.setAttribute("aria-label", t("optionsSourceTerm"));

  const arrow = document.createElement("span");
  arrow.className = "glossary__arrow";
  arrow.textContent = "→";

  const toInput = document.createElement("input");
  toInput.className = "text-input";
  toInput.placeholder = t("optionsPreferredTranslation");
  toInput.value = to;
  toInput.dataset.side = "to";
  toInput.setAttribute("aria-label", t("optionsPreferredTranslation"));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "icon-btn";
  remove.setAttribute("aria-label", t("optionsRemoveTerm"));
  remove.textContent = "✕";
  remove.addEventListener("click", () => {
    row.remove();
    if (!nodes.glossaryList.children.length) nodes.glossaryList.append(glossaryRow());
    saveGlossary();
  });

  const onInput = () => saveGlossary();
  fromInput.addEventListener("input", onInput);
  toInput.addEventListener("input", onInput);

  row.append(fromInput, arrow, toInput, remove);
  return row;
}

function collectGlossary() {
  return [...nodes.glossaryList.querySelectorAll(".glossary__row")].map((row) => ({
    from: row.querySelector('[data-side="from"]').value,
    to: row.querySelector('[data-side="to"]').value,
  }));
}

function saveGlossary() {
  const entries = collectGlossary();
  updateGlossaryCount();
  scheduleSave({ glossary: entries });
}

function updateGlossaryCount() {
  const valid = sanitizeGlossary(collectGlossary()).length;
  nodes.glossaryCount.textContent = t("optionsGlossaryCount", [valid, MAX_GLOSSARY]);
}

function renderGlossary(entries) {
  nodes.glossaryList.replaceChildren();
  const list = entries?.length ? entries : [{ from: "", to: "" }];
  for (const entry of list) nodes.glossaryList.append(glossaryRow(entry.from, entry.to));
  updateGlossaryCount();
}

/* ------------------------------------------------------------------ *
 * AI provider
 * ------------------------------------------------------------------ */

function currentProvider() {
  return AI_PROVIDERS[settings.aiProvider] ?? AI_PROVIDERS.groq;
}

function syncProviderFields() {
  const preset = currentProvider();
  nodes.apiKey.value = settings.apiKeys?.[settings.aiProvider] ?? "";
  nodes.model.value = settings.aiModels?.[settings.aiProvider] ?? "";
  nodes.model.placeholder = preset.model;
  nodes.keyLink.href = preset.keyUrl;
  nodes.keyLink.textContent = t("optionsKeyLink", [preset.label]);
}

function renderProviders() {
  nodes.providerList.replaceChildren();
  for (const [id, preset] of Object.entries(AI_PROVIDERS)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "provider";
    button.dataset.provider = id;
    button.textContent = preset.label;
    button.title = preset.note;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(settings.aiProvider === id));
    button.addEventListener("click", () => {
      scheduleSave({ aiProvider: id }, true);
      renderProviders();
      syncProviderFields();
    });
    nodes.providerList.append(button);
  }
  syncProviderFields();
}

function showTest(message, isError) {
  nodes.testResult.hidden = false;
  nodes.testResult.textContent = message;
  nodes.testResult.classList.toggle("test-result--error", Boolean(isError));
}

async function testConnection() {
  nodes.test.disabled = true;
  nodes.test.textContent = t("optionsTesting");
  showTest(t("optionsTestSending"), false);

  const response = await chrome.runtime.sendMessage({
    type: "verba:translate",
    payload: {
      text: "Good tools disappear into the work.",
      source: "en",
      target: settings.targetLanguage,
      engine: "ai",
    },
  });

  nodes.test.disabled = false;
  nodes.test.textContent = t("optionsTest");

  if (response?.ok) {
    showTest(t("optionsTestWorks", [response.result.text, response.result.engineLabel, response.result.elapsed]), false);
  } else {
    showTest(response?.error?.message ?? t("optionsTestRejected"), true);
  }
}

/* ------------------------------------------------------------------ *
 * Memory + status
 * ------------------------------------------------------------------ */

async function refreshMemory() {
  const count = await memoryCount();
  nodes.memoryCount.textContent =
    count === 1 ? t("optionsMemoryCountOne") : t("optionsMemoryCount", [count]);
}

async function checkOnDevice() {
  const response = await chrome.runtime.sendMessage({ type: "verba:bootstrap" });
  if (response?.ok && response.onDevice) {
    nodes.onDeviceDot.classList.add("status-dot--on");
    nodes.onDeviceStatus.textContent = t("optionsOnDeviceYes");
  } else {
    nodes.onDeviceDot.classList.remove("status-dot--on");
    nodes.onDeviceStatus.textContent = t("optionsOnDeviceNo");
  }
}

function syncHoverControls() {
  const enabled = nodes.hover.checked;
  nodes.hoverModifier.disabled = !enabled;
  nodes.hoverMods.classList.toggle("is-disabled", !enabled);
}

function applySettings() {
  renderTargets();
  renderTones();
  renderEngines();
  renderProviders();
  renderGlossary(settings.glossary);

  nodes.floating.checked = settings.showFloatingButton;
  nodes.doubleClick.checked = settings.translateOnDoubleClick;
  nodes.speak.checked = settings.speakOnTranslate;
  nodes.hover.checked = settings.hoverTranslate;
  nodes.hoverModifier.value = settings.hoverModifier;
  nodes.pageMode.value = settings.pageMode;
  nodes.sitesAlways.value = settings.siteRules.always.join("\n");
  nodes.sitesNever.value = settings.siteRules.never.join("\n");
  nodes.rememberHistory.checked = settings.rememberHistory;
  syncHoverControls();
}

async function init() {
  globalThis.VerbaI18n.apply();
  document.documentElement.lang = globalThis.VerbaI18n.lang();
  el("footer-version").textContent = t("optionsFooter", [chrome.runtime.getManifest().version]);
  settings = await loadSettings();
  applySettings();

  nodes.target.addEventListener("change", () => scheduleSave({ targetLanguage: nodes.target.value }, true));
  nodes.tone.addEventListener("change", () => scheduleSave({ tone: nodes.tone.value }, true));

  nodes.floating.addEventListener("change", () => scheduleSave({ showFloatingButton: nodes.floating.checked }, true));
  nodes.doubleClick.addEventListener("change", () =>
    scheduleSave({ translateOnDoubleClick: nodes.doubleClick.checked }, true)
  );
  nodes.speak.addEventListener("change", () => scheduleSave({ speakOnTranslate: nodes.speak.checked }, true));

  nodes.hover.addEventListener("change", () => {
    scheduleSave({ hoverTranslate: nodes.hover.checked }, true);
    syncHoverControls();
  });
  nodes.hoverModifier.addEventListener("change", () =>
    scheduleSave({ hoverModifier: nodes.hoverModifier.value }, true)
  );

  nodes.pageMode.addEventListener("change", () => scheduleSave({ pageMode: nodes.pageMode.value }, true));

  const listLines = (value) => value.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const saveSites = () =>
    scheduleSave({
      siteRules: { always: listLines(nodes.sitesAlways.value), never: listLines(nodes.sitesNever.value) },
    });
  nodes.sitesAlways.addEventListener("input", saveSites);
  nodes.sitesNever.addEventListener("input", saveSites);

  nodes.rememberHistory.addEventListener("change", () =>
    scheduleSave({ rememberHistory: nodes.rememberHistory.checked }, true)
  );

  nodes.openPanel.addEventListener("click", () => chrome.runtime.sendMessage({ type: "verba:open-side-panel" }));

  nodes.glossaryAdd.addEventListener("click", () => {
    if (nodes.glossaryList.children.length >= MAX_GLOSSARY) {
      nodes.glossaryCount.textContent = t("optionsGlossaryLimit", [MAX_GLOSSARY]);
      return;
    }
    const row = glossaryRow();
    nodes.glossaryList.append(row);
    row.querySelector('[data-side="from"]').focus();
  });

  nodes.glossaryExport.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ glossary: settings.glossary }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "verba-glossary.json";
    link.click();
    URL.revokeObjectURL(url);
  });

  nodes.glossaryImport.addEventListener("click", () => nodes.glossaryFile.click());
  nodes.glossaryFile.addEventListener("change", async () => {
    const file = nodes.glossaryFile.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = Array.isArray(parsed) ? parsed : parsed?.glossary;
      const merged = sanitizeGlossary([...(settings.glossary ?? []), ...(Array.isArray(incoming) ? incoming : [])]);
      scheduleSave({ glossary: merged }, true);
      renderGlossary(merged);
      setSaveState(t("optionsImported", [merged.length]));
      setTimeout(() => setSaveState(t("optionsSaved")), 1600);
    } catch {
      setSaveState(t("optionsInvalidGlossary"));
      setTimeout(() => setSaveState(t("optionsSaved")), 2000);
    } finally {
      nodes.glossaryFile.value = "";
    }
  });

  nodes.clearMemory.addEventListener("click", async () => {
    await clearMemory();
    await refreshMemory();
    setSaveState(t("optionsMemoryCleared"));
    setTimeout(() => setSaveState(t("optionsSaved")), 1400);
  });

  // Patches that carry these maps replace them wholesale (that is what makes
  // "Reset settings" clear keys), so a keystroke has to send the whole map.
  nodes.apiKey.addEventListener("input", () => {
    scheduleSave({
      apiKeys: { ...settings.apiKeys, [settings.aiProvider]: nodes.apiKey.value.trim() },
    });
  });
  nodes.model.addEventListener("input", () => {
    scheduleSave({
      aiModels: { ...settings.aiModels, [settings.aiProvider]: nodes.model.value.trim() },
    });
  });

  nodes.reveal.addEventListener("click", () => {
    const hidden = nodes.apiKey.type === "password";
    nodes.apiKey.type = hidden ? "text" : "password";
    nodes.reveal.textContent = hidden ? t("optionsHide") : t("optionsShow");
  });

  nodes.test.addEventListener("click", testConnection);

  nodes.shortcuts.addEventListener("click", () => {
    chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  });

  nodes.diagnostics.addEventListener("click", async () => {
    const chromeVersion = navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? "Chrome unknown";
    const onDevice = nodes.onDeviceDot.classList.contains("status-dot--on") ? "yes" : "no";
    const key = settings.apiKeys?.[settings.aiProvider] ? "set" : "none";
    const report = [
      `Verba ${chrome.runtime.getManifest().version}`,
      `${chromeVersion} on ${navigator.platform}`,
      `engine ${settings.engine} · target ${settings.targetLanguage} · tone ${settings.tone}`,
      `hover ${settings.hoverTranslate ? settings.hoverModifier : "off"} · on-device ${onDevice}`,
      `AI ${settings.aiProvider} key ${key} · glossary ${settings.glossary.length}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(report);
      nodes.diagnostics.textContent = t("optionsCopied");
      setSaveState(t("optionsDiagnosticsCopied"));
    } catch {
      nodes.diagnostics.textContent = t("optionsCopyBlocked");
    }
    setTimeout(() => {
      nodes.diagnostics.textContent = t("optionsDiagnostics");
      setSaveState(t("optionsSaved"));
    }, 1600);
  });

  nodes.reset.addEventListener("click", async () => {
    if (!confirm(t("optionsResetConfirm"))) return;
    settings = await saveSettings(DEFAULT_SETTINGS);
    await clearMemory();
    applySettings();
    await refreshMemory();
    setSaveState(t("optionsSaved"));
  });

  chrome.commands?.getAll?.((commands) => {
    const label = (name, fallback) => {
      const shortcut = commands?.find((command) => command.name === name)?.shortcut;
      return shortcut ? shortcut.replace(/\+/g, " + ") : fallback;
    };
    nodes.shortcut.textContent = label("translate-selection", "Alt + T");
    nodes.shortcutPage.textContent = label("translate-page", "Alt + Shift + T");
    nodes.shortcutPanel.textContent = label("open-panel", "Alt + Shift + V");
  });

  nodes.shortcutHover.textContent =
    settings.hoverModifier === "auto"
      ? /Mac/.test(navigator.platform)
        ? "Option"
        : "Ctrl"
      : settings.hoverModifier === "ctrl"
        ? t("modifierCtrl")
        : settings.hoverModifier === "alt"
          ? t("modifierAlt")
          : settings.hoverModifier === "shift"
            ? t("modifierShift")
            : t("modifierOff");

  await refreshMemory();
  checkOnDevice();
}

init().catch((error) => {
  setSaveState(t("optionsError"));
  console.error("Verba options failed to load", error);
});
