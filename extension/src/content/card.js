/**
 * Verba content script — selection pill and result card.
 *
 * The pill and card markup lives in base.js; this part owns capturing the
 * selection, the card's translate/stream flow and its action buttons.
 */
(() => {
  "use strict";

  const V = globalThis.Verba;
  if (!V || V.booted) return;
  const { state, send, bootstrap, ensureRoot, MAX_SELECTION } = V;
  const { t } = globalThis.VerbaI18n;

  /* ---------------------------------------------------------------- *
   * Selection + pill
   * ---------------------------------------------------------------- */

  function currentSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const text = selection.toString().replace(/\s+/g, " ").trim();
    if (!text) return null;
    const range = selection.getRangeAt(0);
    const rects = range.getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return null;
    return { text, rect };
  }

  function showPill(rect) {
    ensureRoot();
    const button = state.pill;
    button.hidden = false;
    const width = 118;
    const height = 34;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 8);
    button.style.left = `${Math.round(left)}px`;
    button.style.top = `${Math.round(top)}px`;
  }

  function hidePill() {
    if (state.pill) state.pill.hidden = true;
  }

  function handleSelectionEvent() {
    bootstrap().then((response) => {
      if (response?.ok && state.settings?.showFloatingButton === false) {
        hidePill();
        return;
      }
      const found = currentSelection();
      if (!found || found.text.length > MAX_SELECTION || found.text.length < 2) {
        hidePill();
        return;
      }
      state.selection = found.text;
      state.anchor = found.rect;
      showPill(found.rect);
    });
  }

  document.addEventListener(
    "mouseup",
    (event) => {
      if (state.host?.contains?.(event.target)) return;
      window.setTimeout(handleSelectionEvent, 10);
    },
    true
  );

  /* ---------------------------------------------------------------- *
   * Card
   * ---------------------------------------------------------------- */

  function populateTarget(selected) {
    const select = state.card.querySelector('[data-role="target"]');
    if (!select.options.length) {
      for (const language of state.languages) {
        const option = document.createElement("option");
        option.value = language.code;
        option.textContent = `${language.name} · ${language.native}`;
        select.append(option);
      }
    }
    const wanted = selected || state.settings?.targetLanguage || "tr";
    if ([...select.options].some((option) => option.value === wanted)) select.value = wanted;
  }

  function placeCard(rect) {
    const card = state.card;
    const width = Math.min(380, window.innerWidth - 28);
    const margin = 14;
    const height = Math.min(card.offsetHeight || 260, window.innerHeight * 0.72);

    let left = Math.min(Math.max(margin, (rect?.left ?? window.innerWidth - width - margin)), window.innerWidth - width - margin);
    let top = (rect?.bottom ?? 80) + 12;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, (rect?.top ?? 200) - height - 12);
    }

    card.style.width = `${width}px`;
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  function openCard(text) {
    ensureRoot();
    const selection = window.getSelection();
    state.selectionAnchor = selection && selection.rangeCount ? selection.getRangeAt(0).startContainer : null;
    state.selectionRange = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    bootstrap().then(() => {
      populateTarget();
      hidePill();

      const sourceNode = state.card.querySelector('[data-role="source"]');
      const source = (text || "").replace(/\s+/g, " ").trim();
      state.selection = source;
      sourceNode.textContent = source || t("cardNoSelection");
      sourceNode.classList.remove("verba-source--expanded");
      state.card.querySelector('[data-action="replace"]').hidden =
        !V.page.blockFor(state.selectionAnchor) || state.page.originals.size > 0;
      state.card.querySelector('[data-action="replace-selection"]').hidden = !V.page.inlineRange();

      state.card.hidden = false;
      state.visible = true;
      placeCard(state.anchor);
      requestAnimationFrame(() => placeCard(state.anchor));

      if (source) {
        translate({});
      } else {
        renderEmpty();
      }
    });
  }

  function closeCard() {
    if (!state.card) return;
    state.card.hidden = true;
    state.visible = false;
  }

  function setOutput(node) {
    const output = state.card.querySelector('[data-role="output"]');
    output.replaceChildren(node);
    requestAnimationFrame(() => placeCard(state.anchor));
  }

  function renderEmpty() {
    const p = document.createElement("p");
    p.className = "verba-empty";
    p.textContent = t("cardEmpty");
    setOutput(p);
    state.card.querySelector('[data-role="meta"]').textContent = "";
  }

  function renderLoading(engine) {
    const wrap = document.createElement("div");
    wrap.className = "verba-skeleton";
    wrap.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
    setOutput(wrap);
    state.card.querySelector('[data-role="engine"]').textContent = engine || t("cardTranslating");
    state.card.querySelector('[data-role="detected"]').textContent = "";
    state.card.querySelector('[data-role="meta"]').textContent = t("cardWorking");
  }

  function renderError(error) {
    const p = document.createElement("p");
    p.className = "verba-error";
    p.textContent = error?.message ?? t("errorGeneric");
    const fragment = document.createDocumentFragment();
    fragment.append(p);

    if (["ondevice-unavailable", "ondevice-source", "ondevice-unsupported", "quota", "missing-key"].includes(error?.code)) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "verba-action";
      retry.dataset.retry = "mymemory";
      retry.textContent = t("cardUseFreeApi");
      retry.style.marginTop = "9px";
      fragment.append(retry);
    }

    setOutput(fragment);
    state.card.querySelector('[data-role="meta"]').textContent = "";
    state.card.querySelector('[data-role="engine"]').textContent = t("cardNotTranslated");
  }

  function renderResult(result) {
    state.lastResult = result;

    const p = document.createElement("p");
    p.className = "verba-result";
    p.id = "verba-result-text";
    p.dir = "auto";
    p.textContent = result.text;
    setOutput(p);

    const sourceNode = state.card.querySelector('[data-role="source"]');
    sourceNode.title = sourceNode.textContent;

    state.card.querySelector('[data-role="engine"]').textContent = result.engineLabel ?? t("engineAutoLabel");
    // The engines hand the text back untouched when it already is in the target
    // language; say so instead of labelling it as a translation.
    const sameLanguage = Boolean(result.detected) && result.detected === result.target;
    const detected = sameLanguage
      ? ` · ${t("cardMetaSameLanguage")}`
      : result.detected
        ? ` · ${t("cardMetaFrom", [result.detected])}`
        : "";
    state.card.querySelector('[data-role="detected"]').textContent = detected;

    const meta = [result.engineLabel ?? t("engineAutoLabel")];
    if (result.cached) meta.push(t("cardCached"));
    else if (typeof result.elapsed === "number") meta.push(`${result.elapsed} ms`);
    if (result.fellBackFrom === "ondevice") meta.push(t("cardOnDeviceUnavailable"));
    state.card.querySelector('[data-role="meta"]').textContent = meta.join(" · ");

    if (!result.cached && state.settings?.speakOnTranslate) speak(result.text, result.target);
    V.hover.maybeShowHoverTip();
  }

  /* ---------------------------------------------------------------- *
   * Actions
   * ---------------------------------------------------------------- */

  let activeTranslate = 0;

  async function translate({ engine, target } = {}) {
    const text = state.selection;
    if (!text) {
      renderEmpty();
      return;
    }

    await bootstrap();
    const requestId = ++activeTranslate;

    const payload = {
      text,
      source: "auto",
      target: target || state.card.querySelector('[data-role="target"]').value,
      engine: engine || undefined,
    };

    const activeEngine = engine ?? state.settings?.engine ?? "auto";
    const loadingLabel =
      activeEngine === "auto"
        ? t("engineAutoLabel")
        : state.engines.find((item) => item.id === activeEngine)?.label ?? t("cardTranslating");
    renderLoading(loadingLabel);

    let accumulated = "";
    try {
      const result = await globalThis.VerbaStream.requestTranslateStream(
        payload,
        (delta) => {
          if (requestId !== activeTranslate) return;
          accumulated += delta;
          renderStreaming(accumulated, loadingLabel);
        },
        (status) => {
          if (requestId !== activeTranslate || status?.stage !== "downloading") return;
          const percent = globalThis.VerbaStream.downloadPercent(status);
          state.card.querySelector('[data-role="engine"]').textContent = t("engineOnDeviceLabel");
          state.card.querySelector('[data-role="meta"]').textContent = t("cardDownloading", [percent]);
        }
      );
      if (requestId !== activeTranslate) return;
      renderResult(result);
      return;
    } catch (error) {
      if (error?.code !== "port") {
        if (requestId !== activeTranslate) return;
        renderError(error);
        return;
      }
    }

    // The port failed before any text arrived: fall back to one-shot messaging.
    const response = await send({ type: "verba:translate", payload });
    if (requestId !== activeTranslate) return;
    if (!response?.ok) {
      renderError(response?.error);
      return;
    }
    renderResult(response.result);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
      document.body.append(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        /* clipboard access is blocked on this page */
      }
      area.remove();
    }
    const button = state.card.querySelector('[data-action="copy"]');
    const original = button.textContent;
    button.textContent = t("cardCopied");
    window.setTimeout(() => {
      button.textContent = original;
    }, 1200);
  }

  function speak(text, lang) {
    try {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      if (lang) utterance.lang = lang;
      utterance.rate = 0.98;
      window.speechSynthesis.speak(utterance);
    } catch {
      /* speech synthesis is unavailable */
    }
  }

  function renderStreaming(text, label = t("engineAiLabel")) {
    let node = state.card.querySelector(".verba-result--streaming");
    if (!node) {
      node = document.createElement("p");
      node.className = "verba-result verba-result--streaming";
      node.dir = "auto";
      setOutput(node);
    }
    node.textContent = text;
    state.card.querySelector('[data-role="engine"]').textContent = label;
    state.card.querySelector('[data-role="detected"]').textContent = "";
    state.card.querySelector('[data-role="meta"]').textContent = t("cardStreaming");
  }

  function mountCard() {
    state.pill.addEventListener("mousedown", (event) => event.preventDefault());
    state.pill.addEventListener("click", () => {
      hidePill();
      openCard(state.selection || currentSelection()?.text || "");
    });

    state.card.querySelector('[data-action="close"]').addEventListener("click", closeCard);
    state.card.querySelector('[data-action="copy"]').addEventListener("click", () => {
      if (state.lastResult?.text) copyText(state.lastResult.text);
    });
    state.card.querySelector('[data-action="speak"]').addEventListener("click", () => {
      if (state.lastResult?.text) speak(state.lastResult.text, state.lastResult.target);
    });
    state.card.querySelector('[data-action="settings"]').addEventListener("click", () => {
      send({ type: "verba:open-options" });
    });
    state.card.querySelector('[data-action="replace"]').addEventListener("click", () => V.page.replaceParagraph());
    state.card.querySelector('[data-action="replace-selection"]').addEventListener("click", () => V.page.replaceSelection());
    state.card.querySelector('[data-role="target"]').addEventListener("change", (event) => {
      translate({ target: event.target.value, engine: state.lastResult?.engine });
    });
    state.card.addEventListener("click", (event) => {
      const retry = event.target.closest?.("[data-retry]");
      if (retry) translate({ engine: retry.dataset.retry });
      // A long selection is clamped to four lines; one click shows all of it.
      const source = event.target.closest?.('[data-role="source"]');
      if (source) source.classList.toggle("verba-source--expanded");
    });
  }

  V.card = {
    open: openCard,
    close: closeCard,
    hidePill,
    currentSelection,
    renderError,
    reposition: () => placeCard(state.anchor),
  };
  V.mounts.push(mountCard);
})();
