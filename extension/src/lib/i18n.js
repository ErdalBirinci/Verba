/**
 * UI text lookup for every surface.
 *
 * `_locales/<locale>/messages.json` is the only place interface text lives.
 * Pages mark elements with `data-i18n*` attributes and JS calls `t()`; the
 * English bundle keeps the exact strings the interface shipped with, so an
 * English profile sees no change. Loaded as a plain script by the content
 * parts and imported by the extension pages.
 */
(function (global) {
  "use strict";

  function t(key, substitutions) {
    try {
      return global.chrome?.i18n?.getMessage?.(key, substitutions) ?? "";
    } catch {
      return "";
    }
  }

  /* attribute -> how the message is written onto the node */
  const TARGETS = [
    ["data-i18n", (node, text) => (node.textContent = text)],
    ["data-i18n-html", (node, text) => (node.innerHTML = text)],
    ["data-i18n-title", (node, text) => node.setAttribute("title", text)],
    ["data-i18n-placeholder", (node, text) => node.setAttribute("placeholder", text)],
    ["data-i18n-aria-label", (node, text) => node.setAttribute("aria-label", text)],
  ];

  /** Writes every marked message under `root` (a document or a shadow root). */
  function apply(root = global.document) {
    if (!root?.querySelectorAll) return;
    for (const [attribute, write] of TARGETS) {
      for (const node of root.querySelectorAll(`[${attribute}]`)) {
        const message = t(node.getAttribute(attribute));
        // A missing key leaves the authored English in place instead of blanking it.
        if (message) write(node, message);
      }
    }
  }

  /** Primary subtag of the browser UI language, used for `<html lang>`. */
  function lang() {
    return (global.chrome?.i18n?.getUILanguage?.() || "en").split("-")[0];
  }

  global.VerbaI18n = { t, apply, lang };
})(globalThis);
