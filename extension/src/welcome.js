import { LANGUAGES } from "./lib/languages.js";
import { loadSettings, saveSettings } from "./lib/settings.js";
import "./lib/i18n.js";

const t = globalThis.VerbaI18n.t;
const el = (id) => document.getElementById(id);
const target = el("target");
const hover = el("hover");
const modifier = el("hover-modifier");

// The site the store listing points at, so the two can never disagree again.
const PRIVACY_URL = "https://erdalbirinci.github.io/Verba/privacy.html";

function syncModifierState() {
  modifier.disabled = !hover.checked;
}

async function init() {
  globalThis.VerbaI18n.apply();
  document.documentElement.lang = globalThis.VerbaI18n.lang();
  // The footer holds a link, so it is written here where the version goes in.
    document.querySelector(".welcome__meta").innerHTML = t("welcomeMeta", [chrome.runtime.getManifest().version]);



  const settings = await loadSettings();

  for (const language of [...LANGUAGES].sort((a, b) => a.name.localeCompare(b.name))) {
    target.append(new Option(`${language.name} · ${language.native}`, language.code));
  }

  target.value = settings.targetLanguage;
  hover.checked = settings.hoverTranslate;
  modifier.value = settings.hoverModifier === "off" ? "auto" : settings.hoverModifier;
  syncModifierState();
  el("privacy").href = PRIVACY_URL;
}

target.addEventListener("change", () => saveSettings({ targetLanguage: target.value }));

hover.addEventListener("change", () => {
  syncModifierState();
  saveSettings({ hoverTranslate: hover.checked });
});

modifier.addEventListener("change", () => saveSettings({ hoverModifier: modifier.value }));

el("open-options").addEventListener("click", () => chrome.runtime.openOptionsPage());
el("close").addEventListener("click", () => window.close());

init().catch((error) => console.error("Verba welcome page failed to load", error));
