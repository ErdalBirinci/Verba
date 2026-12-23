// Verba launch film — deterministic timeline renderer.
// tools/film.mjs opens this page at 1920×1080 and calls window.__seek(t) for each frame.

const W = 1920, H = 1080;
const $ = (id) => document.getElementById(id);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const prog = (t, a, b) => clamp01((t - a) / (b - a));
const lerp = (a, b, p) => a + (b - a) * p;
const eOut = (p) => 1 - (1 - p) ** 3;
const eIn = (p) => p ** 3;
const eInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const eOutExpo = (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p));
const eOutBack = (p) => { const c = 1.35; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };
const pulse = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * ((t - a) / (b - a))));
const win = (t, a, b, dI = 0.45, dO = 0.45) =>
  Math.min(eOut(prog(t, a, a + dI)), 1 - eInOut(prog(t, b - dO, b)));

/* ---------------------------------------------------------------- *
 * Text and element helpers
 * ---------------------------------------------------------------- */

function rise(li, t, start, dur = 0.65) {
  const p = eOut(prog(t, start, start + dur));
  li.style.transform = `translateY(${(1 - p) * 112}%)`;
  li.style.opacity = String(clamp01(p * 2.4));
  li.style.filter = p < 0.999 ? `blur(${(1 - p) * 10}px)` : "none";
}

function riseOut(li, t, start, dur = 0.42) {
  const p = eIn(prog(t, start, start + dur));
  li.style.transform = `translateY(${-p * 112}%)`;
  li.style.opacity = String(1 - p);
  li.style.filter = p > 0.001 ? `blur(${p * 8}px)` : "none";
}

function fadeUp(el, t, start, dur = 0.6, dist = 26) {
  const p = eOut(prog(t, start, start + dur));
  el.style.opacity = String(p);
  el.style.transform = `translateY(${(1 - p) * dist}px)`;
  el.style.filter = p < 0.999 ? `blur(${(1 - p) * 7}px)` : "none";
}

function place(el, x, y, o = {}) {
  const s = o.s ?? 1, rx = o.rx ?? 0, ry = o.ry ?? 0, rz = o.rz ?? 0;
  const blur = o.blur ?? 0, bright = o.bright ?? 1, sat = o.sat ?? 1;
  el.style.transform = `translate3d(${x}px,${y}px,0) perspective(1900px) rotateX(${rx}deg) rotateY(${ry}deg) rotate(${rz}deg) scale(${s})`;
  el.style.opacity = String(clamp01(o.o ?? 1));
  const f = [];
  if (blur > 0.02) f.push(`blur(${blur}px)`);
  if (Math.abs(bright - 1) > 0.005) f.push(`brightness(${bright})`);
  if (Math.abs(sat - 1) > 0.005) f.push(`saturate(${sat})`);
  el.style.filter = f.length ? f.join(" ") : "none";
  el._px = x;
  el._py = y;
}

/* Real screenshots: pan and zoom inside a fixed viewport. */
const shotInfo = new Map();
function shotInfoOf(el) {
  if (shotInfo.has(el)) return shotInfo.get(el);
  const img = el.querySelector("img");
  const srcW = +(el.dataset.srcw || 1280), srcH = +(el.dataset.srch || 800);
  let crop = { x: 0, y: 0, w: srcW, h: srcH };
  if (el.dataset.crop) {
    const [x, y, w, h] = el.dataset.crop.split(",").map(Number);
    crop = { x, y, w, h };
  }
  const info = {
    el, img, srcW, srcH, crop,
    vw: parseFloat(el.style.width), vh: parseFloat(el.style.height),
    s: 1, left: 0, top: 0, zoom: 1,
    fx: crop.x + crop.w / 2, fy: crop.y + crop.h / 2,
  };
  shotInfo.set(el, info);
  return info;
}

function setShot(el, zoom = 1, fx, fy) {
  const i = shotInfoOf(el);
  if (fx !== undefined) i.fx = fx;
  if (fy !== undefined) i.fy = fy;
  i.zoom = zoom;
  const kb = Math.max(i.vw / i.crop.w, i.vh / i.crop.h);
  const s = kb * zoom;
  const w = i.srcW * s, h = i.srcH * s;
  let left = i.vw / 2 - i.fx * s;
  let top = i.vh / 2 - i.fy * s;
  left = w >= i.vw ? Math.min(0, Math.max(i.vw - w, left)) : (i.vw - w) / 2;
  top = h >= i.vh ? Math.min(0, Math.max(i.vh - h, top)) : (i.vh - h) / 2;
  i.img.style.width = w + "px";
  i.img.style.height = h + "px";
  i.img.style.left = left + "px";
  i.img.style.top = top + "px";
  i.s = s;
  i.left = left;
  i.top = top;
  return i;
}

/** Viewport-space point of a source pixel, using the last place() and setShot() state. */
function shotPoint(el, sx, sy) {
  const i = shotInfoOf(el);
  return { x: (el._px || 0) + i.left + sx * i.s, y: (el._py || 0) + i.top + sy * i.s, s: i.s };
}

function buildLetters(el, text) {
  el.innerHTML = [...text].map((ch) => `<span class="lt">${ch}</span>`).join("");
  return [...el.querySelectorAll(".lt")];
}

/* ---------------------------------------------------------------- *
 * Canvas: particles, sprites, grain
 * ---------------------------------------------------------------- */

const fx = $("fx").getContext("2d");
function makeSprite(rgb) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.35, `rgba(${rgb},.45)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}
const sprites = {
  cyan: makeSprite("103,232,249"),
  violet: makeSprite("167,139,250"),
  white: makeSprite("245,242,252"),
  purple: makeSprite("192,132,252"),
};
let seed = 20261223;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const particles = Array.from({ length: 86 }, () => ({
  x: rnd() * W, y: rnd() * H, r: 1.8 + rnd() * 7.5, sp: 5 + rnd() * 16, ph: rnd() * Math.PI * 2,
  drift: (rnd() - 0.5) * 24, a: 0.22 + rnd() * 0.5,
  col: rnd() < 0.42 ? "cyan" : rnd() < 0.76 ? "violet" : "white",
}));

function drawParticles(t, cfg) {
  fx.clearRect(0, 0, W, H);
  if (cfg.alpha <= 0.002) return;
  for (const p of particles) {
    let x = (((p.x + Math.sin(t * 0.35 + p.ph) * 40 * cfg.speed + t * p.drift) % W) + W) % W;
    let y = (((p.y - t * p.sp * cfg.speed) % H) + H) % H;
    let size = p.r * 2;
    let a = p.a * cfg.alpha;
    const cv = clamp01(cfg.converge || 0);
    if (cv > 0) {
      const k = eIn(cv);
      x = lerp(x, 960, k);
      y = lerp(y, 540, k);
      size = p.r * (1.6 + 2.0 * Math.sin(Math.PI * cv));
      a = Math.min(1, a * 1.7);
    }
    fx.globalAlpha = clamp01(a);
    fx.drawImage(sprites[p.col], x - size, y - size, size * 2, size * 2);
  }
  fx.globalAlpha = 1;
}

/* Film grain: one static noise tile, very faint. */
{
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  const g = c.getContext("2d");
  const img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 90 + Math.floor(rnd() * 140);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  $("grain").style.backgroundImage = `url(${c.toDataURL("image/png")})`;
}

/* Orbit palette: [x, y, scale, opacity] for the violet, cyan, white and purple orbs. */
const PAL = [
  [0, "#04050c", [1000, 200, 0.9, 0.4], [400, 850, 1.0, 0.36], [1600, 900, 0.8, 0.24], [900, 300, 0.8, 0.2]],
  [3.5, "#050713", [1320, 160, 1.05, 0.56], [520, 860, 1.1, 0.5], [1620, 900, 0.95, 0.4], [960, 280, 0.9, 0.28]],
  [8.5, "#070818", [1500, 300, 1.15, 0.62], [380, 760, 1.15, 0.56], [1400, 960, 1.0, 0.46], [800, 220, 0.9, 0.3]],
  [12.4, "#050611", [1220, 480, 1.0, 0.46], [700, 620, 1.0, 0.42], [1280, 720, 0.9, 0.34], [960, 420, 0.85, 0.24]],
  [15, "#060816", [250, 260, 1.05, 0.48], [1700, 820, 1.05, 0.46], [400, 980, 0.9, 0.3], [1400, 160, 0.8, 0.22]],
  [20, "#070a1c", [320, 300, 1.1, 0.52], [1660, 780, 1.1, 0.5], [520, 940, 1.0, 0.36], [1260, 180, 0.9, 0.26]],
  [21.8, "#05070f", [500, 420, 1.0, 0.34], [1420, 640, 1.0, 0.3], [960, 860, 0.9, 0.22], [960, 420, 0.85, 0.18]],
  [23.4, "#050814", [960, 450, 1.05, 0.4], [300, 320, 1.0, 0.36], [1640, 760, 1.0, 0.36], [960, 300, 0.9, 0.26]],
  [30, "#060a1a", [960, 300, 1.1, 0.55], [500, 820, 1.05, 0.46], [1480, 760, 1.05, 0.48], [1200, 420, 0.9, 0.3]],
  [34.5, "#050816", [1500, 200, 1.0, 0.48], [360, 880, 1.0, 0.42], [1700, 900, 0.95, 0.42], [960, 260, 0.85, 0.24]],
  [45, "#060a1c", [1560, 160, 1.05, 0.52], [300, 900, 1.05, 0.46], [1640, 880, 1.0, 0.45], [1000, 220, 0.85, 0.24]],
  [65, "#070a19", [1500, 220, 1.0, 0.44], [330, 840, 1.0, 0.42], [1680, 900, 1.0, 0.4], [960, 280, 0.9, 0.26]],
  [85, "#060a1e", [1500, 260, 1.05, 0.52], [340, 820, 1.05, 0.5], [1660, 880, 1.0, 0.45], [900, 200, 0.9, 0.26]],
  [100, "#04060f", [1300, 360, 0.95, 0.3], [420, 720, 0.95, 0.28], [1500, 860, 0.9, 0.26], [960, 460, 0.85, 0.2]],
  [112, "#050a18", [1350, 300, 1.0, 0.42], [500, 800, 1.0, 0.38], [1450, 820, 0.95, 0.38], [960, 360, 0.9, 0.26]],
  [114.5, "#060c1e", [960, 320, 1.15, 0.56], [520, 740, 1.1, 0.5], [1400, 760, 1.1, 0.5], [960, 520, 1.0, 0.34]],
  [120, "#060c1e", [960, 320, 1.15, 0.56], [520, 740, 1.1, 0.5], [1400, 760, 1.1, 0.5], [960, 520, 1.0, 0.34]],
];
const orbEls = [$("orbV"), $("orbC"), $("orbW"), $("orbP")];
function mixColor(a, b, p) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], p))).join(",")})`;
}
function setAtmosphere(t) {
  let k = 0;
  while (k < PAL.length - 2 && t >= PAL[k + 1][0]) k++;
  const a = PAL[k], b = PAL[Math.min(k + 1, PAL.length - 1)];
  const p = eInOut(clamp01((t - a[0]) / Math.max(0.001, b[0] - a[0])));
  $("bg").style.backgroundColor = mixColor(a[1], b[1], p);
  for (let i = 0; i < 4; i++) {
    const oa = a[2 + i], ob = b[2 + i];
    const x = lerp(oa[0], ob[0], p), y = lerp(oa[1], ob[1], p);
    const s = lerp(oa[2], ob[2], p), o = lerp(oa[3], ob[3], p);
    orbEls[i].style.transform = `translate3d(${x}px,${y}px,0) scale(${s})`;
    orbEls[i].style.opacity = String(o);
  }
}

/* ---------------------------------------------------------------- *
 * Floating language glyphs
 * ---------------------------------------------------------------- */

const WORDS = [
  ["understand", "en"], ["comprendre", "fr"], ["verstehen", "de"], ["entender", "es"], ["capire", "it"],
  ["compreender", "pt"], ["begrijpen", "nl"], ["понимать", "ru"], ["розуміти", "uk"], ["κατανοώ", "el"],
  ["anlamak", "tr"], ["فهم", "ar"], ["להבין", "he"], ["درک کردن", "fa"], ["समझना", "hi"], ["理解", "zh"],
  ["理解する", "ja"], ["이해하다", "ko"], ["เข้าใจ", "th"], ["hiểu", "vi"], ["rozumieć", "pl"], ["förstå", "sv"],
  ["rozumět", "cs"], ["memahami", "id"],
];
const RTL = new Set(["ar", "he", "fa"]);

const glyphDefs1 = [
  ["verstehen", 1140, 128, 60, -6, 0.5], ["понимать", 36, 672, 70, 4, 0.7], ["فهم", 1620, 392, 76, 0, 0.6],
  ["理解する", 1734, 128, 42, -3, 0.8], ["comprendre", 1480, 610, 52, 3, 0.75], ["capire", 1632, 836, 54, -2, 0.85],
  ["理解", 1256, 900, 46, 2, 0.9], ["begrijpen", 190, 800, 50, -4, 0.95], ["فهم", 792, 942, 58, 2, 0.65],
  ["entender", 610, 104, 40, 3, 0.8], ["이해하다", 1800, 590, 38, -2, 1.0], ["розуміти", 448, 944, 44, 1, 1.05],
];
const s1Glyphs = glyphDefs1.map(([text, x, y, size, rot, d], i) => {
  const el = document.createElement("span");
  el.className = "glyph";
  el.textContent = text;
  el.style.fontSize = size + "px";
  if ([11, 12, 13].includes(i) || RTL.has(WORDS.find((w) => w[0] === text)?.[1])) el.dir = "rtl";
  el.style.color = i % 3 === 0 ? "rgba(170,235,255,.6)" : "rgba(214,207,255,.62)";
  $("s1-glyphs").append(el);
  return { el, x, y, size, rot, d, a: 0.62, ax: 26 + (i % 4) * 8, ay: 16 + (i % 3) * 7, fx: 0.21 + i * 0.031, fy: 0.27 + i * 0.023, ph: i * 1.7, dx: (i % 2 ? 1 : -1) * (4 + i), dy: 2 + (i % 3) * 2 };
});

/* Scene 1 unfamiliar-word chips over the article. */
const chipDefs1 = [
  ["verstehen", 760, 304, 5.0, false], ["понимать", 1316, 232, 5.3, false], ["理解", 1578, 470, 5.65, false],
  ["comprendre", 874, 668, 6.0, false], ["capire", 1246, 748, 6.35, false], ["فهم", 1672, 744, 6.7, true],
  ["entender", 816, 512, 7.0, false], ["理解する", 1448, 600, 7.3, false],
];
const chips1 = chipDefs1.map(([text, x, y, t0, rtl], i) => {
  const el = document.createElement("span");
  el.className = "chip";
  el.textContent = text;
  if (rtl) el.dir = "rtl";
  el.style.borderColor = i % 2 ? "rgba(103,232,249,.45)" : "rgba(139,147,255,.45)";
  $("s1-chips").append(el);
  return { el, x, y, t0, ph: i * 1.3 };
});

/* Fragments: real screenshot crops for the chaos beats. */
const FRAG_SRCS = [
  "03-page-translation.png", "01-hero-card.png", "02-hover-tooltip.png",
  "07-original-article.png", "04-pdf-viewer.png", "06-document-reader.png",
];
function makeFrag(parent, src, pos, w, h) {
  const el = document.createElement("div");
  el.className = "frag";
  el.style.width = w + "px";
  el.style.height = h + "px";
  const img = document.createElement("img");
  img.src = "../../store/screenshots/" + src;
  img.style.objectPosition = pos;
  el.append(img);
  parent.append(el);
  return el;
}
const frags1 = [
  ["03-page-translation.png", "50% 30%", 0.1, 460, 0.9], ["01-hero-card.png", "78% 35%", 1.2, 520, -0.7],
  ["02-hover-tooltip.png", "30% 40%", 2.4, 420, 0.8], ["07-original-article.png", "55% 70%", 3.5, 500, -0.9],
  ["04-pdf-viewer.png", "50% 45%", 4.6, 380, 0.6], ["06-document-reader.png", "50% 32%", 5.7, 480, -0.8],
].map(([src, pos, a0, R, sp]) => ({ el: makeFrag($("s1-tiles"), src, pos, 300, 188), a0, R, sp }));

/* ---------------------------------------------------------------- *
 * Scene 1 — LOST IN TRANSLATION (0–15)
 * ---------------------------------------------------------------- */

const s1 = {
  hero: $("s1-hero"), eyebrow: $("s1-eyebrow"), sub: $("s1-sub"),
  c1: $("s1-c1").querySelector(".li"), c2: $("s1-c2").querySelector(".li"),
  crule: $("s1-crule"), shot: $("s1-shot"),
};
s1.titleLis = [...$("s1-title").querySelectorAll(".li")];
s1.subLi = s1.sub.querySelector(".li");

function renderScene1(t) {
  // hero lockup: 0.6 – 4.6
  const heroO = Math.min(eOut(prog(t, 0.55, 1.1)), 1 - eInOut(prog(t, 4.0, 4.65)));
  s1.hero.style.opacity = String(heroO);
  s1.hero.style.transform = `translateY(${-44 * eIn(prog(t, 4.0, 4.65))}px)`;
  s1.eyebrow.style.opacity = String(eOut(prog(t, 0.75, 1.35)));
  rise(s1.titleLis[0], t, 0.95, 0.7);
  rise(s1.titleLis[1], t, 1.15, 0.7);
  rise(s1.subLi, t, 2.45, 0.75);

  for (const g of s1Glyphs) {
    const inP = eOut(prog(t, 0.35 + g.d, 1.35 + g.d));
    const outP = 1 - prog(t, 12.0, 12.75);
    const chaos = prog(t, 8.8, 10.2) * (1 - prog(t, 11.7, 12.7));
    const x = g.x + Math.sin(t * g.fx + g.ph) * g.ax + t * g.dx * (1 + chaos * 2.6);
    const y = g.y + Math.cos(t * g.fy + g.ph) * g.ay - t * g.dy * (1 + chaos * 1.8);
    g.el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${g.rot + Math.sin(t * 0.3 + g.ph) * 4 + chaos * 12}deg) scale(${1 + chaos * 0.16})`;
    g.el.style.opacity = String(g.a * inP * outP * (0.86 + 0.22 * Math.sin(t * 0.7 + g.ph)));
  }

  // Real article panel: 4.45 – 9.55
  {
    const inP = eOut(prog(t, 4.45, 5.25));
    const outP = 1 - eIn(prog(t, 8.95, 9.6));
    setShot(s1.shot, lerp(1.0, 1.1, eInOut(prog(t, 4.6, 9.4))), lerp(600, 560, prog(t, 4.6, 9.4)), 330);
    place(s1.shot, 760 + (1 - inP) * 180 + t * 4, 190, {
      o: eOut(prog(t, 4.45, 5.1)) * outP, ry: lerp(10, 0, inP), blur: (1 - inP) * 8 + (1 - outP) * 8,
    });
  }

  // Unfamiliar-word chips: 5.0 – 9.9
  for (const c of chips1) {
    const a = eOut(prog(t, c.t0, c.t0 + 0.32));
    const o = a * (1 - prog(t, 8.95, 9.85));
    const ch = prog(t, 8.95, 9.85);
    const x = c.x + Math.sin(t * 0.6 + c.ph) * 14 + ch * (c.x - 1000) * 0.5;
    const y = c.y + Math.cos(t * 0.5 + c.ph) * 10 + ch * (c.y - 520) * 0.4;
    c.el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${(c.ph % 1 - 0.5) * 8}deg) scale(${lerp(0.84, 1, eOutBack(a))})`;
    c.el.style.opacity = String(o);
  }

  // Fragment burst: 8.95 – 12.0
  for (const f of frags1) {
    const p = eOut(prog(t, 8.95, 10.35));
    const al = f.a0 + (t - 8.95) * f.sp * 0.55;
    const r = p * f.R;
    const x = 1080 + Math.cos(al) * r - 150;
    const y = 570 + Math.sin(al) * r * 0.6 - 94;
    const o = eOut(prog(t, 8.95, 9.3)) * (1 - prog(t, 11.15, 11.95));
    f.el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${al * 16 - 10}deg) scale(${lerp(0.6, 1, p)})`;
    f.el.style.opacity = String(o * 0.92);
  }

  // Closing headline: 12.1 – 14.9
  if (t > 14.42) {
    riseOut(s1.c1, t, 14.42, 0.42);
    riseOut(s1.c2, t, 14.48, 0.42);
  } else {
    rise(s1.c1, t, 12.22, 0.72);
    rise(s1.c2, t, 12.48, 0.72);
  }
  const rp = eOut(prog(t, 12.95, 13.75));
  s1.crule.style.width = (lerp(0, 480, rp)) + "px";
  s1.crule.style.opacity = String(1 - prog(t, 14.3, 14.8));
}

/* ---------------------------------------------------------------- *
 * Scene 2 — THE FRAGMENTED WORKFLOW (15–30)
 * ---------------------------------------------------------------- */

const s2 = { a: $("s2-a"), b: $("s2-b"), freeze: $("s2-freeze"), l1: $("s2-l1").querySelector(".li"), l2: $("s2-l2").querySelector(".li"), rule: $("s2-rule") };
const s2Pills = [
  ["copy", 15.72, 836, 150], ["paste", 16.12, 930, 122], ["switch", 16.58, 848, 96], ["back", 17.3, 924, 140],
  ["copy", 17.86, 828, 120], ["paste", 18.34, 916, 152], ["switch", 18.74, 862, 112], ["back", 19.02, 940, 128],
].map(([text, t0, x, y], i) => {
  const el = document.createElement("span");
  el.className = "pill2";
  el.textContent = text;
  if (i % 2) { el.style.borderColor = "rgba(139,147,255,.5)"; el.style.color = "#efeaff"; }
  $("s2-pills").append(el);
  return { el, t0, x, y };
});
const s2Tiles = [
  ["01-hero-card.png", "82% 35%"], ["02-hover-tooltip.png", "32% 38%"], ["03-page-translation.png", "40% 25%"],
  ["04-pdf-viewer.png", "50% 40%"], ["06-document-reader.png", "50% 35%"], ["08-xlsx-reader.png", "50% 33%"],
].map(([src, pos], i) => ({ el: makeFrag($("s2-chaos"), src, pos, 280, 175), a0: i * (Math.PI / 3) + 0.35 }));

const SWAPS = [16.5, 17.2, 17.8, 18.3, 18.72];
const A_L = { x: 150, y: 270, ry: 10, s: 1 }, A_R = { x: 1010, y: 226, ry: -12, s: 0.94 };
const B_R = { x: 1240, y: 168, ry: -10, s: 1 }, B_L = { x: 250, y: 200, ry: 10, s: 1 };

function renderScene2(t) {
  // Swapping panels: 15.1 – 19.35
  {
    const paneO = eOut(prog(t, 15.08, 15.7)) * (1 - eInOut(prog(t, 19.02, 19.36)));
    let flip = 0, blend = 1, blur = 0;
    for (let k = 0; k < SWAPS.length; k++) {
      const s = SWAPS[k];
      if (t >= s) {
        const p = eInOut(prog(t, s, s + 0.4));
        if (p < 1) { flip = k; blend = p; blur = Math.sin(Math.PI * p) * 14; break; }
        flip = k + 1; blend = 1;
      }
    }
    const fromA = flip % 2 === 0 ? A_L : A_R, toA = flip % 2 === 0 ? A_R : A_L;
    const fromB = flip % 2 === 0 ? B_R : B_L, toB = flip % 2 === 0 ? B_L : B_R;
    const inX = (1 - eOut(prog(t, 15.08, 15.8))) * 170;
    const ax = lerp(fromA.x, toA.x, blend), ay = lerp(fromA.y, toA.y, blend);
    const bx = lerp(fromB.x, toB.x, blend), by = lerp(fromB.y, toB.y, blend);
    setShot(s2.a, 1.12, 600, 380);
    setShot(s2.b, 1, 640, 404);
    place(s2.a, ax - inX, ay, { o: paneO, ry: lerp(fromA.ry, toA.ry, blend), s: lerp(fromA.s, toA.s, blend) * (1 - blur * 0.002), blur });
    place(s2.b, bx + inX, by, { o: paneO, ry: lerp(fromB.ry, toB.ry, blend), s: lerp(fromB.s, toB.s, blend) * (1 - blur * 0.002), blur });
  }
  for (const p of s2Pills) {
    const o = win(t, p.t0, p.t0 + 0.64, 0.12, 0.22);
    const x = p.x + Math.sin(t * 31 + p.x) * 4;
    const y = p.y + Math.cos(t * 23 + p.y) * 3;
    p.el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${Math.sin(t * 9 + p.y) * 2.4}deg) scale(${0.9 + 0.1 * eOutBack(prog(t, p.t0, p.t0 + 0.25))})`;
    p.el.style.opacity = String(o);
  }
  // Orbiting tiles: 19.2 – 23.3, frozen at 21.8
  {
    const tf = 21.8;
    const tt = Math.min(t, tf);
    const spin = (tt - 19.2) * (0.55 + 0.5 * (tt - 19.2));
    const inP = eOut(prog(t, 19.2, 19.9));
    const fr = eOut(prog(t, tf, tf + 0.22));
    const outP = eIn(prog(t, 22.4, 23.3));
    for (const tile of s2Tiles) {
      const ang = tile.a0 + spin;
      const drift = outP * 460;
      const x = 960 + Math.cos(ang) * (560 * inP + drift) - 140;
      const y = 520 + Math.sin(ang) * (250 * inP + drift * 0.5) - 87;
      const o = eOut(prog(t, 19.15, 19.6)) * (1 - eInOut(prog(t, 22.45, 23.3)));
      tile.el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${Math.sin(ang) * 10 + ang * 6}deg) scale(${lerp(0.6, 1, inP) * (1 + 0.04 * fr)})`;
      tile.el.style.opacity = String(o);
      tile.el.style.filter = fr > 0.004 ? `saturate(${1 - 0.86 * fr}) brightness(${1 - 0.42 * fr}) blur(${(1 - fr) > 0 ? 0 : 0}px)` : "none";
    }
    s2.freeze.style.opacity = String(0.55 * eOut(prog(t, tf, tf + 0.25)) * (1 - eInOut(prog(t, 22.5, 23.2))));
  }
  rise(s2.l1, t, 23.72, 0.72);
  rise(s2.l2, t, 24.22, 0.72);
  s2.rule.style.width = lerp(0, 460, eOut(prog(t, 24.95, 25.75))) + "px";
}

/* ---------------------------------------------------------------- *
 * Scene 3 — INTRODUCING VERBA (30–45)
 * ---------------------------------------------------------------- */

const s3 = {
  ring: $("s3-ring"), logo: $("s3-logo"), mark: $("s3-mark"), tag: $("s3-tag"),
  copy: $("s3-copy"), eyebrow: $("s3-eyebrow"), sub: $("s3-sub"),
  shot: $("s3-shot"), keys: $("s3-keys"), k1: $("s3-k1"), k2: $("s3-k2"), cursor: $("s3-cursor"),
};
const s3Word = buildLetters($("s3-word"), "Verba");
const s3H1 = [...$("s3-h1").querySelectorAll(".li")];
const s3H2 = $("s3-h2").querySelector(".li");

function renderScene3(t) {
  const rp = prog(t, 30.05, 31.35);
  s3.ring.style.transform = `scale(${lerp(0.32, 2.35, eOut(rp))})`;
  s3.ring.style.opacity = String((1 - rp) * 0.8);

  const mp = eOut(prog(t, 30.15, 31.1));
  s3.mark.style.opacity = String(eOut(prog(t, 30.12, 30.6)));
  s3.mark.style.transform = `translate3d(0,0,0) rotate(${lerp(-12, 0, mp)}deg) scale(${lerp(0.5, 1, eOutBack(prog(t, 30.15, 31.2)))})`;
  s3.mark.style.filter = mp < 0.999 ? `blur(${(1 - mp) * 16}px) drop-shadow(0 20px 50px rgba(91,82,250,.5))` : "drop-shadow(0 20px 50px rgba(91,82,250,.5))";

  s3Word.forEach((lt, i) => {
    const p = eOut(prog(t, 30.5 + i * 0.07, 30.95 + i * 0.07));
    lt.style.transform = `translateY(${(1 - p) * 72}%)`;
    lt.style.opacity = String(p);
    lt.style.filter = p < 0.999 ? `blur(${(1 - p) * 12}px)` : "none";
  });

  const tp = eOut(prog(t, 31.85, 32.55));
  s3.tag.style.opacity = String(tp);
  s3.tag.style.letterSpacing = lerp(0.5, 0.32, tp).toFixed(3) + "em";
  s3.tag.style.transform = `translateY(${(1 - tp) * 14}px)`;

  // Logo lockup folds into the corner bug.
  const fold = eInOut(prog(t, 33.25, 34.15));
  s3.logo.style.transform = `translate3d(${-884 * fold}px, ${-286 * fold}px, 0) scale(${lerp(1, 0.12, fold)})`;
  s3.logo.style.opacity = String(1 - eIn(prog(t, 33.85, 34.2)));

  // Product reveal: 33.7 – 45
  {
    const p = eOut(prog(t, 33.65, 34.6));
    const zp = eInOut(prog(t, 37.5, 44.5));
    setShot(s3.shot, lerp(1.0, 1.22, zp), lerp(640, 760, zp), lerp(400, 330, zp));
    const bright = 1 + 0.10 * pulse(t, 37.18, 37.75);
    place(s3.shot, 610 + (1 - p) * 180, 156 + Math.sin((t - 34) * 0.5) * 5, {
      o: eOut(prog(t, 33.65, 34.35)), ry: lerp(-12, 0, p), blur: (1 - p) * 8, bright, s: 1 + 0.01 * pulse(t, 37.18, 37.75),
    });
  }

  // Copy column
  s3.copy.style.opacity = String(Math.min(1, eOut(prog(t, 34.85, 35.2))));
  s3.copy.style.transform = `translateY(${-30 * eIn(prog(t, 44.2, 44.85))}px)`;
  s3.eyebrow.style.opacity = String(eOut(prog(t, 34.95, 35.45)));
  rise(s3H1[0], t, 35.05, 0.68);
  rise(s3H1[1], t, 35.2, 0.68);
  rise(s3H2, t, 35.42, 0.68);
  fadeUp(s3.sub, t, 35.95, 0.6, 18);

  // Keycaps + cursor over the selection.
  const keysO = win(t, 36.25, 39.3, 0.4, 0.4);
  s3.keys.style.opacity = String(keysO);
  s3.keys.style.transform = `translateY(${(1 - eOut(prog(t, 36.25, 36.8))) * 22}px)`;
  const press = pulse(t, 37.0, 37.38);
  for (const k of [s3.k1, s3.k2]) {
    k.style.transform = `translateY(${press * 5}px) scale(${1 - press * 0.1})`;
    k.style.boxShadow = press > 0.02
      ? `0 2px 0 rgba(10,8,22,.9), 0 0 0 2px rgba(103,232,249,${0.5 + press * 0.4}), 0 0 34px rgba(103,232,249,.6), inset 0 1px 0 rgba(255,255,255,.32)`
      : "";
  }
  {
    const target = shotPoint(s3.shot, 446, 348);
    const cp = eInOut(prog(t, 35.95, 36.9));
    const cx = lerp(1540, target.x, cp) + Math.sin(Math.PI * cp) * -40;
    const cy = lerp(790, target.y, cp) + Math.sin(Math.PI * cp) * -30;
    const co = eOut(prog(t, 35.9, 36.15)) * (1 - prog(t, 37.45, 37.75));
    const cs = 1 - 0.28 * pulse(t, 36.98, 37.32);
    s3.cursor.style.transform = `translate3d(${cx}px,${cy}px,0) scale(${cs})`;
    s3.cursor.style.opacity = String(co);
  }
}

/* ---------------------------------------------------------------- *
 * Scene 4 — TRANSLATE WITHOUT INTERRUPTING YOUR READING (45–65)
 * ---------------------------------------------------------------- */

const s4 = {
  a: $("s4-a"), b: $("s4-b"), c: $("s4-c"), d: $("s4-d"),
  scan: $("s4-scan"), stopring: $("s4-stopring"), cursor: $("s4-cursor"),
  c1: $("s4-c1"), c2: $("s4-c2"), c3: $("s4-c3"), sub: $("s4-sub"),
  keys: $("s4-keys"), k1: $("s4-k1"), k2: $("s4-k2"), ck: $("s4-ck"),
  trip: $("s4-trip"),
};
s4.c1lis = [...s4.c1.querySelectorAll(".li")];
s4.c2lis = [...s4.c2.querySelectorAll(".li")];
s4.c3lis = [...s4.c3.querySelectorAll(".li")];
s4.tripItems = [$("s4-t1"), $("s4-t2"), $("s4-t3")];
s4.tripShots = [...s4.trip.querySelectorAll(".shot")];

function renderScene4(t) {
  const baseY = 140, baseX = 596;
  // A — selection card: 45.0 – 49.7
  {
    const inP = eOut(prog(t, 45.02, 45.55));
    const o = inP * (1 - eInOut(prog(t, 49.32, 49.72)));
    const zp = eInOut(prog(t, 46.55, 49.2));
    setShot(s4.a, lerp(1.0, 1.3, zp), lerp(640, 705, zp), lerp(400, 338, zp));
    place(s4.a, baseX + (1 - inP) * 80, baseY, { o, ry: lerp(7, 0, inP), bright: 1 + 0.10 * pulse(t, 47.12, 47.7) });
  }
  // Cursor + Alt+T for A
  {
    const target = shotPoint(s4.a, 446, 348);
    const cp = eInOut(prog(t, 45.7, 46.62));
    const cx = lerp(1530, target.x, cp) + Math.sin(Math.PI * cp) * -30;
    const cy = lerp(840, target.y, cp) + Math.sin(Math.PI * cp) * -24;
    const co = eOut(prog(t, 45.62, 45.9)) * (1 - prog(t, 47.35, 47.75));
    const cs = 1 - 0.28 * pulse(t, 46.82, 47.18);
    s4.cursor.style.transform = `translate3d(${cx}px,${cy}px,0) scale(${cs})`;
    s4.cursor.style.opacity = String(co);
  }
  s4.c1.style.opacity = String(win(t, 45.2, 49.45, 0.42, 0.32));
  rise(s4.c1lis[0], t, 45.34, 0.62); rise(s4.c1lis[1], t, 45.5, 0.62);
  {
    const acc = s4.c1lis[0].parentElement.parentElement;
    const press = pulse(t, 46.82, 47.2);
    s4.keys.style.opacity = String(eOut(prog(t, 45.6, 46.0)));
    for (const k of [s4.k1, s4.k2]) {
      k.style.transform = `translateY(${press * 5}px) scale(${1 - press * 0.1})`;
      k.style.boxShadow = press > 0.02
        ? `0 2px 0 rgba(10,8,22,.9), 0 0 0 2px rgba(103,232,249,${0.5 + press * 0.4}), 0 0 34px rgba(103,232,249,.6), inset 0 1px 0 rgba(255,255,255,.32)`
        : "";
    }
  }

  // B — hover tooltip: 49.38 – 52.3
  {
    const inP = eOut(prog(t, 49.38, 49.8));
    const o = inP * (1 - eInOut(prog(t, 51.95, 52.32)));
    const zp = eInOut(prog(t, 49.9, 51.25));
    setShot(s4.b, lerp(1.0, 1.62, zp), lerp(640, 407, zp), lerp(400, 312, zp));
    place(s4.b, baseX + (1 - inP) * 80, baseY, { o, ry: lerp(7, 0, inP) });
    const target = shotPoint(s4.b, 406, 298);
    const cp = eInOut(prog(t, 49.85, 50.55));
    const cx = lerp(target.x + 280, target.x, cp);
    const cy = lerp(target.y + 200, target.y, cp);
    const co = eOut(prog(t, 49.8, 50.0)) * (1 - prog(t, 51.75, 52.05));
    const cs = 1 - 0.28 * pulse(t, 50.42, 50.76);
    s4.cursor.style.transform = `translate3d(${cx}px,${cy}px,0) scale(${cs})`;
    s4.cursor.style.opacity = String(co);
  }
  s4.c2.style.opacity = String(win(t, 49.62, 52.08, 0.42, 0.3));
  rise(s4.c2lis[0], t, 49.76, 0.62); rise(s4.c2lis[1], t, 49.92, 0.62);
  {
    const hold = win(t, 49.85, 51.75, 0.3, 0.35);
    s4.ck.style.transform = `translateY(${hold * 3}px) scale(${1 - hold * 0.05})`;
    s4.ck.style.boxShadow = hold > 0.04
      ? `0 4px 0 rgba(10,8,22,.9), 0 0 0 2px rgba(103,232,249,${0.35 + hold * 0.45}), 0 0 30px rgba(103,232,249,${hold * 0.5}), inset 0 1px 0 rgba(255,255,255,.32)`
      : "";
  }

  // C — whole page: 51.98 – 58.15, then original: 57.55 – 61.4
  {
    const inP = eOut(prog(t, 51.98, 52.42));
    const outP = eInOut(prog(t, 57.55, 58.15));
    const zp = eInOut(prog(t, 55.85, 56.5));
    setShot(s4.c, lerp(1.0, 1.55, zp), lerp(640, 1170, zp), lerp(400, 40, zp));
    place(s4.c, baseX + (1 - inP) * 80, baseY, { o: inP * (1 - outP), ry: lerp(7, 0, inP) });

    const scanP = eInOut(prog(t, 52.55, 54.25));
    s4.scan.style.transform = `translateY(${lerp(-150, 790, scanP)}px)`;
    s4.scan.style.opacity = String(Math.min(eOut(prog(t, 52.5, 52.75)), 1 - eInOut(prog(t, 54.05, 54.35))) * 0.95);

    const ringO = win(t, 56.05, 57.4, 0.22, 0.3);
    if (ringO > 0.002) {
      const p = shotPoint(s4.c, 1093, 20);
      const w = 165 * p.s, h = 40 * p.s;
      s4.stopring.style.left = p.x + "px";
      s4.stopring.style.top = p.y + "px";
      s4.stopring.style.width = w + "px";
      s4.stopring.style.height = h + "px";
      s4.stopring.style.opacity = String(ringO);
    } else s4.stopring.style.opacity = "0";

    const dp = eOut(prog(t, 57.55, 58.2));
    const dOut = eInOut(prog(t, 61.0, 61.42));
    setShot(s4.d, 1 + 0.04 * prog(t, 58.2, 61.0), 640, 400);
    place(s4.d, baseX, baseY, { o: dp * (1 - dOut), ry: lerp(-6, 0, dp) });
  }
  s4.c3.style.opacity = String(win(t, 52.25, 61.2, 0.42, 0.34));
  rise(s4.c3lis[0], t, 52.4, 0.62); rise(s4.c3lis[1], t, 52.56, 0.62);
  fadeUp(s4.sub, t, 52.98, 0.55, 16);
  {
    const hl = pulse(t, 55.9, 56.9);
    s4.sub.style.color = `rgb(${Math.round(lerp(185, 236, hl))},${Math.round(lerp(180, 255, hl))},${Math.round(lerp(214, 255, hl))})`;
  }

  // Triptych recap: 61.2 – 64.85
  {
    for (let i = 0; i < 3; i++) {
      const p = eOut(prog(t, 61.25 + i * 0.17, 61.85 + i * 0.17));
      const item = s4.tripItems[i];
      item.style.opacity = String(p * (1 - eInOut(prog(t, 64.42, 64.85))));
      item.style.transform = `translateY(${(1 - p) * 46}px) scale(${lerp(0.95, 1, p)})`;
      item.style.filter = p < 0.999 ? `blur(${(1 - p) * 8}px)` : "none";
    }
    for (const sh of s4.tripShots) setShot(sh, 1, 640, 400);
  }
}
/* ---------------------------------------------------------------- *
 * Scene 5 — MORE THAN WEB PAGES (65–85)
 * ---------------------------------------------------------------- */

const s5 = {
  a: $("s5-a"), b: $("s5-b"), c: $("s5-c"), tri: $("s5-tri"),
  c1: $("s5-c1"), c2: $("s5-c2"), c3: $("s5-c3"),
  t1: $("s5-t1").querySelector(".li"), t2: $("s5-t2").querySelector(".li"),
  tiles: [$("s5-p1"), $("s5-p2"), $("s5-p3")],
};
for (const k of ["c1", "c2", "c3"]) {
  s5[k + "lis"] = [...s5[k].querySelectorAll(".li")];
  s5[k + "sub"] = s5[k].querySelector(".sub");
}
s5.tileShots = s5.tiles.map((t) => t.querySelector(".shot"));

function renderScene5(t) {
  const baseY = 150, baseX = 600;
  // PDF: 65.05 – 69.8
  {
    const inP = eOut(prog(t, 65.05, 65.68));
    const o = inP * (1 - eInOut(prog(t, 69.4, 69.8)));
    const zp = eInOut(prog(t, 65.9, 69.3));
    setShot(s5.a, lerp(1.0, 1.14, zp), 640, 400);
    place(s5.a, baseX + (1 - inP) * 150, baseY + Math.sin((t - 65) * 0.6) * 4, { o, ry: lerp(9, 0, inP), blur: (1 - inP) * 8 });
  }
  // WORD: 69.42 – 72.15
  {
    const inP = eOut(prog(t, 69.42, 69.98));
    const o = inP * (1 - eInOut(prog(t, 71.75, 72.15)));
    const zp = eInOut(prog(t, 70.2, 71.8));
    setShot(s5.b, lerp(1.0, 1.16, zp), 640, 320);
    place(s5.b, baseX + (1 - inP) * 150, baseY + Math.sin((t - 69) * 0.6) * 4, { o, ry: lerp(9, 0, inP), blur: (1 - inP) * 8 });
  }
  // EXCEL: 71.78 – 78.7
  {
    const inP = eOut(prog(t, 71.78, 72.32));
    const o = inP * (1 - eInOut(prog(t, 78.25, 78.7)));
    const zp = eInOut(prog(t, 72.5, 78.1));
    setShot(s5.c, lerp(1.0, 1.14, zp), lerp(600, 700, zp), 330);
    place(s5.c, baseX + (1 - inP) * 150, baseY + Math.sin((t - 71) * 0.6) * 4, { o, ry: lerp(9, 0, inP), blur: (1 - inP) * 8 });
  }

  s5.c1.style.opacity = String(win(t, 65.25, 69.5, 0.42, 0.3));
  rise(s5.c1lis[0], t, 65.4, 0.68); fadeUp(s5.c1sub, t, 65.9, 0.55, 18);
  s5.c2.style.opacity = String(win(t, 69.58, 71.98, 0.42, 0.3));
  rise(s5.c2lis[0], t, 69.74, 0.62); fadeUp(s5.c2sub, t, 70.24, 0.55, 18);
  s5.c3.style.opacity = String(win(t, 72.0, 78.52, 0.42, 0.32));
  rise(s5.c3lis[0], t, 72.16, 0.62); fadeUp(s5.c3sub, t, 72.66, 0.55, 18);

  // Triptych lockup: 78.6 – 84.86 (hidden before its cue)
  const triOn = t > 78.45;
  s5.tri.style.display = triOn ? "block" : "none";
  s5.tri.style.opacity = triOn ? String(Math.min(eOut(prog(t, 78.6, 79.0)), 1 - eInOut(prog(t, 84.42, 84.86)))) : "0";
  if (triOn) {
    const out = 1 - eInOut(prog(t, 84.42, 84.86));
    rise(s5.t1, t, 78.68, 0.7);
    rise(s5.t2, t, 78.88, 0.7);
    for (let i = 0; i < 3; i++) {
      const p = eOut(prog(t, 79.12 + i * 0.15, 79.76 + i * 0.15));
      const el = s5.tiles[i];
      el.style.opacity = String(p * out);
      el.style.transform = `translateY(${(1 - p) * 44}px) scale(${lerp(0.94, 1, p)})`;
      el.style.filter = p < 0.999 ? `blur(${(1 - p) * 8}px)` : "none";
      setShot(s5.tileShots[i], 1, 640, 400);
    }
  }
}

/* ---------------------------------------------------------------- *
 * Scene 6 — YOUR TRANSLATION. YOUR CHOICE. (85–100)
 * ---------------------------------------------------------------- */

const LANGS = [
  "English", "Türkçe", "العربية", "中文", "日本語", "한국어", "Español", "Français", "Deutsch", "Русский",
  "हिन्दी", "Português", "Italiano", "Nederlands", "Polski", "Українська", "فارسی", "עברית", "ไทย", "Tiếng Việt",
  "Ελληνικά", "Svenska", "Čeština", "Română", "Magyar", "Dansk", "Suomi", "Norsk", "Bahasa Indonesia", "Kiswahili",
  "Filipino", "বাংলা", "தமிழ்", "తెలుగు", "اردو", "粵語", "Български", "Hrvatski", "Slovenčina", "Lietuvių",
  "Latviešu", "Eesti", "Català", "Galego", "Euskara", "Cymraeg", "Íslenska", "Shqip", "Македонски", "ქართული",
  "Հայերեն", "Azərbaycanca", "Қазақша", "Монгол", "नेपाली", "සිංහල", "ខ្មែរ", "ລາວ", "မြန်မာ", "മലയാളം",
  "ಕನ್ನಡ", "ગુજરાતી", "मराठी", "Afrikaans", "Yoruba", "Hausa", "Igbo", "Zulu",
];
const s6Cols = [
  { x: -50, size: 46, speed: 44, op: 0.5, dir: 1, start: 0 },
  { x: 150, size: 38, speed: 34, op: 0.3, dir: -1, start: 11 },
  { x: 1565, size: 46, speed: 48, op: 0.5, dir: 1, start: 23 },
  { x: 1806, size: 38, speed: 36, op: 0.3, dir: -1, start: 37 },
].map((c) => {
  const el = document.createElement("div");
  el.className = "s6-col";
  el.style.left = c.x + "px";
  el.style.fontSize = c.size + "px";
  const spanH = c.size * 1.25 + 26;
  let html = "";
  for (let rep = 0; rep < 2; rep++) {
    for (let i = 0; i < 16; i++) {
      const word = LANGS[(c.start + i) % LANGS.length];
      const rtl = /[\u0590-\u06FF]/.test(word) ? ' dir="rtl"' : "";
      html += `<span style="height:${spanH}px;line-height:${c.size * 1.25}px"${rtl}>${word}</span>`;
    }
  }
  el.innerHTML = html;
  $("s6-cols").append(el);
  return { el, ...c, half: spanH * 16 };
});

const s6 = {
  popup: $("s6-popup"), spots: [...$("s6-spots").querySelectorAll(".spot")],
  c1: $("s6-c1"), list: [$("s6-e1"), $("s6-e2"), $("s6-e3")],
  lang: $("s6-lang"), lock: document.querySelector(".lang-lock"), lsub: $("s6-l-sub"),
  choice: $("s6-choice"), ylis: [...$("s6-choice").querySelectorAll(".li")],
  ysub: $("s6-y-sub"), ysub2: $("s6-y-sub2"), rule: $("s6-rule"),
};
s6.c1lis = [...s6.c1.querySelectorAll(".li")];
const SPOTS = [
  { x0: 532, y0: 329, x1: 645, y1: 366, t0: 87.35, t1: 88.48 },
  { x0: 652, y0: 329, x1: 762, y1: 366, t0: 88.6, t1: 89.72 },
  { x0: 768, y0: 329, x1: 873, y1: 366, t0: 89.84, t1: 91.0 },
];
const LIST_AT = [87.02, 88.3, 89.58];

function renderScene6(t) {
  // Popup with engine row highlights: 85.05 – 91.25
  const popIn = eOut(prog(t, 85.05, 85.8));
  const popOut = eIn(prog(t, 90.7, 91.25));
  const zp = 1 + 0.05 * prog(t, 86.2, 90.6);
  const info = setShot(s6.popup, zp, 640, 404);
  place(s6.popup, 1230 + (1 - popIn) * 190 + popOut * 230, 150 + Math.sin((t - 85) * 0.7) * 5, {
    o: eOut(prog(t, 85.05, 85.7)) * (1 - popOut), ry: lerp(-14, 0, popIn) - popOut * 10, blur: (1 - popIn) * 8 + popOut * 10,
  });
  for (let i = 0; i < 3; i++) {
    const d = SPOTS[i], el = s6.spots[i];
    const o = win(t, d.t0, d.t1, 0.14, 0.2) * (1 - popOut);
    el.style.opacity = String(o);
    if (o > 0.002) {
      el.style.left = info.left + d.x0 * info.s + "px";
      el.style.top = info.top + d.y0 * info.s + "px";
      el.style.width = (d.x1 - d.x0) * info.s + "px";
      el.style.height = (d.y1 - d.y0) * info.s + "px";
    }
  }

  s6.c1.style.opacity = String(win(t, 85.3, 91.02, 0.45, 0.35));
  rise(s6.c1lis[0], t, 85.44, 0.68);
  rise(s6.c1lis[1], t, 85.62, 0.68);
  for (let i = 0; i < 3; i++) {
    const el = s6.list[i];
    const a = eOut(prog(t, LIST_AT[i], LIST_AT[i] + 0.42));
    const act = win(t, SPOTS[i].t0, SPOTS[i].t1, 0.14, 0.2);
    el.style.opacity = String(a * (0.52 + 0.48 * act));
    el.style.transform = `translate3d(${(1 - a) * -24 + act * 8}px,0,0)`;
    el.style.color = `rgb(${Math.round(lerp(207, 245, act))},${Math.round(lerp(201, 242, act))},${Math.round(lerp(232, 252, act))})`;
    el.style.textShadow = act > 0.05 ? `0 0 ${24 * act}px rgba(103,232,249,${0.45 * act})` : "none";
  }

  // Language columns: 89.9 – 99.6
  {
    const base = eOut(prog(t, 89.9, 90.9)) * (1 - eInOut(prog(t, 98.65, 99.6)));
    const langBoost = 1 - 0.62 * eInOut(prog(t, 94.1, 94.9));
    const tt = t - 85;
    for (const c of s6Cols) {
      const y = c.dir > 0 ? ((tt * c.speed) % c.half) - c.half : -((tt * c.speed) % c.half);
      c.el.style.transform = `translate3d(0,${y}px,0)`;
      c.el.style.opacity = String(clamp01(c.op * 1.55 * base * langBoost));
    }
  }

  // 68 LANGUAGES.: 91.15 – 94.42
  s6.lang.style.opacity = String(win(t, 91.15, 94.42, 0.4, 0.4));
  {
    const p = eOut(prog(t, 91.35, 92.2));
    s6.lock.style.opacity = String(p);
    s6.lock.style.transform = `translateY(${(1 - p) * 46}px) scale(${lerp(0.92, 1, p) + 0.02 * prog(t, 92.2, 94.3)})`;
    s6.lock.style.filter = p < 0.999 ? `blur(${(1 - p) * 14}px)` : "none";
    fadeUp(s6.lsub, t, 92.9, 0.55, 16);
  }

  // YOUR CHOICE.: 94.25 – 99.72
  s6.choice.style.opacity = String(win(t, 94.25, 99.72, 0.45, 0.45));
  rise(s6.ylis[0], t, 94.38, 0.68);
  rise(s6.ylis[1], t, 94.54, 0.68);
  fadeUp(s6.ysub, t, 95.15, 0.55, 16);
  fadeUp(s6.ysub2, t, 95.38, 0.55, 16);
  s6.rule.style.width = lerp(0, 420, eOut(prog(t, 94.95, 95.75))) + "px";
}

/* ---------------------------------------------------------------- *
 * Scene 7 — PRIVACY AND SIMPLICITY (100–112)
 * ---------------------------------------------------------------- */

const s7Chips = [
  ["Account", 1250, 214, 0.5, 103.55], ["Sign-up", 1496, 334, 0.9, 103.95],
  ["Analytics", 1226, 452, 1.3, 104.35], ["Tracking", 1560, 562, 1.7, 104.75],
].map(([text, x, y, d, tf], i) => {
  const el = document.createElement("span");
  el.className = "s7-chip";
  el.textContent = text;
  $("s7-chips").append(el);
  return { el, x, y, d, tf, ph: i * 1.6 };
});
const s7 = {
  intro: $("s7-intro"), i1: $("s7-i1").querySelector(".li"), i2: $("s7-i2").querySelector(".li"),
  rows: [$("s7-r1"), $("s7-r2"), $("s7-r3"), $("s7-r4"), $("s7-r5")],
  popup: $("s7-popup"),
};
const S7_AT = [105.36, 106.3, 107.34, 108.42, 109.36];

function renderScene7(t) {
  for (const c of s7Chips) {
    const inP = eOut(prog(t, 100.5 + c.d, 101.35 + c.d));
    const outP = eInOut(prog(t, c.tf, c.tf + 0.55));
    const x = c.x + Math.sin(t * 0.5 + c.ph) * 18 - outP * 34;
    const y = c.y + Math.cos(t * 0.4 + c.ph) * 12 - outP * 22;
    c.el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${Math.sin(t * 0.3 + c.ph) * 2}deg) scale(${1 - 0.08 * outP})`;
    c.el.style.opacity = String(inP * (1 - outP) * 0.9);
    c.el.style.filter = outP > 0.01 ? `blur(${outP * 6}px)` : "none";
  }

  s7.intro.style.opacity = String(win(t, 100.35, 105.12, 0.5, 0.42));
  s7.intro.style.transform = `translateY(${-34 * eIn(prog(t, 104.65, 105.1))}px)`;
  rise(s7.i1, t, 100.55, 0.7);
  rise(s7.i2, t, 100.98, 0.75);
  s7.intro.querySelector(".eyebrow").style.opacity = String(eOut(prog(t, 100.42, 100.95)));

  for (let i = 0; i < 5; i++) {
    const el = s7.rows[i];
    const p = eOut(prog(t, S7_AT[i], S7_AT[i] + 0.46));
    el.style.opacity = String(p);
    el.style.transform = `translate3d(${(1 - p) * -18}px, ${(1 - p) * 34}px, 0)`;
    el.style.filter = p < 0.999 ? `blur(${(1 - p) * 10}px)` : "none";
    el.querySelector(".s7-bar").style.transform = `scaleY(${lerp(0.15, 1, p)})`;
  }

  {
    const inP = eOut(prog(t, 104.45, 105.4));
    setShot(s7.popup, 1 + 0.03 * prog(t, 105.3, 111.6), 640, 404);
    place(s7.popup, 1320 + (1 - inP) * 150, 200 + Math.sin((t - 105) * 0.8) * 6, {
      o: eOut(prog(t, 104.45, 105.25)), ry: lerp(-10, 0, inP), blur: (1 - inP) * 8,
    });
  }
}

/* ---------------------------------------------------------------- *
 * Scene 8 — FINAL BRAND REVEAL (112–120)
 * ---------------------------------------------------------------- */

const s8Glyphs = Array.from({ length: 14 }, (_, i) => {
  const el = document.createElement("span");
  el.className = "glyph";
  const [word, lang] = WORDS[(i * 5 + 1) % WORDS.length];
  el.textContent = word;
  const size = 34 + (i % 5) * 9;
  el.style.fontSize = size + "px";
  if (RTL.has(lang)) el.dir = "rtl";
  el.style.color = i % 2 ? "rgba(170,235,255,.82)" : "rgba(220,214,255,.82)";
  $("s8-glyphs").append(el);
  return { el, R: 720 + (i % 4) * 110, a0: (i / 14) * Math.PI * 2 + 0.22, d: (i % 5) * 0.012 };
});
const s8 = {
  flash: $("s8-flash"), lock: $("s8-lock"), mark: $("s8-mark"), tag: $("s8-tag"),
  rule: $("s8-rule"), url: $("s8-url"),
};
const s8Word = buildLetters($("s8-word"), "Verba");

function renderScene8(t) {
  for (const g of s8Glyphs) {
    const p = eIn(prog(t, 112.02 + g.d, 112.9 + g.d));
    const radius = g.R * (1 - p);
    const ang = g.a0 - (1 - p) * 0.9;
    const x = 960 + Math.cos(ang) * radius;
    const y = 540 + Math.sin(ang) * radius * 0.58;
    const o = eOut(prog(t, 111.95 + g.d, 112.22 + g.d)) * (1 - prog(t, 112.8 + g.d, 112.99 + g.d));
    g.el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${ang * 8}deg) scale(${lerp(1.05, 0.25, p)})`;
    g.el.style.opacity = String(o);
  }

  {
    const pe = prog(t, 112.7, 113.65);
    s8.flash.style.transform = `scale(${lerp(0.3, 2.8, eOut(pe))})`;
    s8.flash.style.opacity = String(pulse(t, 112.7, 113.65) * 0.95);
  }

  s8.lock.style.transform = `scale(${1 + 0.025 * prog(t, 113.0, 119.0)})`;
  {
    const mp = eOut(prog(t, 113.05, 113.9));
    const mo = eOut(prog(t, 113.05, 113.55));
    s8.mark.style.opacity = String(mo);
    s8.mark.style.transform = `translateY(${Math.sin((t - 113) * 0.8) * 5}px) scale(${lerp(0.55, 1, eOutBack(mp))})`;
    s8.mark.style.filter = `${mo < 0.999 ? `blur(${(1 - mo) * 16}px) ` : ""}drop-shadow(0 20px 50px rgba(91,82,250,.55))`;
  }
  s8Word.forEach((lt, i) => {
    const p = eOut(prog(t, 113.18 + i * 0.06, 113.72 + i * 0.06));
    lt.style.transform = `translateY(${(1 - p) * 72}%)`;
    lt.style.opacity = String(p);
    lt.style.filter = p < 0.999 ? `blur(${(1 - p) * 14}px)` : "none";
  });
  {
    const p = eOut(prog(t, 114.42, 115.1));
    s8.tag.style.opacity = String(p);
    s8.tag.style.letterSpacing = lerp(0.44, 0.3, p).toFixed(3) + "em";
    s8.tag.style.transform = `translateY(${(1 - p) * 16}px)`;
  }
  s8.rule.style.width = lerp(0, 260, eOut(prog(t, 115.8, 116.6))) + "px";
  s8.rule.style.opacity = String(eOut(prog(t, 115.8, 116.2)));
  {
    const p = eOut(prog(t, 115.95, 116.65));
    s8.url.style.opacity = String(p);
    s8.url.style.transform = `translateY(${(1 - p) * 18}px)`;
  }
}

/* ---------------------------------------------------------------- *
 * Global timeline
 * ---------------------------------------------------------------- */

const sceneEls = [...document.querySelectorAll(".scene")];
const RENDER = { sc1: renderScene1, sc2: renderScene2, sc3: renderScene3, sc4: renderScene4, sc5: renderScene5, sc6: renderScene6, sc7: renderScene7, sc8: renderScene8 };
const bugEl = $("bug"), blackEl = $("black");

function particleCfg(t) {
  let alpha = 0.85, speed = 1, converge = 0;
  if (t < 15) {
    if (t > 8.8 && t < 12.6) { const k = pulse(t, 8.8, 12.6); alpha += 0.35 * k; speed += 0.7 * k; }
  } else if (t >= 15 && t < 21.85) {
    speed = 1.1;
  } else if (t >= 21.85 && t < 23.3) {
    const k = pulse(t, 21.85, 23.3); alpha = lerp(0.85, 0.45, k); speed = lerp(1, 0.3, k);
  } else if (t >= 100 && t < 112) {
    alpha = 0.55; speed = 0.55;
  } else if (t >= 112 && t < 113.7) {
    converge = prog(t, 112.0, 112.86);
    speed = lerp(1.2, 2.4, converge); alpha = 1.0 + 0.2 * converge;
    if (t > 112.86) { alpha = 0.35; converge = 0; }
  } else if (t >= 113.7) {
    alpha = 0.9; speed = 0.7;
  }
  return { alpha, speed, converge };
}

const grainEl = $("grain");

function renderAt(t) {
  const frame = Math.round(t * 24);
  grainEl.style.backgroundPosition = `${frame % 3}px ${(frame * 7) % 3}px`;
  let active = null;
  for (const el of sceneEls) {
    const a = +el.dataset.start, b = +el.dataset.end;
    if (t < a - 0.001 || t > b + 0.001) {
      if (el.style.display !== "none") el.style.display = "none";
      continue;
    }
    el.style.display = "block";
    const fIn = a === 0 ? 1 : eInOut(prog(t, a, a + 0.45));
    const fOut = b >= 120 ? 1 : 1 - eInOut(prog(t, b - 0.45, b));
    el.style.opacity = String(Math.min(fIn, fOut));
    if (!active && t >= a && t < b) active = el.id;
  }
  setAtmosphere(t);
  drawParticles(t, particleCfg(t));
  if (active && RENDER[active]) RENDER[active](t);

  let bugO = 0;
  if (t >= 34.25 && t < 111.4) {
    bugO = Math.min(eOut(prog(t, 34.25, 34.9)), 1 - eInOut(prog(t, 110.8, 111.4))) * 0.92;
  }
  bugEl.style.opacity = String(bugO);

  let blk = 0;
  if (t < 1.2) blk = 1 - eInOut(prog(t, 0.05, 1.15));
  if (t > 118.6) blk = Math.max(blk, eInOut(prog(t, 118.6, 119.9)));
  blackEl.style.opacity = String(clamp01(blk));
}

window.__seek = (t) => { renderAt(t); return true; };
window.__duration = 120;
window.__errors = [];
window.addEventListener("error", (e) => window.__errors.push(String(e.message || e.target?.src || e)));

async function boot() {
  const zoom = Number(new URLSearchParams(location.search).get("zoom") || 1);
  if (Number.isFinite(zoom) && zoom !== 1) document.documentElement.style.zoom = String(zoom);
  const fontLoad = Promise.all([
    document.fonts.load('800 100px "Inter"'),
    document.fonts.load('400 40px "Inter"'),
    document.fonts.load('600 40px "Inter"'),
    document.fonts.load('italic 400 80px "Instrument Serif"'),
  ]).then(() => document.fonts.ready).catch(() => {});
  await Promise.race([fontLoad, new Promise((r) => setTimeout(r, 9000))]);
  await Promise.all([...document.images].map((img) => {
    if (img.complete) return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
    return new Promise((res) => { img.onload = img.onerror = () => res(); });
  }));
  window.__font = {
    inter: document.fonts.check('800 80px "Inter"'),
    serif: document.fonts.check('italic 400 60px "Instrument Serif"'),
  };
  renderAt(0);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__ready = true;
}
boot();
