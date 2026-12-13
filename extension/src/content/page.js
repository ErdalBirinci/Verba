/**
 * Verba content script — whole-page translation.
 *
 * Replace and bilingual modes, the progress bar, in-place paragraph and
 * selection replacement, engine switching, restore, site rules and following
 * new content in endless feeds (with a per-page budget).
 */
(() => {
  "use strict";

  const V = globalThis.Verba;
  if (!V || V.booted) return;
  const { state, send, bootstrap, ensureRoot, HOST_ID, MAX_SELECTION } = V;
  const { t } = globalThis.VerbaI18n;

  // A long article holds several hundred text nodes. The first pass takes the
  // whole page; these two numbers are only a guard against a runaway document,
  // and the bar says so and offers Continue when they are reached.
  const PAGE_MAX_SEGMENTS = 400;
  const PAGE_MAX_CHARS = 24000;
  // The AI engine translates a page in batches of this many blocks per request.
  const PAGE_BATCH_SIZE = 8;
  // Infinite feeds keep rendering text forever, so following stops after this
  // many extra blocks per page translation and offers to continue.
  const FOLLOW_BUDGET = 240;
  // These errors repeat for every block (missing key, rejected key, quota),
  // so page mode stops at the first one instead of burning the whole budget.
  // A language pair the on-device model cannot do is not here: it belongs to
  // one block, and stopping the run would leave the rest of the page as it was.
  const PAGE_FATAL_CODES = new Set([
    "missing-key",
    "auth",
    "quota",
    "rate-limit",
    "ondevice-unavailable",
    "ondevice-source",
  ]);
  const BILINGUAL_SELECTOR = "p, li, h1, h2, h3, h4, h5, h6, blockquote, dd, dt, figcaption, td, th";
  const BILINGUAL_CSS = `
    .verba-bilingual {
      margin: 2px 0 10px; padding: 6px 10px; border-left: 2px solid rgba(168, 85, 247, 0.55);
      border-radius: 6px; background: rgba(168, 85, 247, 0.06); color: inherit;
      font: inherit; line-height: inherit; opacity: 0.94;
    }
  `;
  const PAGE_SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "OPTION",
    "CODE",
    "PRE",
    "KBD",
    "SAMP",
    "SVG",
    "CANVAS",
    "IFRAME",
    "VIDEO",
    "AUDIO",
    "MATH",
    "OBJECT",
    "EMBED",
  ]);

  // Menus, sidebars and footers come before the article in document order, so
  // without this the block budget is spent on navigation and the body is left
  // untranslated.
  const PAGE_CHROME =
    'nav, aside, footer, [role="navigation"], [role="complementary"], [role="contentinfo"], [role="banner"], [role="menu"]';

  /** The page's text: <main>, then a lone <article>, else the whole body. */
  function pageRoot() {
    const main = document.querySelector('main, [role="main"]');
    if (main) return main;
    const articles = document.querySelectorAll("article");
    return articles.length === 1 ? articles[0] : document.body;
  }

  function isChrome(element) {
    if (element.closest(PAGE_CHROME)) return true;
    // A <header> outside any sectioning content is the site masthead; one
    // inside an article holds the title and stays translatable.
    const header = element.closest("header");
    return Boolean(header) && !header.closest("article, main, section, [role='main']");
  }

  /* ---------------------------------------------------------------- *
   * Whole page translation
   * ---------------------------------------------------------------- */

  function setPageBar({ visible, text = "", count = "", mode = "running" }) {
    const bar = state.shadow?.querySelector(".verba-page");
    if (!bar) return;
    if (!visible) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.dataset.mode = mode;
    bar.querySelector(".verba-page__text").textContent = text;
    bar.querySelector(".verba-page__count").textContent = count;
    bar.querySelector('[data-action="page-stop"]').hidden = mode !== "running";
    bar.querySelector('[data-action="page-restore"]').hidden =
      mode === "running" ||
      (state.page.originals.size === 0 &&
        state.page.blocks.size === 0 &&
        state.page.inline.size === 0 &&
        state.page.added.size === 0);
    bar.querySelector('[data-action="page-continue"]').hidden = mode !== "paused";
    const swap = bar.querySelector('[data-action="page-switch"]');
    swap.hidden = mode !== "error" || !state.page.switchCode;
    if (state.page.switchCode) swap.textContent = t("pageSwitchEngine", [engineLabelFor(state.page.switchCode)]);
  }

  /**
   * One unit per block, not per text node.
   *
   * A paragraph that carries links or emphasis is split into many text nodes.
   * Translating each one on its own turns the sentence into word salad, so the
   * nodes of one block travel together in one request and the translation is
   * written back into the block. Every node keeps its own original, which is
   * what Restore puts back.
   */
  // A paragraph longer than this is handed over in parts, so one huge block
  // cannot pass the engine's per-request limit and be skipped.
  const SEGMENT_MAX_CHARS = 2000;
  // A block shorter than this holds a number, a label or a stray mark, not a
  // sentence worth a request.
  const BLOCK_MIN_CHARS = 4;

  function collectPageSegments(maxSegments = PAGE_MAX_SEGMENTS, maxChars = PAGE_MAX_CHARS) {
    const blocked = `#${HOST_ID},[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"],[translate="no"],.notranslate,[data-verba-translation]`;
    const segments = [];
    const blockLengths = new Map();
    let chars = 0;

    const walker = document.createTreeWalker(pageRoot(), NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const raw = node.nodeValue ?? "";
        if (!raw.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent || !parent.isConnected) return NodeFilter.FILTER_REJECT;
        if (PAGE_SKIP_TAGS.has(parent.tagName) || parent.isContentEditable) return NodeFilter.FILTER_REJECT;
        if (parent.closest(blocked) || isChrome(parent)) return NodeFilter.FILTER_REJECT;
        if (state.host?.contains?.(node)) return NodeFilter.FILTER_REJECT;
        const style = window.getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden") return NodeFilter.FILTER_REJECT;
        // The block is the unit. A short piece (" of ", ", ") belongs to its
        // paragraph, but a block with nothing to translate is skipped whole:
        // a rejected piece would otherwise stay behind in the translation.
        const block = parent.closest(BILINGUAL_SELECTOR) ?? parent;
        let length = blockLengths.get(block);
        if (length === undefined) {
          length = (block.textContent ?? "").replace(/\s+/g, " ").trim().length;
          blockLengths.set(block, length);
        }
        if (length < BLOCK_MIN_CHARS) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue ?? "";
      const text = raw.replace(/\s+/g, " ").trim();
      if (!text) continue;

      const element = blockOf(node);
      const last = segments[segments.length - 1];
      if (last && element && last.element === element && last.text.length + text.length <= SEGMENT_MAX_CHARS) {
        // Same block, next inline piece: one sentence, one request.
        last.nodes.push(node);
        last.raws.push(raw);
        last.text = `${last.text} ${text}`.trim();
      } else {
        segments.push({ element, nodes: [node], raws: [raw], text });
      }

      chars += text.length;
      if (segments.length >= maxSegments || chars >= maxChars) break;
    }

    return segments;
  }

  /** The block a text node belongs to: its nearest paragraph-like ancestor. */
  function blockOf(node) {
    const parent = node.parentElement;
    if (!parent) return null;
    return parent.closest(BILINGUAL_SELECTOR) ?? parent;
  }

  /** Whole blocks, innermost first, for the side-by-side reading mode. */
  function collectPageBlocks(maxBlocks = PAGE_MAX_SEGMENTS, maxChars = PAGE_MAX_CHARS) {
    const blocks = [];
    let chars = 0;

    for (const element of pageRoot().querySelectorAll(BILINGUAL_SELECTOR)) {
      if (state.host?.contains?.(element) || isChrome(element)) continue;
      if (element.closest(`[data-verba-translation],#${HOST_ID},[contenteditable=""],[contenteditable="true"],[translate="no"],.notranslate`)) {
        continue;
      }
      if (element.closest("script, style, noscript, textarea, input, select, code, pre, svg, canvas, iframe")) continue;
      if (element.querySelector(BILINGUAL_SELECTOR)) continue;

      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text.length < 4) continue;
      const style = window.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;

      blocks.push({ element, text });
      chars += text.length;
      if (blocks.length >= maxBlocks || chars >= maxChars) break;
    }

    return blocks;
  }

  function ensurePageStyle() {
    if (document.getElementById("verba-bilingual-style")) return;
    const style = document.createElement("style");
    style.id = "verba-bilingual-style";
    style.textContent = BILINGUAL_CSS;
    document.documentElement.appendChild(style);
  }

  function addBilingual(unit, text) {
    if (!unit.element.isConnected || state.page.added.has(unit.element)) return;
    ensurePageStyle();
    const note = document.createElement("div");
    note.className = "verba-bilingual";
    note.dataset.verbaTranslation = "";
    note.dir = "auto";
    note.textContent = text;
    unit.element.insertAdjacentElement("afterend", note);
    state.page.added.set(unit.element, note);
  }

  function blockFor(node) {
    if (!node) return null;
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    if (!element || state.host?.contains?.(element)) return null;

    const tight = element.closest?.("p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, dd, dt, figcaption");
    if (tight) return tight;

    let div = element.closest?.("div");
    while (div && (div.textContent ?? "").trim().length > MAX_SELECTION) {
      div = div.parentElement?.closest?.("div") ?? null;
    }
    return div;
  }

  /** The stored selection, when it sits entirely inside one text node. */
  function inlineRange() {
    const range = state.selectionRange;
    if (!range || range.collapsed) return null;
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE || node !== range.endContainer) return null;
    if (!node.isConnected || state.page.originals.size || state.page.added.size) return null;
    return range;
  }

  async function replaceSelection() {
    const range = inlineRange();
    if (!range) return;
    const node = range.startContainer;
    const start = range.startOffset;
    const end = range.endOffset;
    const selected = node.nodeValue.slice(start, end).trim();
    if (selected.length < 2) return;

    const target = state.card.querySelector('[data-role="target"]').value || state.settings?.targetLanguage || "tr";
    const response = await send({
      type: "verba:translate",
      payload: { text: selected, source: "auto", target, engine: state.settings?.engine },
    });
    if (!response?.ok) {
      V.card.renderError(response?.error);
      return;
    }

    if (!state.page.inline.has(node)) state.page.inline.set(node, node.nodeValue);
    node.nodeValue = node.nodeValue.slice(0, start) + response.result.text + node.nodeValue.slice(end);
    V.card.close();
    setPageBar({ visible: true, text: t("pageSelectionInPlace"), mode: "done" });
    window.clearTimeout(state.page.hideTimer);
    state.page.hideTimer = window.setTimeout(() => setPageBar({ visible: false }), 9000);
  }

  async function replaceParagraph() {
    const block = blockFor(state.selectionAnchor) || blockFor(window.getSelection()?.anchorNode);
    const text = (block?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!block || !text) return;
    if (state.page.originals.size) {
      // Page translations replace text nodes; a block edit now would strand
      // their originals and leave the page half-restorable.
      V.card.renderError({ message: t("pageReplaceBlocked"), code: "page-active" });
      return;
    }
    if (text.length > MAX_SELECTION) {
      V.card.renderError({ message: t("pageTooLong"), code: "too-long" });
      return;
    }

    const target = state.card.querySelector('[data-role="target"]').value || state.settings?.targetLanguage || "tr";
    const response = await send({
      type: "verba:translate",
      payload: { text, source: "auto", target, engine: state.settings?.engine },
    });

    if (!response?.ok) {
      V.card.renderError(response?.error);
      return;
    }

    if (!state.page.blocks.has(block)) state.page.blocks.set(block, block.textContent);
    block.textContent = response.result.text;
    V.card.close();
    setPageBar({ visible: true, text: t("pageParagraphInPlace"), mode: "done" });
    window.clearTimeout(state.page.hideTimer);
    state.page.hideTimer = window.setTimeout(() => setPageBar({ visible: false }), 9000);
  }

  function pageErrorAdvice(code) {
    if (code === "missing-key") return t("pageErrorMissingKey");
    if (code === "auth") return t("pageErrorAuth");
    if (code === "quota") return t("pageErrorQuota");
    if (code === "rate-limit") return t("pageErrorRateLimit");
    return t("pageErrorOnDevice");
  }

  async function translatePage() {
    ensureRoot();
    await bootstrap();

    if (state.page.running) {
      state.page.aborted = true;
      return;
    }
    // Either kind of pending change (page text nodes or an inline paragraph)
    // means the next press restores, matching the bar's Restore button.
    if (state.page.originals.size || state.page.blocks.size || state.page.inline.size || state.page.added.size) {
      restorePage();
      return;
    }

    const bilingual = state.settings?.pageMode === "bilingual";
    const units = bilingual ? collectPageBlocks() : collectPageSegments();
    if (!units.length) {
      setPageBar({ visible: true, text: t("pageNoText"), mode: "done" });
      window.clearTimeout(state.page.hideTimer);
      state.page.hideTimer = window.setTimeout(() => setPageBar({ visible: false }), 3500);
      return;
    }

    // More text than one pass takes: the bar offers Continue instead of
    // claiming the page is done with half of it left in the original language.
    // A pass that stayed under both budgets reached the end of the page, so
    // there is no second walk over the whole document just to count.
    const covered = units.reduce((sum, unit) => sum + unit.text.length, 0);
    const capped = units.length >= PAGE_MAX_SEGMENTS || covered >= PAGE_MAX_CHARS;

    state.page.running = true;
    state.page.aborted = false;
    state.page.segments = units;
    state.page.index = 0;
    state.page.followed = 0;
    state.page.switchCode = "";
    state.page.truncated = capped;

    const finished = await runPageQueue(units, bilingual ? addBilingual : applySegment);
    if (!finished || state.page.aborted) return;
    if (state.page.truncated) showPageMore();
    else startFollowing();
  }

  /** "There is more on this page": the rest waits for one more press. */
  function showPageMore() {
    stopFollowing();
    window.clearTimeout(state.page.hideTimer);
    setPageBar({ visible: true, text: t("pageMoreBlocks", [String(state.page.index)]), mode: "paused" });
  }

  /** Translates the blocks the first pass did not reach. */
  async function continuePage() {
    if (state.page.running) return;
    const bilingual = state.settings?.pageMode === "bilingual";
    const taken = bilingual ? state.page.added : state.page.originals;
    const fresh = (bilingual
      ? collectPageBlocks(PAGE_MAX_SEGMENTS, PAGE_MAX_CHARS)
      : collectPageSegments(PAGE_MAX_SEGMENTS, PAGE_MAX_CHARS)
    ).filter((unit) => !taken.has(bilingual ? unit.element : unit.nodes[0]));

    if (!fresh.length) {
      state.page.truncated = false;
      setPageBar({ visible: true, text: t("pageDone"), mode: "done" });
      window.clearTimeout(state.page.hideTimer);
      state.page.hideTimer = window.setTimeout(() => setPageBar({ visible: false }), 9000);
      return;
    }

    state.page.truncated = fresh.length >= PAGE_MAX_SEGMENTS;
    state.page.running = true;
    state.page.aborted = false;
    state.page.index = 0;
    state.page.segments = fresh;

    const finished = await runPageQueue(fresh, bilingual ? addBilingual : applySegment);
    if (!finished || state.page.aborted) return;
    if (state.page.truncated) showPageMore();
    else startFollowing();
  }

  function pageEngine() {
    return state.settings?.engine || "auto";
  }

  function engineLabelFor(code) {
    return state.engines.find((item) => item.id === code)?.label ?? t("engineFreeApiLabel");
  }

  function switchTargetFor(code) {
    if (code === "quota") return state.onDevice ? "ondevice" : "ai";
    return "mymemory";
  }

  function applySegment(segment, text) {
    const leading = segment.raws[0].match(/^\s*/)?.[0] ?? "";
    const trailing = segment.raws[segment.raws.length - 1].match(/\s*$/)?.[0] ?? "";

    segment.nodes.forEach((node, index) => {
      if (!state.page.originals.has(node)) state.page.originals.set(node, segment.raws[index]);
    });

    // The translation goes into a text node the block owns, never into a link
    // or a bold run: a paragraph that starts with a link would otherwise become
    // one long link, styled and clickable as a whole.
    const home = homeTextNode(segment.element);
    if (home) {
      if (!state.page.originals.has(home)) state.page.originals.set(home, home.nodeValue ?? "");
      home.nodeValue = `${leading}${text}${trailing}`;
    }

    for (const node of segment.nodes) {
      if (node !== home) node.nodeValue = "";
    }
  }

  /** A text node that is a direct child of the block, made when it has none. */
  function homeTextNode(block) {
    if (!block) return null;
    for (const child of block.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) return child;
    }
    const created = document.createTextNode("");
    block.insertBefore(created, block.firstChild);
    return created;
  }

  function pageFatal(response) {
    if (!response || response.ok || !PAGE_FATAL_CODES.has(response.error?.code)) return null;
    return response.error;
  }

  /** One batch request for the AI engine; one request per block otherwise. */
  async function translateChunk(chunk, target, engine) {
    if (chunk.length > 1 && engine === "ai") {
      const response = await send({
        type: "verba:translate-batch",
        payload: { items: chunk.map((segment) => segment.text), source: "auto", target, engine },
      });
      const error = pageFatal(response);
      if (error) return { error };

      const items = response?.ok && Array.isArray(response.result?.items) ? response.result.items : [];
      if (items.length === chunk.length) return { texts: items.map((item) => item?.text ?? "") };
      // The model drifted from the numbering; retry this chunk block by block.
    }

    const texts = [];
    for (const segment of chunk) {
      if (state.page.aborted) break;
      const response = await send({
        type: "verba:translate",
        payload: { text: segment.text, source: "auto", target, engine },
      });
      const error = pageFatal(response);
      if (error) return { error };
      texts.push(response?.ok ? response.result?.text ?? "" : "");
    }
    return { texts };
  }

  async function runPageQueue(units, apply) {
    const target = state.settings?.targetLanguage || "tr";
    const engine = pageEngine();
    const chunkSize = engine === "ai" ? PAGE_BATCH_SIZE : 1;
    let failed = 0;
    let fatal = null;

    setPageBar({
      visible: true,
      text: t("pageTranslating"),
      count: `${state.page.index} / ${units.length}`,
      mode: "running",
    });

    while (state.page.index < units.length && !state.page.aborted) {
      const chunk = units.slice(state.page.index, state.page.index + chunkSize);
      const { texts, error } = await translateChunk(chunk, target, engine);
      if (error) {
        fatal = error;
        break;
      }
      if (state.page.aborted) break;

      chunk.forEach((unit, index) => {
        const text = texts[index];
        if (text) apply(unit, text);
        else failed += 1;
      });

      state.page.index += chunk.length;
      setPageBar({
        visible: true,
        text: t("pageTranslating"),
        count: `${state.page.index} / ${units.length}`,
        mode: "running",
      });

      if (chunkSize === 1) await new Promise((resolve) => window.setTimeout(resolve, 60));
    }

    state.page.running = false;

    if (fatal) {
      const next = switchTargetFor(fatal.code);
      state.page.switchCode = next === engine ? "" : next;
      setPageBar({
        visible: true,
        text: pageErrorAdvice(fatal.code),
        count: `${state.page.index} / ${units.length}`,
        mode: "error",
      });
      return false;
    }

    const summary = state.page.aborted
      ? t("pageStopped", [state.page.originals.size])
      : failed
        ? t("pageDoneSkipped", [failed])
        : t("pageDone");
    setPageBar({ visible: true, text: summary, mode: "done" });
    window.clearTimeout(state.page.hideTimer);
    state.page.hideTimer = window.setTimeout(() => setPageBar({ visible: false }), 9000);
    return true;
  }

  /* ---------------------------------------------------------------- *
   * New content (infinite feeds, client-rendered pages)
   * ---------------------------------------------------------------- */

  function stopFollowing() {
    state.page.observer?.disconnect();
    state.page.observer = null;
    if (state.page.followTimer) {
      window.clearTimeout(state.page.followTimer);
      state.page.followTimer = null;
    }
  }

  function startFollowing() {
    if (state.page.observer) return;
    state.page.observer = new MutationObserver(() => {
      if (state.page.followTimer) return;
      state.page.followTimer = window.setTimeout(() => {
        state.page.followTimer = null;
        followNewContent();
      }, 900);
    });
    state.page.observer.observe(document.body, { childList: true, subtree: true });
  }

  function followBudgetLeft() {
    return Math.max(0, FOLLOW_BUDGET - state.page.followed);
  }

  /** Stops watching the page and leaves the continue option on the bar. */
  function pauseFollowing() {
    stopFollowing();
    window.clearTimeout(state.page.hideTimer);
    setPageBar({
      visible: true,
      text: t("pagePaused", [state.page.followed, FOLLOW_BUDGET]),
      mode: "paused",
    });
  }

  function resumeFollowing() {
    if (state.page.running || state.page.observer) return;
    state.page.followed = 0;
    setPageBar({ visible: false });
    startFollowing();
    followNewContent();
  }

  async function followNewContent() {
    if (state.page.running || !state.page.observer) return;
    const left = followBudgetLeft();
    if (!left) {
      pauseFollowing();
      return;
    }

    const target = state.settings?.targetLanguage || "tr";
    const engine = pageEngine();
    const bilingual = state.settings?.pageMode === "bilingual";

    const fresh = bilingual
      ? collectPageBlocks(200, 20000).filter((unit) => !state.page.added.has(unit.element))
      : collectPageSegments(200, 20000).filter((segment) => !state.page.originals.has(segment.nodes[0]));
    const batch = fresh.slice(0, Math.min(PAGE_BATCH_SIZE * 2, left));
    if (!batch.length) return;

    const { texts } = await translateChunk(batch, target, engine);
    // Restored or paused while the request was in flight: leave the page alone.
    if (!state.page.observer) return;

    batch.forEach((unit, index) => {
      const text = texts?.[index];
      if (!text) return;
      if (bilingual) addBilingual(unit, text);
      else applySegment(unit, text);
    });

    // Skipped blocks count too: a budget counting only successes would let a
    // failing engine keep trying on every mutation.
    state.page.followed += batch.length;
    if (!followBudgetLeft()) pauseFollowing();
  }

  /** Switches engine and continues with the blocks that were not translated yet. */
  async function switchPageEngine() {
    const code = state.page.switchCode;
    if (!code || state.page.running) return;
    state.page.switchCode = "";
    state.page.running = true;
    state.page.aborted = false;
    state.settings = { ...(state.settings ?? {}), engine: code };
    send({ type: "verba:save-settings", patch: { engine: code } });
    state.page.followed = 0;
    const bilingual = state.settings?.pageMode === "bilingual";
    const finished = await runPageQueue(state.page.segments, bilingual ? addBilingual : applySegment);
    if (finished && !state.page.aborted) startFollowing();
  }

  function restorePage() {
    state.page.aborted = true;
    state.page.running = false;
    stopFollowing();
    for (const [node, original] of state.page.originals) {
      if (node.isConnected) node.nodeValue = original;
    }
    for (const [node, original] of state.page.inline) {
      if (node.isConnected) node.nodeValue = original;
    }
    for (const [element, original] of state.page.blocks) {
      if (element.isConnected) element.textContent = original;
    }
    for (const note of state.page.added.values()) note.remove();
    document.getElementById("verba-bilingual-style")?.remove();
    state.page.originals.clear();
    state.page.blocks.clear();
    state.page.inline.clear();
    state.page.added.clear();
    state.page.segments = [];
    state.page.index = 0;
    state.page.followed = 0;
    state.page.switchCode = "";
    state.page.truncated = false;
    setPageBar({ visible: true, text: t("pageRestored"), mode: "done" });
    window.clearTimeout(state.page.hideTimer);
    state.page.hideTimer = window.setTimeout(() => setPageBar({ visible: false }), 3000);
  }

  function hostMatches(rules) {
    const host = location.hostname.replace(/^www\./, "");
    return (rules ?? []).some((rule) => host === rule || host.endsWith(`.${rule}`));
  }

  bootstrap().then(() => {
    const rules = state.settings?.siteRules;
    if (!rules || hostMatches(rules.never)) return;
    if (!hostMatches(rules.always)) return;
    window.setTimeout(() => {
      if (!state.page.running && !state.page.originals.size && !state.page.added.size) translatePage();
    }, 700);
  });

  function mountPageBar() {
    const pageBar = state.shadow.querySelector(".verba-page");
    pageBar.querySelector('[data-action="page-stop"]').addEventListener("click", () => {
      state.page.aborted = true;
    });
    pageBar.querySelector('[data-action="page-restore"]').addEventListener("click", () => restorePage());
    pageBar.querySelector('[data-action="page-close"]').addEventListener("click", () => setPageBar({ visible: false }));
    pageBar.querySelector('[data-action="page-switch"]').addEventListener("click", () => switchPageEngine());
    pageBar.querySelector('[data-action="page-continue"]').addEventListener("click", () => {
      // A page that stopped on the block budget continues where it stopped; a
      // feed that stopped on its own budget keeps following new content.
      if (state.page.truncated) continuePage();
      else resumeFollowing();
    });
  }

  V.page = { translatePage, blockFor, inlineRange, replaceSelection, replaceParagraph };
  V.mounts.push(mountPageBar);
})();
