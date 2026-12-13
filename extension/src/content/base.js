/**
 * Verba content script — shared context.
 *
 * Loaded first, ahead of the page, hover and card parts. Holds the state and
 * messaging helpers the parts share, the stylesheet and the shadow-root shell.
 * Each part keeps its own constants and registers its listener wiring in
 * `Verba.mounts`, so the markup stays in one place and the parts stay apart.
 */
(() => {
  "use strict";

  const V = (globalThis.Verba = globalThis.Verba || {});
  if (V.booted) return;

  const { apply: applyMessages } = globalThis.VerbaI18n;

  const HOST_ID = "verba-extension-root";
  const MAX_SELECTION = 3000;

  const state = {
    host: null,
    shadow: null,
    pill: null,
    card: null,
    settings: null,
    languages: [],
    engines: [],
    auto: { code: "auto", name: "Detect language" },
    bootstrapPromise: null,
    selection: "",
    anchor: null,
    lastResult: null,
    visible: false,
    hoverNode: null,
    hoverWord: "",
    hoverTimer: null,
    hoverActive: false,
    hoverRequest: 0,
    hoverTipShown: false,
    onDevice: false,
    selectionAnchor: null,
    selectionRange: null,
    page: {
      running: false,
      aborted: false,
      originals: new Map(),
      blocks: new Map(),
      inline: new Map(),
      added: new Map(),
      segments: [],
      index: 0,
      followed: 0,
      switchCode: "",
      truncated: false,
      hideTimer: null,
      observer: null,
      followTimer: null,
    },
  };

  /* ---------------------------------------------------------------- *
   * Messaging
   * ---------------------------------------------------------------- */

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response ?? null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function bootstrap() {
    if (!state.bootstrapPromise) {
      state.bootstrapPromise = send({ type: "verba:bootstrap" }).then((response) => {
        if (response?.ok) {
          state.settings = response.settings;
          state.languages = response.languages ?? [];
          state.engines = response.engines ?? [];
          state.auto = response.auto ?? state.auto;
          state.onDevice = Boolean(response.onDevice);
        }
        return response;
      });
    }
    return state.bootstrapPromise;
  }

  /* ---------------------------------------------------------------- *
   * Styles
   * ---------------------------------------------------------------- */

  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .verba-layer {
      position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", Inter, system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    button { font-family: inherit; }

    .verba-pill {
      position: fixed; pointer-events: auto; display: inline-flex; align-items: center; gap: 7px;
      height: 34px; padding: 0 13px 0 10px; border-radius: 999px; cursor: pointer;
      border: 1px solid rgba(168, 139, 250, 0.42);
      background: linear-gradient(180deg, rgba(31, 28, 45, 0.98), rgba(14, 13, 22, 0.98));
      color: #f4f1ff; font-size: 12.5px; font-weight: 600; letter-spacing: 0.01em;
      box-shadow: 0 10px 30px -8px rgba(0, 0, 0, 0.65), 0 0 24px -12px rgba(168, 139, 250, 0.9);
      animation: verba-pop 140ms ease-out;
      white-space: nowrap;
    }
    .verba-pill:hover { border-color: rgba(196, 181, 253, 0.8); }
    .verba-pill .pill-mark {
      display: inline-flex; align-items: center; justify-content: center;
      width: 18px; height: 18px; border-radius: 6px; font-size: 13px; line-height: 1;
      background: linear-gradient(135deg, #818cf8, #c084fc 55%, #22d3ee);
      color: #0b0a12; font-weight: 800;
    }

    .verba-card {
      position: fixed; pointer-events: auto; width: 380px; max-width: calc(100vw - 28px);
      max-height: min(72vh, 540px); display: flex; flex-direction: column; overflow: hidden;
      border-radius: 18px; border: 1px solid rgba(255, 255, 255, 0.1);
      background: linear-gradient(180deg, #14121f 0%, #0b0a12 62%);
      color: #ecebf6; font-size: 13px; line-height: 1.55;
      box-shadow: 0 28px 80px -18px rgba(0, 0, 0, 0.9), 0 0 0 1px rgba(168, 139, 250, 0.08);
      animation: verba-rise 160ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .verba-card::before {
      content: ""; position: absolute; inset: 0 0 auto 0; height: 2px;
      background: linear-gradient(90deg, #818cf8, #c084fc 48%, #22d3ee);
    }
    .verba-card__head {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px 12px 10px 14px; border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    }
    .verba-brand { display: flex; align-items: center; gap: 8px; font-weight: 650; font-size: 13px; letter-spacing: 0.01em; }
    .verba-brand__mark {
      display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px;
      border-radius: 7px; font-size: 14px; font-weight: 800; color: #0b0a12;
      background: linear-gradient(135deg, #818cf8, #c084fc 55%, #22d3ee);
    }
    .verba-head__actions { display: flex; align-items: center; gap: 6px; }
    .verba-select {
      appearance: none; max-width: 138px; height: 28px; padding: 0 24px 0 9px; cursor: pointer;
      border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(255, 255, 255, 0.05)
        url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M2.5 4.5 6 8l3.5-3.5' fill='none' stroke='%23a5a1bd' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/></svg>")
        no-repeat right 7px center / 12px 12px;
      color: #ecebf6; font-size: 11.5px; font-weight: 600;
    }
    .verba-select:hover { border-color: rgba(196, 181, 253, 0.5); }
    .verba-icon-btn {
      display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
      border-radius: 8px; border: 1px solid transparent; background: transparent; color: #a5a1bd;
      cursor: pointer; font-size: 14px;
    }
    .verba-icon-btn:hover { background: rgba(255, 255, 255, 0.06); color: #ecebf6; }

    .verba-body { padding: 12px 14px 10px; overflow-y: auto; overscroll-behavior: contain; }
    .verba-body::-webkit-scrollbar { width: 8px; }
    .verba-body::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.14); border-radius: 4px; }
    .verba-kicker {
      display: flex; align-items: center; gap: 7px; margin: 0 0 5px;
      font-size: 10px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: #7d79a0;
    }
    .verba-source {
      margin: 0 0 13px; color: #b9b5cf; font-size: 12px; line-height: 1.5;
      max-height: 4.6em; overflow: hidden; overflow-wrap: anywhere;
    }
    .verba-source--expanded { max-height: none; }
    .verba-divider { height: 1px; margin: 0 0 12px; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.14), transparent); }
    .verba-result {
      margin: 0; color: #f7f6ff; font-size: 15px; line-height: 1.6; overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .verba-result[dir="rtl"] { text-align: right; }
    .verba-empty { margin: 0; color: #8d89a8; font-size: 12.5px; }
    .verba-error {
      margin: 0; padding: 9px 11px; border-radius: 10px; font-size: 12px;
      color: #ffd9e0; background: rgba(244, 63, 94, 0.12); border: 1px solid rgba(244, 63, 94, 0.28);
    }
    .verba-error + .verba-error-action { margin-top: 9px; }

    .verba-skeleton { display: grid; gap: 8px; padding: 3px 0; }
    .verba-skeleton i {
      display: block; height: 10px; border-radius: 5px;
      background: linear-gradient(90deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.06));
      background-size: 220% 100%; animation: verba-shimmer 1.15s linear infinite;
    }
    .verba-skeleton i:nth-child(2) { width: 86%; }
    .verba-skeleton i:nth-child(3) { width: 54%; }

    /* The meta line and the action row share a 380 px card. When the buttons
       cannot sit beside the meta, the row drops under it on its own line
       instead of squeezing the meta into a two-word column. */
    .verba-foot {
      display: flex; align-items: center; flex-wrap: wrap; gap: 10px;
      padding: 9px 12px 10px 14px; border-top: 1px solid rgba(255, 255, 255, 0.07);
      background: rgba(255, 255, 255, 0.02);
    }
    .verba-meta {
      min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: 10.5px; color: #726e92; letter-spacing: 0.01em; font-variant-numeric: tabular-nums;
    }
    .verba-actions {
      margin-left: auto; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap;
      gap: 4px; row-gap: 6px;
    }
    .verba-action {
      height: 26px; padding: 0 9px; border-radius: 7px; cursor: pointer;
      border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 255, 255, 0.04);
      color: #d7d3ea; font-size: 11px; font-weight: 600;
    }
    .verba-action:hover { background: rgba(255, 255, 255, 0.09); border-color: rgba(196, 181, 253, 0.4); color: #fff; }
    .verba-action--primary {
      border-color: transparent; color: #0b0a12;
      background: linear-gradient(135deg, #a5b4fc, #d8b4fe 55%, #7dd3fc);
    }
    .verba-action--primary:hover { filter: brightness(1.06); color: #0b0a12; }
    .verba-hint { margin: 8px 0 0; font-size: 10.5px; color: #6f6b8c; }

    .verba-hover {
      position: fixed; pointer-events: none; max-width: min(300px, calc(100vw - 20px)); min-width: 110px;
      padding: 9px 11px; border-radius: 11px; border: 1px solid rgba(196, 181, 253, 0.34);
      background: linear-gradient(180deg, rgba(24, 21, 38, 0.98), rgba(10, 9, 16, 0.98));
      box-shadow: 0 18px 44px -16px rgba(0, 0, 0, 0.85); color: #f4f1ff;
      font-size: 13px; line-height: 1.4;
    }
    .verba-hover__word {
      display: block; margin-bottom: 3px; color: #8d88ab; font-size: 9.5px; font-weight: 700;
      letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .verba-hover__text { display: block; font-weight: 500; overflow-wrap: anywhere; }
    .verba-hover__meta { display: block; margin-top: 4px; color: #6f6a8c; font-size: 9px; }
    .verba-hover.is-loading .verba-hover__text::after { content: "…"; }

    .verba-page {
      position: fixed; top: 14px; right: 14px; pointer-events: auto; z-index: 2;
      display: flex; align-items: center; gap: 9px; max-width: calc(100vw - 28px);
      padding: 9px 10px 9px 12px; border-radius: 12px; border: 1px solid rgba(196, 181, 253, 0.28);
      background: linear-gradient(180deg, rgba(24, 21, 38, 0.98), rgba(10, 9, 16, 0.98));
      box-shadow: 0 20px 50px -18px rgba(0, 0, 0, 0.85); color: #ecebf6; font-size: 11.5px; font-weight: 500;
      line-height: 1.3;
    }
    .verba-page__dot {
      width: 7px; height: 7px; border-radius: 50%; flex: none;
      background: #34d399; box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.16);
    }
    .verba-page[data-mode="running"] .verba-page__dot {
      background: #c084fc; box-shadow: 0 0 0 3px rgba(192, 132, 252, 0.18);
      animation: verba-pulse 1.2s ease-in-out infinite;
    }
    .verba-page__text { white-space: nowrap; }
    .verba-page__count { color: #8d88ab; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .verba-page[data-mode="paused"] { max-width: min(430px, calc(100vw - 28px)); }
    .verba-page[data-mode="paused"] .verba-page__text { white-space: normal; }
    .verba-page[data-mode="paused"] .verba-page__dot {
      background: #fbbf24; box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.18);
    }
    .verba-page[data-mode="error"] { max-width: min(430px, calc(100vw - 28px)); }
    .verba-page[data-mode="error"] .verba-page__text { white-space: normal; }
    .verba-page[data-mode="error"] .verba-page__dot {
      background: #f87171; box-shadow: 0 0 0 3px rgba(248, 113, 113, 0.18);
    }
    .verba-page__actions { display: flex; gap: 4px; margin-left: 4px; }
    .verba-page button {
      height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.05); color: #d7d3ea; font-size: 10.5px; font-weight: 600; cursor: pointer;
    }
    .verba-page button:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
    .verba-page button[data-action="page-switch"],
    .verba-page button[data-action="page-continue"] {
      border-color: rgba(196, 181, 253, 0.45); background: rgba(168, 85, 247, 0.2); color: #f4f0ff;
    }

    .verba-tip {
      position: fixed; right: 18px; bottom: 18px; pointer-events: auto; z-index: 2;
      display: flex; align-items: center; gap: 10px; max-width: min(360px, calc(100vw - 36px));
      padding: 11px 10px 11px 14px; border-radius: 12px; border: 1px solid rgba(196, 181, 253, 0.3);
      background: linear-gradient(180deg, rgba(24, 21, 38, 0.98), rgba(10, 9, 16, 0.98));
      box-shadow: 0 20px 50px -18px rgba(0, 0, 0, 0.85); color: #ecebf6;
      font-size: 11.5px; font-weight: 500; line-height: 1.35;
    }
    .verba-tip kbd {
      font-family: inherit; font-size: 10px; padding: 1px 4px; border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.06);
    }
    .verba-tip button {
      height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.05); color: #d7d3ea; font-size: 10.5px; font-weight: 600;
      cursor: pointer; flex: none;
    }
    .verba-tip button:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }

    .verba-result--streaming::after {
      content: "▍"; margin-left: 2px; color: #c084fc; animation: verba-blink 1s steps(2) infinite;
    }

    @keyframes verba-blink { 50% { opacity: 0; } }
    @keyframes verba-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
    @keyframes verba-pop { from { opacity: 0; transform: translateY(4px) scale(0.96); } to { opacity: 1; transform: none; } }
    @keyframes verba-rise { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: none; } }
    @keyframes verba-shimmer { from { background-position: 120% 0; } to { background-position: -120% 0; } }
    @media (prefers-reduced-motion: reduce) {
      .verba-pill, .verba-card, .verba-skeleton i { animation: none; }
    }
  `;

  /* ---------------------------------------------------------------- *
   * DOM
   * ---------------------------------------------------------------- */

  function ensureRoot() {
    if (state.host) return;

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-verba", "ui");
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;";

    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = CSS;

    const layer = document.createElement("div");
    layer.className = "verba-layer";
    layer.innerHTML = `
      <button class="verba-pill" type="button" hidden aria-label="Translate selection with Verba" data-i18n-aria-label="pillAria">
        <span class="pill-mark" aria-hidden="true">›</span><span data-i18n="pillTranslate">Translate</span>
      </button>
      <section class="verba-card" role="dialog" aria-label="Verba translation" data-i18n-aria-label="cardAria" hidden>
        <div class="verba-card__head">
          <div class="verba-brand"><span class="verba-brand__mark" aria-hidden="true">›</span><span>Verba</span></div>
          <div class="verba-head__actions">
            <select class="verba-select" data-role="target" aria-label="Translate into" data-i18n-aria-label="cardTargetAria"></select>
            <button class="verba-icon-btn" type="button" data-action="close" aria-label="Close" data-i18n-aria-label="cardClose">✕</button>
          </div>
        </div>
        <div class="verba-body">
          <p class="verba-kicker" data-i18n="cardSelected">Selected text</p>
          <p class="verba-source" data-role="source"></p>
          <div class="verba-divider"></div>
          <p class="verba-kicker"><span data-role="engine" data-i18n="engineAutoLabel">Auto</span><span data-role="detected"></span></p>
          <div class="verba-output" data-role="output"></div>
        </div>
        <div class="verba-foot">
          <span class="verba-meta" data-role="meta"></span>
          <div class="verba-actions">
            <button class="verba-action" type="button" data-action="replace-selection" hidden data-i18n="cardReplaceSelection">Replace selection</button>
            <button class="verba-action" type="button" data-action="replace" hidden data-i18n="cardReplaceParagraph">Replace paragraph</button>
            <button class="verba-action" type="button" data-action="copy" data-i18n="cardCopy">Copy</button>
            <button class="verba-action" type="button" data-action="speak" data-i18n="cardListen">Listen</button>
            <button class="verba-action" type="button" data-action="settings" data-i18n="cardSettings">Settings</button>
          </div>
        </div>
      </section>
      <div class="verba-hover" hidden>
        <span class="verba-hover__word"></span>
        <span class="verba-hover__text"></span>
        <span class="verba-hover__meta"></span>
      </div>
      <div class="verba-page" hidden data-mode="running">
        <span class="verba-page__dot" aria-hidden="true"></span>
        <span class="verba-page__text"></span>
        <span class="verba-page__count"></span>
        <div class="verba-page__actions">
          <button type="button" data-action="page-switch" hidden>Use Free API</button>
          <button type="button" data-action="page-continue" hidden data-i18n="pageContinue">Continue</button>
          <button type="button" data-action="page-stop" data-i18n="pageStop">Stop</button>
          <button type="button" data-action="page-restore" data-i18n="pageRestore">Restore</button>
          <button type="button" data-action="page-close" aria-label="Close" data-i18n-aria-label="cardClose">✕</button>
        </div>
      </div>
      <div class="verba-tip" hidden>
        <span data-i18n-html="tipText">Hold <kbd>Ctrl</kbd> and point at any word to translate it — no selection needed.</span>
        <button type="button" data-action="tip-close" data-i18n="tipClose">Got it</button>
      </div>
    `;

    shadow.append(style, layer);
    document.documentElement.appendChild(host);

    state.host = host;
    state.shadow = shadow;
    state.pill = shadow.querySelector(".verba-pill");
    state.card = shadow.querySelector(".verba-card");

    state.hoverNode = shadow.querySelector(".verba-hover");
    // Each part now attaches the listeners for the markup it owns.
    for (const mount of V.mounts) mount();
    // Strings marked in the markup now take the reader's locale.
    applyMessages(shadow);
  }

  Object.assign(V, {
    state,
    send,
    bootstrap,
    ensureRoot,
    mounts: [],
    HOST_ID,
    MAX_SELECTION,
  });
})();
