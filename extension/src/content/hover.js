/**
 * Verba content script — hover to translate.
 *
 * Modifier detection, the word under the pointer, the hover bubble and the
 * one-time nudge that tells readers the feature exists.
 */
(() => {
  "use strict";

  const V = globalThis.Verba;
  if (!V || V.booted) return;
  const { state, send, bootstrap, ensureRoot } = V;
  const { t } = globalThis.VerbaI18n;

  const HOVER_DELAY = 320;
  const hoverCache = new Map();

  /* ---------------------------------------------------------------- *
   * Hover to translate
   * ---------------------------------------------------------------- */

  function resolveHoverModifier() {
    if (state.settings?.hoverTranslate === false) return null;
    const mode = state.settings?.hoverModifier ?? "auto";
    if (mode === "off") return null;
    if (mode === "auto") return /Mac|iPhone|iPad/.test(navigator.platform) ? "alt" : "ctrl";
    return mode;
  }

  function hoverHeld(event) {
    const mode = resolveHoverModifier();
    if (!mode) return false;
    if (mode === "alt") return Boolean(event.altKey);
    if (mode === "shift") return Boolean(event.shiftKey);
    return Boolean(event.ctrlKey || event.metaKey);
  }

  function wordAtPoint(x, y) {
    if (typeof document.caretRangeFromPoint !== "function") return null;
    const caret = document.caretRangeFromPoint(x, y);
    const node = caret?.startContainer;
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    if (state.host?.contains?.(node)) return null;

    const content = node.nodeValue ?? "";
    const offset = Math.min(caret.startOffset ?? 0, content.length);
    const isWord = (char) => char !== undefined && /[\p{L}\p{N}'’_-]/u.test(char);

    let start = offset;
    let end = offset;
    if (!isWord(content[start])) {
      if (!isWord(content[start - 1])) return null;
      start = offset - 1;
      end = offset;
    }
    while (start > 0 && isWord(content[start - 1])) start -= 1;
    while (end < content.length && isWord(content[end])) end += 1;

    const word = content.slice(start, end).replace(/^['’_-]+|['’_-]+$/g, "");
    if (word.length < 2 || word.length > 40) return null;
    if (!/\p{L}/u.test(word)) return null;
    return word;
  }

  function showHover(x, y, word) {
    const node = state.hoverNode;
    if (!node) return;
    node.hidden = false;
    node.classList.add("is-loading");
    node.querySelector(".verba-hover__word").textContent = word;
    node.querySelector(".verba-hover__text").textContent = t("cardTranslating");
    node.querySelector(".verba-hover__meta").textContent = "";

    const width = Math.min(300, window.innerWidth - 16);
    const left = Math.min(Math.max(8, x + 14), window.innerWidth - width - 8);
    const height = 64;
    let top = y + 20;
    if (top + height > window.innerHeight - 8) top = Math.max(8, y - height - 14);
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }

  function applyHoverText(text, label, cached) {
    const node = state.hoverNode;
    if (!node || node.hidden) return;
    node.classList.remove("is-loading");
    node.querySelector(".verba-hover__text").textContent = text;
    node.querySelector(".verba-hover__meta").textContent = label
      ? `${label}${cached ? ` · ${t("cardCached")}` : ""}`
      : "";
  }

  function hideHover() {
    if (!state.hoverNode) return;
    state.hoverNode.hidden = true;
    state.hoverWord = "";
    state.hoverRequest += 1;
  }

  async function runHover(x, y) {
    if (!state.hoverActive) return;
    ensureRoot();
    const word = wordAtPoint(x, y);
    if (!word) {
      hideHover();
      return;
    }
    if (word === state.hoverWord && state.hoverNode && !state.hoverNode.hidden) return;

    await bootstrap();
    const target = state.settings?.targetLanguage || "tr";
    const cacheKey = `${target}|${word}`;
    const requestId = ++state.hoverRequest;
    state.hoverWord = word;
    showHover(x, y, word);

    if (hoverCache.has(cacheKey)) {
      const cached = hoverCache.get(cacheKey);
      if (requestId === state.hoverRequest) applyHoverText(cached.text, cached.label, true);
      return;
    }

    const response = await send({
      type: "verba:translate",
      payload: { text: word, source: "auto", target, engine: state.settings?.engine },
    });

    if (requestId !== state.hoverRequest) return;
    if (!response?.ok) {
      hideHover();
      return;
    }
    hoverCache.set(cacheKey, { text: response.result.text, label: response.result.engineLabel });
    if (hoverCache.size > 200) hoverCache.delete(hoverCache.keys().next().value);
    applyHoverText(response.result.text, response.result.engineLabel, false);
  }

  document.addEventListener(
    "mousemove",
    (event) => {
      if (event.buttons !== 0) return;
      if (!hoverHeld(event)) return;
      if (state.host?.contains?.(event.target)) return;
      state.hoverActive = true;
      const { clientX: x, clientY: y } = event;
      window.clearTimeout(state.hoverTimer);
      state.hoverTimer = window.setTimeout(() => runHover(x, y), HOVER_DELAY);
    },
    { passive: true }
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (hoverHeld(event)) {
        state.hoverActive = true;
        return;
      }
      if (["Escape", "Shift", "Control", "Alt", "Meta"].includes(event.key)) {
        state.hoverActive = false;
        hideHover();
      }
    },
    true
  );

  document.addEventListener(
    "keyup",
    (event) => {
      if (hoverHeld(event)) return;
      state.hoverActive = false;
      hideHover();
    },
    true
  );

  document.addEventListener("mouseleave", hideHover);

  /** One-time nudge: hover exists, but nothing on the page advertises it. */
  async function maybeShowHoverTip() {
    if (state.hoverTipShown) return;
    state.hoverTipShown = true;
    if (state.settings?.hoverTranslate === false || state.settings?.hoverModifier === "off") return;

    try {
      const stored = await chrome.storage.local.get("hoverTipSeen");
      if (stored?.hoverTipSeen) return;
      chrome.storage.local.set({ hoverTipSeen: true });
    } catch {
      return;
    }

    const tip = state.shadow?.querySelector(".verba-tip");
    if (!tip) return;
    tip.hidden = false;
    window.setTimeout(() => {
      tip.hidden = true;
    }, 9000);
  }

  function mountTip() {
    state.shadow.querySelector('[data-action="tip-close"]').addEventListener("click", () => {
      const tip = state.shadow.querySelector(".verba-tip");
      if (tip) tip.hidden = true;
    });
  }

  V.hover = { hide: hideHover, maybeShowHoverTip };
  V.mounts.push(mountTip);
})();
