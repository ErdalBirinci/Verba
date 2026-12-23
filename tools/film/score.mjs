// Procedural cinematic score and sound design for the 120 s Verba launch film.
// Everything is synthesised in JavaScript at 48 kHz; there are no samples, loops
// or third-party recordings, so the music carries no outside licence.
// 96 BPM, 48 bars of 2.5 s. Chords follow the film's eight scenes.
import { writeFileSync } from "node:fs";

export const SR = 48000;
export const DURATION = 120;
const N = SR * DURATION;
const TAU = Math.PI * 2;
const BEAT = 60 / 96;
const BAR = BEAT * 4;
const S16 = BEAT / 4;

let rngState = 0x5eed1234;
const noise = () => {
  rngState = (rngState * 1664525 + 1013904223) >>> 0;
  return (rngState / 2147483648) - 1;
};
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const panGains = (pan) => {
  const a = (pan + 1) * 0.25 * Math.PI;
  return [Math.cos(a), Math.sin(a)];
};
const polyBlep = (p, dt) => {
  if (p < dt) { const x = p / dt; return x + x - x * x - 1; }
  if (p > 1 - dt) { const x = (p - 1) / dt; return x * x + x + x + 1; }
  return 0;
};

/* ---------------------------------------------------------------- *
 * Voices (each takes target buses, so the same code drives music and SFX)
 * ---------------------------------------------------------------- */

function padNote(L, R, revL, revR, start, dur, note, gain, pan, cutoff, attack = 0.6, release = 1.1) {
  const f = midi(note);
  const n0 = Math.round(start * SR);
  const n1 = Math.min(N, Math.round((start + dur + release) * SR));
  const dets = [-7, 0, 7];
  const ph = [0.13, 0.41, 0.77];
  const [gl, gr] = panGains(pan);
  let l1 = 0, l2 = 0, r1 = 0, r2 = 0;
  const a = 1 - Math.exp(-TAU * cutoff / SR);
  for (let i = 0; i < n1 - n0; i++) {
    const t = i / SR;
    let sL = 0, sR = 0;
    for (let k = 0; k < 3; k++) {
      const dt = (f * 2 ** (dets[k] / 1200)) / SR;
      ph[k] += dt;
      if (ph[k] >= 1) ph[k] -= 1;
      const v = 2 * ph[k] - 1 - polyBlep(ph[k], dt);
      if (k === 0) sL += v; else if (k === 2) sR += v; else { sL += v * 0.7; sR += v * 0.7; }
    }
    const lfo = 0.86 + 0.14 * Math.sin(TAU * 0.11 * t + note * 0.7);
    const lin = t < attack ? t / attack : t < dur ? 1 : Math.max(0, 1 - (t - dur) / release);
    const env = lin * lin * (3 - 2 * lin);
    l1 += a * (sL * lfo - l1); l2 += a * (l1 - l2);
    r1 += a * (sR * lfo - r1); r2 += a * (r1 - r2);
    const idx = n0 + i;
    const vl = l2 * env * gain * gl, vr = r2 * env * gain * gr;
    L[idx] += vl; R[idx] += vr;
    revL[idx] += vl * 0.5; revR[idx] += vr * 0.5;
  }
}

function piano(L, R, revL, revR, start, note, gain, pan, decay = 2.2) {
  const f = midi(note);
  const dur = Math.min(decay * 1.8, 5);
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(dur * SR));
  const [gl, gr] = panGains(pan);
  const parts = [[1, 1.0, 1.0], [2, 0.46, 1.8], [3, 0.24, 2.8], [4, 0.13, 4.0], [5, 0.07, 5.4], [6, 0.04, 7.0]]
    .map(([h, amp, rate]) => ({ w: TAU * f * h * (1 + 0.0004 * h * h), amp, rate }));
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let v = 0;
    for (const p of parts) v += p.amp * Math.exp(-t * p.rate / decay * 1.6) * Math.sin(p.w * t);
    if (t < 0.012) v += noise() * 0.12 * (1 - t / 0.012);
    const e = Math.min(1, t / 0.005) * Math.min(1, (dur - t) / 0.25) * gain;
    const idx = n0 + i;
    const vl = v * e * gl, vr = v * e * gr;
    L[idx] += vl; R[idx] += vr;
    revL[idx] += vl * 0.55; revR[idx] += vr * 0.55;
  }
}

function pluck(L, R, revL, revR, start, note, gain, pan, dur = 0.42, bright = 1) {
  const f = midi(note);
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(dur * SR));
  const [gl, gr] = panGains(pan);
  let ph = 0, ph2 = 0, lp1 = 0, lp2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const dt = f / SR;
    ph += dt; if (ph >= 1) ph -= 1;
    const saw = 2 * ph - 1 - polyBlep(ph, dt);
    ph2 += dt * 0.5; if (ph2 >= 1) ph2 -= 1;
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 5.6 / dur);
    const fc = 480 + 3600 * bright * Math.exp(-t * 17);
    const a = 1 - Math.exp(-TAU * fc / SR);
    lp1 += a * (saw * 0.7 + Math.sin(TAU * ph2) * 0.35 - lp1);
    lp2 += a * (lp1 - lp2);
    const v = lp2 * env * gain;
    const idx = n0 + i;
    L[idx] += v * gl; R[idx] += v * gr;
    revL[idx] += v * gl * 0.4; revR[idx] += v * gr * 0.4;
  }
}

function bell(L, R, revL, revR, start, note, gain, pan, decay = 2.4) {
  const f = midi(note);
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(decay * 2 * SR));
  const [gl, gr] = panGains(pan);
  const parts = [[1, 1, 1], [2.01, 0.34, 1.7], [3.02, 0.17, 2.4], [4.2, 0.07, 3.1]];
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let v = 0;
    for (const [h, a, r] of parts) v += a * Math.sin(TAU * f * h * t) * Math.exp(-t * r * 1.4 / decay);
    v *= Math.min(1, t / 0.004) * gain;
    const idx = n0 + i;
    L[idx] += v * gl; R[idx] += v * gr;
    revL[idx] += v * gl * 0.9; revR[idx] += v * gr * 0.9;
  }
}

function blip(L, R, revL, revR, start, freq, dur, gain, pan = 0, send = 0.2) {
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(dur * SR));
  const [gl, gr] = panGains(pan);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 6 / dur);
    const v = Math.sin(TAU * freq * t) * env * gain;
    L[n0 + i] += v * gl; R[n0 + i] += v * gr;
    revL[n0 + i] += v * gl * send; revR[n0 + i] += v * gr * send;
  }
}

function chime(L, R, revL, revR, start, notes, gain, pan = 0, decay = 0.9) {
  notes.forEach((note, i) => {
    bell(L, R, revL, revR, start + i * 0.07, note, gain * (1 - i * 0.12), pan + (i - 1) * 0.18, decay);
  });
}

function bassNote(L, R, start, dur, note, gain) {
  const f = midi(note);
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round((dur + 0.05) * SR));
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.012) * Math.exp(-t * (1.1 / Math.max(0.2, dur)) * 0.9) * Math.min(1, Math.max(0, (dur + 0.05 - t) / 0.04));
    const v = (Math.sin(TAU * f * t) * 0.85 + Math.sin(TAU * f * 2 * t) * 0.16 + Math.sin(TAU * f * 3 * t) * 0.05) * env * gain;
    L[n0 + i] += v; R[n0 + i] += v;
  }
}

function kick(L, R, start, gain) {
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(0.36 * SR));
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    ph += (TAU * (44 + 100 * Math.exp(-t * 34))) / SR;
    const env = Math.exp(-t * 13) * Math.min(1, t / 0.002);
    const click = t < 0.004 ? noise() * 0.5 * (1 - t / 0.004) : 0;
    const v = (Math.sin(ph) * env + click) * gain;
    L[n0 + i] += v; R[n0 + i] += v;
  }
}

function noiseHit(L, R, revL, revR, start, dur, gain, pan = 0, { hp = 800, lp = 6000, attack = 0.002, decay = 10, send = 0.18 } = {}) {
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(dur * SR));
  const [gl, gr] = panGains(pan);
  const ah = Math.exp(-TAU * hp / SR), al = 1 - Math.exp(-TAU * lp / SR);
  let h = 0, l = 0, prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const x = noise();
    h = ah * (h + x - prev); prev = x;
    l += al * (h - l);
    const env = Math.min(1, t / attack) * Math.exp(-t * (decay / dur) * 2.2);
    const v = l * env * gain;
    L[n0 + i] += v * gl; R[n0 + i] += v * gr;
    revL[n0 + i] += v * gl * send; revR[n0 + i] += v * gr * send;
  }
}

function clap(L, R, revL, revR, start, gain, pan = 0) {
  const opts = { hp: 900, lp: 3600, attack: 0.003, decay: 5.5, send: 0.32 };
  noiseHit(L, R, revL, revR, start, 0.2, gain, pan, opts);
  noiseHit(L, R, revL, revR, start + 0.011, 0.17, gain * 0.7, pan, opts);
  noiseHit(L, R, revL, revR, start + 0.024, 0.15, gain * 0.55, pan, opts);
  blip(L, R, revL, revR, start, 185, 0.1, gain * 0.45, pan, 0.2);
}

function riser(L, R, revL, revR, start, dur, gain, up = true) {
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(dur * SR));
  let ph = 0, lp = 0;
  for (let i = 0; i < len; i++) {
    const p = i / len;
    const nz = noise();
    const fc = up ? 320 * 19 ** p : 6200 * 0.09 ** p;
    const a = 1 - Math.exp(-TAU * Math.min(0.45, (fc / SR) * 6) * 2);
    lp += a * (nz - lp);
    ph += (TAU * (up ? 110 * 5 ** p : 110 * 0.3 ** p)) / SR;
    const env = Math.sin(Math.PI * Math.min(1, p * 1.01)) ** 0.55 * (up ? 0.4 + 0.6 * p : 1 - 0.5 * p);
    const v = (lp * 0.72 + Math.sin(ph) * 0.15) * env * gain;
    const pan = Math.sin(p * Math.PI) * 0.3;
    L[n0 + i] += v * (1 - pan * 0.5); R[n0 + i] += v * (1 + pan * 0.5);
    revL[n0 + i] += v * 0.45; revR[n0 + i] += v * 0.45;
  }
}

function impact(L, R, revL, revR, start, gain) {
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(2.6 * SR));
  let ph = 0, lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    ph += (TAU * (34 + 46 * Math.exp(-t * 7))) / SR;
    lp += 0.02 * (noise() - lp);
    const v = (Math.sin(ph) * Math.exp(-t * 1.5) * Math.min(1, t / 0.004) * 0.95 + lp * Math.exp(-t * 1.8) * (1 - Math.exp(-t * 26)) * 1.5) * gain;
    L[n0 + i] += v; R[n0 + i] += v;
    revL[n0 + i] += v * 0.4; revR[n0 + i] += v * 0.4;
  }
}

function whoosh(L, R, revL, revR, start, dur, gain, f0 = 500, f1 = 4200, pan = 0) {
  const n0 = Math.round(start * SR);
  const len = Math.min(N - n0, Math.round(dur * SR));
  let lp = 0, hp = 0, prev = 0;
  for (let i = 0; i < len; i++) {
    const p = i / len;
    const fc = f0 * (f1 / f0) ** p;
    const a = 1 - Math.exp(-TAU * Math.min(0.4, (fc / SR) * 5) * 2);
    lp += a * (noise() - lp);
    hp = 0.985 * (hp + lp - prev);
    prev = lp;
    const env = Math.sin(Math.PI * p) ** 1.4;
    const v = hp * env * gain;
    const pg = panGains(pan + Math.sin(p * Math.PI) * 0.35);
    L[n0 + i] += v * pg[0]; R[n0 + i] += v * pg[1];
    revL[n0 + i] += v * pg[0] * 0.3; revR[n0 + i] += v * pg[1] * 0.3;
  }
}

/* ---------------------------------------------------------------- *
 * Reverb + delay + master
 * ---------------------------------------------------------------- */

function reverbChannel(input, out, delays, apDelays, fb = 0.84, damp = 0.3) {
  const combs = delays.map((d) => ({ buf: new Float32Array(d), i: 0, f: 0 }));
  const aps = apDelays.map((d) => ({ buf: new Float32Array(d), i: 0 }));
  for (let i = 0; i < N; i++) {
    const x = input[i] * 0.32;
    let y = 0;
    for (const cb of combs) {
      const o = cb.buf[cb.i];
      cb.f = o * (1 - damp) + cb.f * damp;
      cb.buf[cb.i] = x + cb.f * fb;
      if (++cb.i >= cb.buf.length) cb.i = 0;
      y += o;
    }
    for (const ap of aps) {
      const o = ap.buf[ap.i];
      const v = y + o * 0.5;
      ap.buf[ap.i] = v;
      y = o - v * 0.5;
      if (++ap.i >= ap.buf.length) ap.i = 0;
    }
    out[i] += y;
  }
}

function addDelay(L, R, inL, inR, timeSec, fb, wet) {
  const d = Math.round(timeSec * SR);
  const bl = new Float32Array(d), br = new Float32Array(d);
  let idx = 0;
  for (let i = 0; i < N; i++) {
    const ol = bl[idx], orr = br[idx];
    L[i] += ol * wet; R[i] += orr * wet;
    bl[idx] = inL[i] + orr * fb;
    br[idx] = inR[i] + ol * fb;
    if (++idx >= d) idx = 0;
  }
}

function finish(L, R, peak = 0.9, fadeIn = 0.6, fadeOutStart = 118.4, fadeOutLen = 1.6) {
  let max = 0, bad = 0;
  for (let i = 0; i < N; i++) {
    if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) { bad += 1; continue; }
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > max) max = a;
  }
  if (bad) throw new Error(`score contains ${bad} non-finite samples`);
  const g = max > 0 ? peak / max : 1;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    let env = g;
    if (t < fadeIn) env *= t / fadeIn;
    if (t > fadeOutStart) env *= Math.max(0, 1 - (t - fadeOutStart) / fadeOutLen);
    L[i] *= env; R[i] *= env;
  }
  return { rawPeak: Number(max.toFixed(3)), gain: Number(g.toFixed(3)) };
}

export function writeWav(path, L, R) {
  const buf = Buffer.alloc(44 + N * 4);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) {
    const l = Math.max(-1, Math.min(1, L[i]));
    const r = Math.max(-1, Math.min(1, R[i]));
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 46 + i * 4);
  }
  writeFileSync(path, buf);
}

/* ---------------------------------------------------------------- *
 * Composition
 * ---------------------------------------------------------------- */

const CH = {
  Am: { root: 33, pad: [45, 52, 57, 60, 64], arp: [57, 60, 64, 69, 72, 76, 81, 76, 72, 69, 64, 60], motif: [76, 81, 84, 83, 81] },
  F: { root: 29, pad: [41, 48, 53, 57, 60, 64], arp: [53, 57, 60, 65, 69, 72, 77, 72, 69, 65, 60, 57], motif: [72, 77, 81, 79, 77] },
  C: { root: 36, pad: [48, 55, 60, 64, 67, 72], arp: [60, 64, 67, 72, 76, 79, 84, 79, 76, 72, 67, 64], motif: [76, 79, 84, 83, 79] },
  G: { root: 31, pad: [43, 50, 55, 59, 62, 67], arp: [55, 59, 62, 67, 71, 74, 79, 74, 71, 67, 62, 59], motif: [74, 79, 83, 81, 79] },
  Dm: { root: 38, pad: [50, 57, 62, 65, 69], arp: [62, 65, 69, 74, 77, 81, 86, 81, 77, 74, 69, 65], motif: [74, 77, 81, 79, 77] },
  E: { root: 40, pad: [52, 59, 64, 68, 71], arp: [64, 68, 71, 76, 80, 83, 88, 83, 80, 76, 71, 68], motif: [76, 80, 83, 81, 80] },
  Es: { root: 40, pad: [52, 57, 59, 64, 69], arp: [64, 69, 71, 76, 81, 83, 88, 83, 81, 76, 71, 69], motif: [76, 81, 83, 81, 76] },
  Fm9: { root: 29, pad: [41, 48, 53, 57, 60, 64, 67], arp: [65, 69, 72, 76, 79, 84, 88, 84, 79, 76, 72, 69], motif: [72, 76, 79, 81, 84] },
  C9: { root: 36, pad: [48, 55, 62, 64, 67, 72], arp: [62, 67, 72, 74, 76, 79, 84, 79, 76, 74, 72, 67], motif: [76, 79, 84, 86, 84] },
};
const PLAN = [
  "Am", "Am", "F", "F", "Dm", "Es",
  "Dm", "Dm", "Am", "Am", "F", "E",
  "C", "G", "Am", "F", "C", "G",
  "F", "C", "G", "Am", "F", "C", "G", "G",
  "Am", "F", "C", "G", "Am", "F", "C", "G",
  "F", "C", "G", "Am", "F", "C",
  "Fm9", "C9", "Am", "G", "Fm9",
  "C", "G", "C",
];
const FROZEN = (t) => t >= 21.8 && t < 23.45;

export function renderScore() {
  const bus2 = () => [new Float32Array(N), new Float32Array(N)];
  const [padL, padR] = bus2();
  const [keyL, keyR] = bus2();
  const [bassL, bassR] = bus2();
  const [drumL, drumR] = bus2();
  const [revL, revR] = bus2();
  const [sfxL, sfxR] = bus2();
  const [sfxRevL, sfxRevR] = bus2();

  for (let b = 0; b < PLAN.length; b++) {
    const chord = CH[PLAN[b]];
    const t0 = b * BAR;
    const scene = b < 6 ? 1 : b < 12 ? 2 : b < 18 ? 3 : b < 26 ? 4 : b < 34 ? 5 : b < 40 ? 6 : b < 45 ? 7 : 8;

    /* Pad + sub */
    const padNotes = scene === 1 || scene === 7 ? chord.pad.slice(0, 4) : chord.pad;
    const padGain = scene === 1 ? 0.05 : scene === 7 ? 0.048 : scene === 8 ? 0.062 : 0.054;
    const cutoff = scene === 1 ? 850 : scene === 2 ? 1050 : scene === 3 ? 1750 : scene === 4 || scene === 5 ? 1450 : scene === 6 ? 1900 : scene === 7 ? 950 : 2300;
    padNotes.forEach((n, i) => {
      padNote(padL, padR, revL, revR, t0, BAR + 0.1, n, padGain, ((i % 2 ? 1 : -1) * (0.15 + i * 0.08)), cutoff + i * 60, scene === 7 ? 0.9 : 0.55, 1.15);
    });
    if (scene === 1 || scene === 2 || scene === 7 || scene === 8) {
      bassNote(bassL, bassR, t0, BAR * 0.96, chord.root - 12, scene === 8 ? 0.2 : 0.15);
    }

    /* Bass pulse in the groove scenes */
    if (scene >= 2 && scene <= 6) {
      for (let s = 0; s < 8; s++) {
        const t = t0 + s * S16 * 2;
        if (FROZEN(t)) continue;
        const note = s === 2 || s === 6 ? chord.root + 12 : chord.root;
        const g = scene === 2 ? 0.12 : scene === 3 ? 0.17 : 0.2;
        bassNote(bassL, bassR, t, 0.205, note, g);
      }
    }

    /* Drums */
    if (scene >= 3 && scene <= 6) {
      const steps = scene === 3 ? [0, 8] : [0, 8];
      for (const s of steps) {
        const t = t0 + s * S16;
        if (!FROZEN(t)) kick(drumL, drumR, t, scene === 3 ? 0.26 : 0.4);
      }
      if (scene >= 4) {
        for (const s of b % 2 ? [6, 14] : [11]) {
          const t = t0 + s * S16;
          if (!FROZEN(t)) kick(drumL, drumR, t, 0.22);
        }
      }
      if (scene >= 4) {
        for (const s of [4, 12]) {
          const t = t0 + s * S16;
          if (!FROZEN(t)) clap(drumL, drumR, revL, revR, t, scene === 4 ? 0.1 : 0.115, 0.06);
        }
      }
      if (scene === 2) {
        for (const s of [2, 6, 10, 14]) {
          const t = t0 + s * S16;
          if (!FROZEN(t)) noiseHit(drumL, drumR, revL, revR, t, 0.05, 0.05, s % 4 ? 0.25 : -0.25, { hp: 2200, lp: 7500, decay: 14, send: 0.14 });
        }
        for (const s of [0, 8]) {
          const t = t0 + s * S16;
          if (!FROZEN(t)) kick(drumL, drumR, t, 0.14);
        }
      }
      const hatEvery = scene === 3 ? 2 : 1;
      for (let s = 0; s < 16; s += hatEvery) {
        const t = t0 + s * S16;
        if (FROZEN(t)) continue;
        const g = scene === 3 ? 0.018 : s % 4 === 2 ? 0.034 : s % 2 ? 0.014 : 0.024;
        noiseHit(drumL, drumR, revL, revR, t, 0.055, g, s % 2 ? 0.28 : -0.22, { hp: 7000, lp: 15000, decay: 15, send: 0.1 });
      }
      if (scene >= 5) {
        for (const s of [6, 14]) {
          const t = t0 + s * S16;
          if (!FROZEN(t)) noiseHit(drumL, drumR, revL, revR, t, 0.2, 0.034, s === 6 ? 0.3 : -0.3, { hp: 6200, lp: 14000, decay: 4.5, send: 0.22 });
        }
      }
      if (scene === 6) {
        for (let s = 0; s < 16; s++) {
          noiseHit(drumL, drumR, revL, revR, t0 + s * S16, 0.045, s % 2 ? 0.012 : 0.02, 0.34, { hp: 5200, lp: 12000, decay: 14, send: 0.12 });
        }
      }
    }

    /* Arpeggio */
    if ((scene === 2 && b >= 8) || scene === 3 || scene === 4 || scene === 5 || scene === 6 || scene === 8) {
      const stepEvery = scene === 2 ? 2 : 1;
      const octave = scene === 6 ? 12 : 0;
      for (let s = 0; s < 16; s += stepEvery) {
        const t = t0 + s * S16;
        if (FROZEN(t)) continue;
        const idx = (s / stepEvery) % 12;
        const note = chord.arp[idx] + octave;
        const vel = [0.052, 0.03, 0.04, 0.03][s % 4];
        const g = scene === 2 ? 0.03 : scene === 3 ? 0.042 : scene === 8 ? 0.04 : 0.05;
        pluck(keyL, keyR, revL, revR, t, note, vel / 0.05 * g, s % 2 ? 0.35 : -0.35, 0.4, scene === 6 ? 1.15 : 1);
      }
    }

    /* Piano */
    if (scene === 1 || scene === 7) {
      const beats = scene === 7 && b === 44 ? [0, 1.5, 2.5] : [0, 1.5, 2.5, 3.25];
      beats.forEach((beat, i) => {
        piano(keyL, keyR, revL, revR, t0 + beat * BEAT, chord.motif[i % chord.motif.length] - 12, 0.105, i % 2 ? 0.35 : -0.3, 2.7);
      });
      if (scene === 1 && b >= 2 && b <= 5) {
        bell(keyL, keyR, revL, revR, t0 + 2 * BEAT, chord.arp[5] + 12, 0.022, b % 2 ? 0.4 : -0.4, 2.8);
      }
    } else if (scene === 2) {
      if (!FROZEN(t0)) {
        const notes = b % 2 ? [chord.motif[2]] : [chord.motif[0], chord.motif[3]];
        notes.forEach((n, i) => piano(keyL, keyR, revL, revR, t0 + (i ? 2.5 : 0) * BEAT, n - 12, 0.09, i ? 0.3 : -0.3, 1.8));
      }
    } else if (scene >= 3 && scene <= 6) {
      const beats = scene === 3 ? [0, 0.75, 1.5, 2.25, 3.0] : b % 2 === 0 ? [0, 0.75, 1.5, 2.25, 3.0] : [0.75, 2.25, 3.25];
      const pick = scene === 3 || b % 2 === 0 ? [0, 1, 2, 3, 4] : [2, 3, 4];
      beats.forEach((beat, i) => {
        const t = t0 + beat * BEAT;
        if (FROZEN(t)) return;
        piano(keyL, keyR, revL, revR, t, chord.motif[pick[i]], scene === 3 ? 0.115 : 0.1, i % 2 ? 0.3 : -0.28, 2.2);
      });
      piano(keyL, keyR, revL, revR, t0, chord.pad[0] + 12, 0.075, 0, 2.0);
      if (scene === 5 || scene === 6) {
        bell(keyL, keyR, revL, revR, t0 + 1 * BEAT, chord.motif[2] + 12, scene === 6 ? 0.04 : 0.048, 0.3, 2.4);
        bell(keyL, keyR, revL, revR, t0 + 3 * BEAT, chord.motif[4] + 12, 0.036, -0.3, 2.4);
      }
      if (scene === 3) {
        bell(keyL, keyR, revL, revR, t0 + 2.5 * BEAT, chord.arp[6] + 12, 0.026, 0.35, 2.8);
      }
    } else if (scene === 8) {
      if (b === 45) {
        const run = [...chord.arp.slice(0, 7), chord.arp[0] + 12];
        run.forEach((n, i) => piano(keyL, keyR, revL, revR, t0 + i * S16, n, 0.09, i % 2 ? 0.3 : -0.3, 2.4));
      } else {
        [0, 1, 2, 3, 4].forEach((k, i) => piano(keyL, keyR, revL, revR, t0 + [0, 0.75, 1.5, 2.25, 3.0][i] * BEAT, chord.motif[k], 0.1, i % 2 ? 0.3 : -0.3, 2.6));
      }
      [0, 1, 2].forEach((k) => piano(keyL, keyR, revL, revR, t0 + k * 1.5 * BEAT, chord.pad[k] + 12, 0.08, 0, 2.8));
    }
  }

  /* Calm passage in scene 2: sustained hold under the freeze */
  padNote(padL, padR, revL, revR, 21.8, 1.7, 57, 0.05, -0.2, 900, 0.3, 1.0);
  padNote(padL, padR, revL, revR, 21.8, 1.7, 64, 0.04, 0.2, 900, 0.3, 1.0);

  /* Scene 7: sparse bells on the privacy list */
  [[40, 1.5, 76], [42, 1.0, 72], [44, 0.5, 79]].forEach(([b, beat, note]) => {
    bell(keyL, keyR, revL, revR, b * BAR + beat * BEAT, note + 12, 0.034, b % 2 ? -0.35 : 0.35, 2.8);
  });

  /* Finale bells and punctuation */
  bell(keyL, keyR, revL, revR, 112.5, 84, 0.06, 0.25, 3.0);
  bell(keyL, keyR, revL, revR, 112.6, 79, 0.05, -0.25, 3.0);
  bell(keyL, keyR, revL, revR, 115.0, 83, 0.05, 0.3, 2.8);
  bell(keyL, keyR, revL, revR, 117.5, 84, 0.065, 0, 3.2);
  bell(keyL, keyR, revL, revR, 117.62, 88, 0.05, 0.3, 3.2);
  bell(keyL, keyR, revL, revR, 117.74, 91, 0.04, -0.3, 3.2);
  bell(keyL, keyR, revL, revR, 113.5, 91, 0.035, 0.35, 2.6);
  bell(keyL, keyR, revL, revR, 113.72, 96, 0.028, -0.3, 2.6);

  /* Risers and impacts */
  riser(padL, padR, revL, revR, 13.7, 1.3, 0.16);
  riser(padL, padR, revL, revR, 28.6, 1.4, 0.3);
  riser(padL, padR, revL, revR, 43.7, 1.3, 0.15);
  riser(padL, padR, revL, revR, 63.7, 1.3, 0.15);
  riser(padL, padR, revL, revR, 83.7, 1.3, 0.15);
  riser(padL, padR, revL, revR, 98.8, 1.2, 0.085);
  riser(padL, padR, revL, revR, 110.7, 1.8, 0.26);
  riser(padL, padR, revL, revR, 21.8, 0.55, 0.16, false);
  riser(padL, padR, revL, revR, 22.65, 0.9, 0.1, true);
  impact(padL, padR, revL, revR, 23.5, 0.14);
  impact(padL, padR, revL, revR, 30.0, 0.52);
  impact(padL, padR, revL, revR, 45.0, 0.32);
  impact(padL, padR, revL, revR, 65.0, 0.34);
  impact(padL, padR, revL, revR, 85.0, 0.32);
  impact(padL, padR, revL, revR, 100.0, 0.14);
  impact(padL, padR, revL, revR, 112.5, 0.56);
  impact(padL, padR, revL, revR, 115.0, 0.18);
  impact(padL, padR, revL, revR, 117.5, 0.26);

  /* ---------------- Sound design (separate stem) ---------------- */
  const S = (fn) => fn(sfxL, sfxR, sfxRevL, sfxRevR);
  // Scene 1
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 0.8, 1.0, 0.05, 300, 1500);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 4.35, 0.7, 0.07, 500, 2400);
  [5.0, 5.3, 5.65, 6.0, 6.35, 6.7, 7.0, 7.3].forEach((t, i) => {
    blip(sfxL, sfxR, sfxRevL, sfxRevR, t, 900 + (i % 4) * 170, 0.12, 0.055, i % 2 ? 0.4 : -0.4, 0.35);
  });
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 8.9, 0.7, 0.09, 700, 5200);
  impact(sfxL, sfxR, sfxRevL, sfxRevR, 12.25, 0.12);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 12.5, [84, 91], 0.035, 0.1, 1.4);
  // Scene 2
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 15.0, 0.6, 0.08, 400, 2600);
  [16.5, 17.2, 17.8, 18.3, 18.72].forEach((t, i) => whoosh(sfxL, sfxR, sfxRevL, sfxRevR, t, 0.42, 0.075, i % 2 ? 2200 : 600, i % 2 ? 600 : 2800, i % 2 ? 0.3 : -0.3));
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 19.15, 1.2, 0.08, 500, 4600);
  impact(sfxL, sfxR, sfxRevL, sfxRevR, 21.82, 0.2);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 23.55, [79, 86], 0.04, 0, 1.2);
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 23.78, 1240, 0.1, 0.03, -0.3);
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 24.28, 1560, 0.1, 0.03, 0.3);
  // Scene 3
  impact(sfxL, sfxR, sfxRevL, sfxRevR, 30.0, 0.46);
  [30.55, 30.72, 30.9, 31.07, 31.25].forEach((t, i) => bell(sfxL, sfxR, sfxRevL, sfxRevR, t, [79, 84, 88, 91, 96][i], 0.045, i % 2 ? 0.4 : -0.4, 1.6));
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 31.95, [84, 91], 0.035, 0, 1.3);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 33.65, 0.75, 0.07, 500, 2600);
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 36.28, 1100, 0.09, 0.03, -0.2);
  noiseHit(sfxL, sfxR, sfxRevL, sfxRevR, 37.0, 0.03, 0.085, 0, { hp: 1500, lp: 6500, attack: 0.0008, decay: 16, send: 0.05 });
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 37.02, 520, 0.06, 0.05, 0, 0.1);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 37.22, [88, 95], 0.04, 0.15, 0.9);
  // Scene 4
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 45.0, 0.6, 0.07, 500, 2400);
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 45.65, 1180, 0.07, 0.025, 0.2);
  noiseHit(sfxL, sfxR, sfxRevL, sfxRevR, 46.82, 0.03, 0.085, 0, { hp: 1500, lp: 6500, attack: 0.0008, decay: 16, send: 0.05 });
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 46.84, 520, 0.06, 0.05, 0, 0.1);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 47.12, [88, 95], 0.04, 0.15, 0.9);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 49.35, 0.55, 0.07, 600, 2600);
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 49.85, 1050, 0.07, 0.025, 0.1);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 50.45, [81, 88], 0.038, -0.1, 0.9);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 51.95, 0.55, 0.07, 600, 2800);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 52.55, 1.7, 0.06, 400, 3000);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 54.25, [79, 86], 0.035, 0, 1.0);
  noiseHit(sfxL, sfxR, sfxRevL, sfxRevR, 56.05, 0.03, 0.085, 0, { hp: 1400, lp: 6000, attack: 0.0008, decay: 16, send: 0.05 });
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 57.5, 0.7, 0.075, 2800, 400);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 58.05, [76, 83], 0.035, 0, 1.1);
  [61.28, 61.45, 61.62].forEach((t, i) => blip(sfxL, sfxR, sfxRevL, sfxRevR, t, 1000 + i * 180, 0.1, 0.032, (i - 1) * 0.3, 0.25));
  // Scene 5
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 65.0, 0.6, 0.07, 450, 2400);
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 65.42, 980, 0.08, 0.03, 0.1);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 69.42, 0.5, 0.07, 600, 2600);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 71.78, 0.5, 0.07, 600, 2800);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 78.72, [84, 88, 91], 0.04, 0, 1.3);
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 78.55, 0.7, 0.07, 500, 3000);
  [79.18, 79.33, 79.48].forEach((t, i) => blip(sfxL, sfxR, sfxRevL, sfxRevR, t, 1000 + i * 180, 0.1, 0.032, (i - 1) * 0.3, 0.25));
  // Scene 6
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 85.0, 0.6, 0.07, 500, 2600);
  [87.38, 88.62, 89.86].forEach((t, i) => {
    noiseHit(sfxL, sfxR, sfxRevL, sfxRevR, t, 0.03, 0.075, 0.2, { hp: 1500, lp: 6500, attack: 0.0008, decay: 16, send: 0.05 });
    blip(sfxL, sfxR, sfxRevL, sfxRevR, t + 0.01, 760 + i * 200, 0.08, 0.04, 0.2, 0.15);
  });
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 90.9, 0.9, 0.09, 400, 4200);
  [91.42, 91.62, 91.82, 92.02].forEach((t, i) => bell(sfxL, sfxR, sfxRevL, sfxRevR, t, [79, 84, 88, 91][i], 0.035, i % 2 ? 0.4 : -0.4, 1.8));
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 94.15, 0.6, 0.08, 600, 3200);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 94.42, [84, 91], 0.038, 0, 1.2);
  // Scene 7
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 100.1, 1.4, 0.045, 250, 900);
  [103.58, 103.98, 104.38, 104.78].forEach((t, i) => whoosh(sfxL, sfxR, sfxRevL, sfxRevR, t, 0.5, 0.04, 1800, 350, i % 2 ? 0.35 : -0.35));
  blip(sfxL, sfxR, sfxRevL, sfxRevR, 104.55, 880, 0.09, 0.03, 0.25);
  [105.4, 106.34, 107.38, 108.46, 109.4].forEach((t, i) => {
    blip(sfxL, sfxR, sfxRevL, sfxRevR, t, 660 + i * 85, 0.12, 0.04, -0.2, 0.15);
    noiseHit(sfxL, sfxR, sfxRevL, sfxRevR, t, 0.025, 0.03, -0.2, { hp: 1800, lp: 6000, attack: 0.001, decay: 18, send: 0.05 });
  });
  // Scene 8
  whoosh(sfxL, sfxR, sfxRevL, sfxRevR, 112.0, 0.9, 0.12, 350, 5600);
  impact(sfxL, sfxR, sfxRevL, sfxRevR, 112.5, 0.5);
  [112.56, 112.74, 112.92, 113.1, 113.28].forEach((t, i) => bell(sfxL, sfxR, sfxRevL, sfxRevR, t, [79, 84, 88, 91, 96][i], 0.045, i % 2 ? 0.4 : -0.4, 1.8));
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 114.5, [84, 91], 0.036, 0, 1.4);
  chime(sfxL, sfxR, sfxRevL, sfxRevR, 116.02, [79, 84, 91], 0.04, 0, 1.6);

  /* ---------------- Buses -> mix ---------------- */
  const wetL = new Float32Array(N), wetR = new Float32Array(N);
  reverbChannel(revL, wetL, [1557, 1617, 1491, 1422, 1277, 1356], [225, 556, 441]);
  reverbChannel(revR, wetR, [1617, 1557, 1491, 1422, 1356, 1277], [248, 579, 464]);
  for (let i = 0; i < N; i++) {
    padL[i] += keyL[i] + bassL[i] + drumL[i] + wetL[i] * 0.95;
    padR[i] += keyR[i] + bassR[i] + drumR[i] + wetR[i] * 0.95;
  }
  addDelay(padL, padR, keyL, keyR, S16 * 3, 0.3, 0.14);

  const sfxWetL = new Float32Array(N), sfxWetR = new Float32Array(N);
  reverbChannel(sfxRevL, sfxWetL, [1301, 1429, 1187, 1511], [211, 487]);
  reverbChannel(sfxRevR, sfxWetR, [1367, 1481, 1231, 1543], [233, 521]);
  for (let i = 0; i < N; i++) {
    sfxL[i] += sfxWetL[i] * 0.85;
    sfxR[i] += sfxWetR[i] * 0.85;
  }

  const musicStats = finish(padL, padR, 0.9, 0.7, 118.4, 1.6);
  const sfxStats = finish(sfxL, sfxR, 0.8, 0.3, 118.6, 1.4);
  console.log(`[score] raw peaks music=${musicStats.rawPeak} sfx=${sfxStats.rawPeak}, scaled to 0.9 / 0.8`);
  return { musicL: padL, musicR: padR, sfxL, sfxR };
}
