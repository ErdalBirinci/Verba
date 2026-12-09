/**
 * Verba content script — entry point.
 *
 * Loaded last, after base.js and the page, hover and card parts. Wires the
 * document-level listeners and the extension messages, then hands each event
 * to the part that owns it. The manifest and every scripting.executeScript
 * call list these files in this order; there is no build step.
 */
(() => {
  "use strict";

  const V = globalThis.Verba;
  if (!V || V.booted) return;
  V.booted = true;

  const { state } = V;
  const card = V.card;
  const hover = V.hover;
  const page = V.page;

  const CARD_MESSAGE = "verba:open-card";
  const PAGE_MESSAGE = "verba:translate-page";

  document.addEventListener(
    "mousedown",
    (event) => {
      if (!state.host?.contains?.(event.target)) {
        card.hidePill();
        hover.hide();
      }
    },
    true
  );

  document.addEventListener(
    "scroll",
    () => {
      card.hidePill();
      hover.hide();
    },
    { capture: true, passive: true }
  );
  window.addEventListener("resize", () => {
    card.hidePill();
    if (state.visible && state.anchor) card.reposition();
  });

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        card.hidePill();
        card.close();
      }
    },
    true
  );

  document.addEventListener("dblclick", () => {
    if (!state.settings?.translateOnDoubleClick) return;
    window.setTimeout(() => {
      const found = card.currentSelection();
      if (found) card.open(found.text);
    }, 10);
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === CARD_MESSAGE) {
      card.open(message.text ?? "");
      sendResponse?.({ ok: true });
      return undefined;
    }
    if (message?.type === PAGE_MESSAGE) {
      page.translatePage();
      sendResponse?.({ ok: true });
    }
    return undefined;
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes.settings?.newValue) {
      state.settings = { ...(state.settings ?? {}), ...changes.settings.newValue };
      if (state.settings.showFloatingButton === false) card.hidePill();
      hover.hide();
    }
  });
})();
