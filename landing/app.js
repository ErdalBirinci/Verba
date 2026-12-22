(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);

  /* ---------------------------------------------------------------- *
   * Nav state
   * ---------------------------------------------------------------- */

  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 12);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* ---------------------------------------------------------------- *
   * Hero promo film
   * ---------------------------------------------------------------- */

  // The hero clip loops muted. Visitors who ask for less motion get the
  // poster frame until they press play.
  const promo = $("#promo-video");
  if (promo) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      promo.removeAttribute("autoplay");
      promo.pause();
    }

    // Subtitles print in a strip under the picture, because the browser sizes
    // native cues from the clip height and they turn tiny in a small frame.
    // The track stays in hidden mode so the player's CC button can still
    // bring native captions back, for fullscreen; the strip then steps aside.
    const track = promo.textTracks[0];
    const sub = $("#promo-sub");
    const paintSub = () => {
      if (!track || !sub) return;
      if (track.mode === "showing") {
        if (sub.textContent) sub.textContent = "";
        return;
      }
      track.mode = "hidden";
      const cue = track.activeCues && track.activeCues[0];
      const next = cue ? cue.text : "";
      if (sub.textContent !== next) sub.textContent = next;
    };
    if (track) {
      // The markup marks the track as default so it exists for the CC button.
      // Start it hidden and let paintSub print the cues in the strip instead.
      track.mode = "hidden";
      track.addEventListener("cuechange", paintSub);
      promo.addEventListener("timeupdate", paintSub);
      paintSub();
    }
  }

  /* ---------------------------------------------------------------- *
   * Scroll reveal
   * ---------------------------------------------------------------- */

  const revealTargets = document.querySelectorAll("[data-reveal]");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    revealTargets.forEach((target, index) => {
      target.style.transitionDelay = `${Math.min(index % 4, 3) * 45}ms`;
      observer.observe(target);
    });
  } else {
    revealTargets.forEach((target) => target.classList.add("is-visible"));
  }

  /* ---------------------------------------------------------------- *
   * Copy buttons
   * ---------------------------------------------------------------- */

  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy]");
    if (!button) return;
    const value = button.dataset.copy;
    try {
      await navigator.clipboard.writeText(value);
      const original = button.textContent;
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = original), 1400);
    } catch {
      button.textContent = value;
    }
  });

  /* ---------------------------------------------------------------- *
   * Live demo
   * ---------------------------------------------------------------- */

  const input = $("#demo-text");
  const count = $("#demo-count");
  const target = $("#demo-target");
  const go = $("#demo-go");
  const idle = $("#demo-idle");
  const result = $("#demo-result");
  const loading = $("#demo-loading");
  const detected = $("#demo-detected");
  const output = $("#demo-text-out");
  const errorNode = $("#demo-error");
  const copy = $("#demo-copy");
  const examples = $("#demo-examples");

  const LANGUAGE_NAMES = {
    en: "English",
    tr: "Turkish",
    de: "German",
    fr: "French",
    es: "Spanish",
    it: "Italian",
    ar: "Arabic",
    ja: "Japanese",
    ru: "Russian",
    pt: "Portuguese",
    nl: "Dutch",
    pl: "Polish",
    zh: "Chinese",
    ko: "Korean",
    fa: "Persian",
    hi: "Hindi",
    sv: "Swedish",
    el: "Greek",
  };

  let lastTranslation = "";

  // The demo talks to the free API from the visitor's own IP, so it shares the
  // quota the installed extension will use. Cache repeats and cap the session.
  const DEMO_LIMIT = 6;
  const demoMemory = new Map();

  const MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get";
  const FALLBACK_ENDPOINT = "https://translate.googleapis.com/translate_a/single";

  function demoUsed() {
    try {
      return Number(sessionStorage.getItem("verba-demo-calls") || 0);
    } catch {
      return 0;
    }
  }

  function demoRemember(key, value) {
    demoMemory.set(key, value);
    try {
      sessionStorage.setItem("verba-demo-calls", String(demoUsed() + 1));
    } catch {
      /* storage is unavailable in strict privacy modes */
    }
  }

  function decodeEntities(value) {
    return String(value)
      .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
  }

  function baseLanguage(code) {
    return String(code || "").toLowerCase().split("-")[0];
  }

  async function fromMyMemory(text, lang) {
    const url = new URL(MYMEMORY_ENDPOINT);
    url.searchParams.set("q", text);
    url.searchParams.set("langpair", `Autodetect|${lang}`);

    const response = await fetch(url.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`MyMemory returned ${response.status}.`);

    const data = await response.json();
    const status = Number(data?.responseStatus ?? 0);
    if (status && status !== 200) throw new Error(String(data?.responseDetails || "MyMemory refused the request."));

    const translated = data?.responseData?.translatedText;
    if (!translated) throw new Error("MyMemory returned an empty result.");

    return {
      translated: decodeEntities(translated).trim(),
      from: baseLanguage(data?.responseData?.detectedLanguage),
    };
  }

  async function fromGoogle(text, lang) {
    const url = new URL(FALLBACK_ENDPOINT);
    url.searchParams.set("client", "gtx");
    url.searchParams.set("sl", "auto");
    url.searchParams.set("tl", lang);
    url.searchParams.set("dt", "t");
    url.searchParams.set("q", text);

    const response = await fetch(url.toString(), { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`The fallback engine returned ${response.status}.`);

    const data = await response.json();
    const chunks = Array.isArray(data?.[0]) ? data[0] : [];
    const translated = chunks
      .map((chunk) => (Array.isArray(chunk) ? chunk[0] : ""))
      .filter(Boolean)
      .join("")
      .trim();
    if (!translated) throw new Error("The fallback engine returned an empty result.");

    return { translated, from: baseLanguage(data?.[2]) };
  }

  // MyMemory rate-limits per IP and refuses a pair like Turkish → Turkish, so a
  // second engine keeps the demo working when the first one says no.
  async function requestTranslation(text, lang) {
    try {
      return await fromMyMemory(text, lang);
    } catch {
      return fromGoogle(text, lang);
    }
  }

  function updateCount() {
    count.textContent = `${input.value.length} / 500`;
  }

  function setName(code) {
    if (!code) return "";
    const base = String(code).toLowerCase().split("-")[0];
    return LANGUAGE_NAMES[base] ?? String(code).toUpperCase();
  }

  function showState(state) {
    idle.hidden = state !== "idle";
    result.hidden = state !== "result";
    loading.hidden = state !== "loading";
    copy.hidden = state !== "result";
  }

  function showTranslation({ translated, from }) {
    const targetName = target.options[target.selectedIndex].text;
    const sourceName = setName(from);
    const already = from && from === baseLanguage(target.value);

    lastTranslation = translated;
    output.textContent = translated;
    output.dir = target.value === "ar" || target.value === "fa" ? "rtl" : "auto";
    detected.textContent = already ? `Already ${targetName}` : sourceName ? `${sourceName} → ${targetName}` : targetName;
    errorNode.textContent = already ? `That is already ${targetName}. Pick another language to see a translation.` : "";
    errorNode.hidden = !already;
    showState("result");
  }

  async function translate() {
    const text = input.value.trim();
    if (!text || go.disabled) return;

    const cacheKey = `${target.value}|${text}`;
    const cachedHit = demoMemory.get(cacheKey);
    if (cachedHit) {
      showTranslation(cachedHit);
      return;
    }

    if (demoUsed() >= DEMO_LIMIT) {
      detected.textContent = "";
      output.textContent = "";
      errorNode.textContent =
        "This demo has used its free lookups for this session. The extension has no such limit — install Verba for unlimited use.";
      errorNode.hidden = false;
      showState("result");
      return;
    }

    go.disabled = true;
    go.textContent = "Translating…";
    errorNode.hidden = true;
    showState("loading");

    try {
      const hit = await requestTranslation(text, target.value);
      demoRemember(cacheKey, hit);
      showTranslation(hit);
    } catch {
      detected.textContent = "";
      output.textContent = "";
      errorNode.textContent =
        "Neither translation service answered just now. Check your connection and try again in a moment.";
      errorNode.hidden = false;
      showState("result");
    } finally {
      go.disabled = false;
      go.innerHTML =
        'Translate <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13"/><path d="m13 6 6 6-6 6"/></svg>';
    }
  }

  input.addEventListener("input", updateCount);
  go.addEventListener("click", translate);

  input.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      translate();
    }
  });

  target.addEventListener("change", () => {
    if (!result.hidden && lastTranslation) translate();
  });

  examples.addEventListener("click", (event) => {
    const chip = event.target.closest("button[data-text]");
    if (!chip) return;
    input.value = chip.dataset.text;
    updateCount();
    translate();
  });

  copy.addEventListener("click", async () => {
    if (!lastTranslation) return;
    try {
      await navigator.clipboard.writeText(lastTranslation);
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1400);
    } catch {
      copy.textContent = "Blocked";
    }
  });

  updateCount();
})();
