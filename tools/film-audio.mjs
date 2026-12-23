/**
 * Verba launch film — audio builder.
 *
 *   node tools/film-audio.mjs                 builds the deliverables and a temp mix
 *   node tools/film-audio.mjs --mix mix.wav   also writes the mixed WAV to that path
 *   node tools/film-audio.mjs --force-voice   regenerates the narration segments
 *
 * Reads the narration lines and scene windows from tools/film/scenes.mjs.
 * Voice: edge-tts (en-US-AndrewNeural), one segment per scene in store/film/voice/.
 * Music and sound design: tools/film/score.mjs, synthesised from scratch (no samples).
 *
 * Deliverables in store/film/:
 *   verba-launch-film-voiceover-en.mp3   120 s narration track, -16 LUFS
 *   verba-launch-film-music.mp3          120 s music + sound design, no narration
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { SCENES, VOICE } from "./film/scenes.mjs";
import { renderScore, writeWav } from "./film/score.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT_DIR = join(ROOT, "store/film");
const VOICE_DIR = join(OUT_DIR, "voice");
const ARGS = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = ARGS.indexOf(name);
  return i === -1 ? fallback : (ARGS[i + 1] ?? fallback);
};
const MIX_OUT = opt("--mix", null);
const FORCE_VOICE = ARGS.includes("--force-voice");
const DURATION = 120;
const TTS = process.env.EDGE_TTS ?? "edge-tts";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const note = (text) => console.log(`[audio] ${text}`);
const ff = (args, opts = {}) => execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: "inherit", ...opts });
const probeDur = (file) =>
  Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim());

function loudness(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  const text = r.stderr ?? "";
  const tail = text.slice(text.lastIndexOf("Summary:"));
  const I = /I:\s+(-?[\d.]+)\s+LUFS/.exec(tail)?.[1] ?? "?";
  const LRA = /LRA:\s+(-?[\d.]+)\s+LU/.exec(tail)?.[1] ?? "?";
  const peak = /Peak:\s+(-?[\d.]+)\s+dBFS/.exec(tail)?.[1] ?? "?";
  return { I, LRA, peak };
}

mkdirSync(VOICE_DIR, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "verba-film-audio-"));
try {
  /* ---------------- 1. narration segments ---------------- */
  for (const scene of SCENES) {
    const file = join(VOICE_DIR, `scene-${scene.id}.mp3`);
    const ok = existsSync(file) && statSync(file).size > 2000;
    if (FORCE_VOICE || !ok) {
      let done = false;
      for (let attempt = 1; attempt <= 6 && !done; attempt++) {
        const r = spawnSync(TTS, ["--voice", VOICE, "--rate=" + scene.rate, "--text", scene.text, "--write-media", file], { encoding: "utf8" });
        done = r.status === 0 && existsSync(file) && statSync(file).size > 2000;
        if (!done) {
          note(`scene ${scene.id}: voice attempt ${attempt} failed (${(r.stderr || r.error?.message || "").split("\n")[0].slice(0, 120)})`);
          await sleep(2200 * attempt);
        }
      }
      if (!done) throw new Error(`edge-tts could not generate scene ${scene.id}; install edge-tts 7.4+ or set EDGE_TTS`);
    }
  }
  const timings = SCENES.map((s) => {
    const dur = probeDur(join(VOICE_DIR, `scene-${s.id}.mp3`));
    return { ...s, dur, at: s.start + s.offset, end: s.start + s.offset + dur };
  });
  for (const t of timings) {
    note(`scene ${t.id}: ${t.dur.toFixed(2)}s  ${t.at.toFixed(2)}–${t.end.toFixed(2)}s  ${t.end <= t.end + 0.001 ? "" : ""}${t.end > t.start + (t.end - t.start) ? "" : ""}`);
  }

  /* ---------------- 2. placed narration track ---------------- */
  const voiceWav = join(work, "voice.wav");
  {
    const inputs = timings.flatMap((t) => ["-i", join(VOICE_DIR, `scene-${t.id}.mp3`)]);
    const graph = timings.map((t, i) => {
      const ms = Math.round(t.at * 1000);
      return `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[v${i}]`;
    });
    graph.push(
      `${timings.map((_, i) => `[v${i}]`).join("")}amix=inputs=${timings.length}:normalize=0:duration=longest,` +
        `highpass=f=75,acompressor=threshold=-18dB:ratio=2.2:attack=8:release=140:makeup=1,` +
        `apad=whole_dur=${DURATION},atrim=0:${DURATION},loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000[vout]`
    );
    ff([...inputs, "-filter_complex", graph.join(";"), "-map", "[vout]", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", voiceWav]);
    ff(["-i", voiceWav, "-c:a", "libmp3lame", "-b:a", "192k", join(OUT_DIR, "verba-launch-film-voiceover-en.mp3")]);
    note(`voiceover: ${JSON.stringify(loudness(voiceWav))}`);
  }

  /* ---------------- 3. score + sound design ---------------- */
  note("synthesising music and sound design (no samples)");
  const score = renderScore();
  const musicWav = join(work, "music.wav");
  const sfxWav = join(work, "sfx.wav");
  writeWav(musicWav, score.musicL, score.musicR);
  writeWav(sfxWav, score.sfxL, score.sfxR);

  const musicNorm = join(work, "music-norm.wav");
  const sfxNorm = join(work, "sfx-norm.wav");
  ff(["-i", musicWav, "-af", "loudnorm=I=-21:TP=-2:LRA=9,aresample=48000", "-c:a", "pcm_s16le", musicNorm]);
  ff(["-i", sfxWav, "-af", "loudnorm=I=-25:TP=-3:LRA=8,aresample=48000", "-c:a", "pcm_s16le", sfxNorm]);
  note(`music stem: ${JSON.stringify(loudness(musicNorm))}`);
  note(`sfx stem:   ${JSON.stringify(loudness(sfxNorm))}`);

  /* ---------------- 4. music + sfx deliverable (no narration) ---------------- */
  ff([
    "-i", musicNorm, "-i", sfxNorm,
    "-filter_complex",
    "[0:a][1:a]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.89:level=disabled,atrim=0:120,afade=t=out:st=118.4:d=1.6[aout]",
    "-map", "[aout]", "-c:a", "libmp3lame", "-b:a", "320k", "-ar", "48000",
    join(OUT_DIR, "verba-launch-film-music.mp3"),
  ]);

  /* ---------------- 5. final mix: narration + ducked music + sfx ---------------- */
  const mixPath = MIX_OUT ? resolve(MIX_OUT) : join(work, "mix.wav");
  ff([
    "-i", voiceWav, "-i", musicNorm, "-i", sfxNorm,
    "-filter_complex",
    "[1:a][0:a]sidechaincompress=threshold=0.025:ratio=6:attack=25:release=420:makeup=1[duck];" +
      "[0:a]volume=1.0[vo];[duck]volume=0.92[mu];[2:a]volume=1.0[sf];" +
      "[vo][mu][sf]amix=inputs=3:normalize=0:duration=longest,alimiter=limit=0.89:level=disabled,atrim=0:120,afade=t=out:st=118.4:d=1.6[aout]",
    "-map", "[aout]", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", mixPath,
  ]);
  note(`final mix: ${JSON.stringify(loudness(mixPath))}`);

  /* ---------------- 6. narration script sheet ---------------- */
  const lines = [
    "# Verba launch film — narration script",
    "",
    "Voice: `" + VOICE + "` (American English, neural TTS via edge-tts).",
    "Timings are the placed start and end in the 120 s film.",
    "",
    "| Scene | Time | Narration |",
    "| --- | --- | --- |",
    ...timings.map((t) => `| ${t.id} · ${t.slug} | ${t.at.toFixed(2)}–${t.end.toFixed(2)} s | ${t.text} |`),
    "",
  ];
  writeFileSync(join(OUT_DIR, "voiceover-script.md"), lines.join("\n"), "utf8");
  note(`wrote ${join(OUT_DIR, "voiceover-script.md")}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
