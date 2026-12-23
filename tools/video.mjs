// Builds the 30-second LinkedIn promo clip from the real store screenshots.
// Requires ffmpeg on PATH and the Segoe UI fonts that ship with Windows.
// If store/promo/verba-linkedin-30s-en.mp3 exists, it is muxed as the English
// voiceover track. That track is one line per scene, spoken by a neural voice:
//   1. Read anything in your language. Verba is a free AI translator for Chrome.
//   2. Select text, press Alt T, and the translation appears right where you are.
//   3. Or translate a whole page: replace it, or keep both languages side by side.
//   4. Sixty eight languages, three engines: on-device, a free API, or your own AI key.
//   5. PDF, Word and Excel files open in Verba's reader and translate in place.
//   6. No account, no tracking. Free at erdalbirinci dot github dot io slash Verba.
// Under the voice sits a quiet bed of synthesised sine pads (no samples, so no
// licence to track). The chords are Am, F, C, G, Am, F, one every 5 s, mixed at
// -33 LUFS so the voice stays about 17 LU above the music.
// After the default output is written, the script copies it to
// landing/assets/verba-promo.mp4 and redraws landing/assets/verba-promo-poster.jpg
// from the frame at 1.2 s, so the site copy never differs from store/promo.
// Usage: node tools/video.mjs [out.mp4]

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const defaultOut = resolve(root, "store/promo/verba-linkedin-30s.mp4");
const out = resolve(process.argv[2] ?? defaultOut);
const landingAssets = join(root, "landing/assets");
const landingClip = join(landingAssets, "verba-promo.mp4");
const landingPoster = join(landingAssets, "verba-promo-poster.jpg");
const POSTER_AT = 1.2;

const BOLD = "C:/Windows/Fonts/segoeuib.ttf";
const REG = "C:/Windows/Fonts/segoeui.ttf";
if (!existsSync(BOLD) || !existsSync(REG)) {
  console.error("Segoe UI fonts not found under C:/Windows/Fonts");
  process.exit(1);
}

const shot = (name) => join(root, "store/screenshots", name);
const voTrack = join(root, "store/promo/verba-linkedin-30s-en.mp3");
const tmp = mkdtempSync(join(tmpdir(), "verba-video-"));
let fileNo = 0;
const esc = (p) => p.replace(/\\/g, "/").replace(/:/g, "\\:");

function textFile(value) {
  const p = join(tmp, `t${fileNo++}.txt`);
  writeFileSync(p, value, "utf8");
  return esc(p);
}

/** One drawtext line with a fade-in at `at` and a fade-out at the scene end. */
function draw({ text, font, size, color, x, y, at = 0.2, sceneDur }) {
  const fade = `if(lt(t,${at}),0,min(1,(t-${at})/0.45))`;
  const out = `if(gt(t,${sceneDur - 0.5}),min(1,(${sceneDur}-t)/0.5),1)`;
  return [
    `drawtext=fontfile='${esc(font)}'`,
    `textfile='${textFile(text)}'`,
    `fontsize=${size}`,
    `fontcolor=${color}`,
    `x=${x}`,
    `y=${y}`,
    `alpha='${fade}*${out}'`,
  ].join(":");
}

// Scenes are 5.5 s each; five 0.6 s cross-fades give 6*5.5 - 5*0.6 = 30 s.
const D = 5.5;
const FADE = 0.6;
const FPS = 30;
const FRAMES = Math.round(D * FPS);

const BG = "0x08060f";
const BAND = "drawbox=x=0:y=770:w=1920:h=310:color=0x06050b@0.86:t=fill";
const GLOW = `gradients=s=1920x1080:c0=0x0b0718:c1=0x241544:c2=0x0b0718:nb_colors=3:x0=0:y0=0:x1=1920:y1=1080:d=${D}:speed=0.004:r=${FPS}`;

const caption = (head, sub) => [
  draw({ text: head, font: BOLD, size: 66, color: "0xf5f2fc", x: "90", y: "822", sceneDur: D }),
  draw({ text: sub, font: REG, size: 40, color: "0xc9c3e4", x: "90", y: "922", at: 0.45, sceneDur: D }),
];

/** Full-bleed screenshot with a slow zoom and two caption lines. */
function shotScene(src, head, sub, zoom = "1.02+0.0005*on") {
  return {
    inputs: ["-i", shot(src)],
    chain: [
      `[0:v]scale=2400:1500:flags=lanczos`,
      `zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${FRAMES}:s=1920x1080:fps=${FPS}`,
      `format=rgba`,
      BAND,
      ...caption(head, sub),
      `fps=${FPS},setpts=PTS-STARTPTS,format=yuv420p`,
    ].join(",") + "[v]",
  };
}

const scenes = [];

// 1. Hook
scenes.push({
  inputs: ["-f", "lavfi", "-i", GLOW],
  chain: [
    `[0:v]format=rgba`,
    draw({ text: "Verba", font: BOLD, size: 52, color: "0xb78cff", x: "(w-tw)/2", y: "290", at: 0, sceneDur: D }),
    draw({ text: "Read anything.", font: BOLD, size: 128, color: "0xf5f2fc", x: "(w-tw)/2", y: "390", at: 0.15, sceneDur: D }),
    draw({ text: "In your language.", font: BOLD, size: 128, color: "0xf5f2fc", x: "(w-tw)/2", y: "535", at: 0.4, sceneDur: D }),
    draw({ text: "A free AI translator for Chrome", font: REG, size: 48, color: "0xc9c3e4", x: "(w-tw)/2", y: "745", at: 0.7, sceneDur: D }),
    `fps=${FPS},setpts=PTS-STARTPTS,format=yuv420p`,
  ].join(",") + "[v]",
});

// 2. Selection card
scenes.push(
  shotScene("01-hero-card.png", "Select text. Read it translated.", "Alt+T or the in-page card. No tab switch.")
);

// 3. Whole page
scenes.push(
  shotScene("03-page-translation.png", "Translate a whole page.", "Replace mode or side-by-side. Restore any time.", "1.08-0.0004*on")
);

// 4. Popup: engines and languages
scenes.push({
  inputs: ["-i", shot("05-popup.png")],
  chain: [
    `[0:v]scale=2400:-1:flags=lanczos`,
    `zoompan=z='1.02+0.0004*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${FRAMES}:s=1920x1080:fps=${FPS}`,
    `format=rgba`,
    BAND,
    ...caption("68 languages. Three engines.", "On-device, a free API, or your own AI key. You choose."),
    `fps=${FPS},setpts=PTS-STARTPTS,format=yuv420p`,
  ].join(",") + "[v]",
});

// 5. PDF and Word, side by side
scenes.push({
  inputs: [
    "-f", "lavfi", "-i", `color=c=${BG}:s=1920x1080:r=${FPS}:d=${D}`,
    "-loop", "1", "-framerate", String(FPS), "-t", String(D), "-i", shot("04-pdf-viewer.png"),
    "-loop", "1", "-framerate", String(FPS), "-t", String(D), "-i", shot("06-document-reader.png"),
  ],
  chain: [
    `[1:v]scale=920:575:flags=lanczos,format=rgba[a]`,
    `[2:v]scale=920:575:flags=lanczos,format=rgba[b]`,
    `[0:v]format=rgba[c]`,
    `[c][a]overlay=30:80:shortest=1[t]`,
    `[t][b]overlay=970:80:shortest=1[m]`,
    `[m]format=rgba`,
    BAND,
    ...caption("PDF, Word, Excel. Translated in place.", "Verba's own reader. Layout or text. Original one click away."),
    `fps=${FPS},setpts=PTS-STARTPTS,format=yuv420p`,
  ].join(",") + "[v]",
});

// 6. End card
scenes.push({
  inputs: ["-f", "lavfi", "-i", GLOW],
  chain: [
    `[0:v]format=rgba`,
    draw({ text: "Verba", font: BOLD, size: 140, color: "0xc9a6ff", x: "(w-tw)/2", y: "250", at: 0, sceneDur: D }),
    draw({ text: "Free AI translator for Chrome", font: REG, size: 52, color: "0xf5f2fc", x: "(w-tw)/2", y: "440", at: 0.2, sceneDur: D }),
    draw({ text: "No account. No tracking. No Verba server.", font: REG, size: 42, color: "0xc9c3e4", x: "(w-tw)/2", y: "560", at: 0.45, sceneDur: D }),
    draw({ text: "erdalbirinci.github.io/Verba", font: BOLD, size: 62, color: "0x67e8f9", x: "(w-tw)/2", y: "690", at: 0.7, sceneDur: D }),
    draw({ text: "Free download for Chrome 116+", font: REG, size: 38, color: "0xa6a1c0", x: "(w-tw)/2", y: "790", at: 0.9, sceneDur: D }),
    `fps=${FPS},setpts=PTS-STARTPTS,format=yuv420p`,
  ].join(",") + "[v]",
});

const ff = (args) => execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: "inherit" });

// Synthesise a soft pad bed: four sine notes per chord, cross-faded every 5 s.
const CHORDS = [
  [110.0, 164.81, 220.0, 261.63], // Am
  [87.31, 130.81, 174.61, 220.0], // F
  [130.81, 196.0, 261.63, 329.63], // C
  [98.0, 146.83, 196.0, 246.94], // G
  [110.0, 164.81, 220.0, 261.63], // Am
  [87.31, 130.81, 174.61, 220.0], // F
];
function makeMusic(file) {
  const inputs = [];
  const graph = [];
  const labels = [];
  let n = 0;
  CHORDS.forEach((chord, k) => {
    const ids = chord.map((f) => {
      inputs.push("-f", "lavfi", "-i", `sine=frequency=${f}:duration=6.5:sample_rate=48000`);
      return n++;
    });
    const delay = k === 0 ? 0 : k * 5000 - 750;
    graph.push(
      ids.map((i) => `[${i}:a]`).join("") +
        `amix=inputs=${ids.length}:normalize=0,afade=t=in:st=0:d=1.6,afade=t=out:st=4.9:d=1.6,adelay=${delay}|${delay}[c${k}]`
    );
    labels.push(`[c${k}]`);
  });
  graph.push(
    `${labels.join("")}amix=inputs=${CHORDS.length}:normalize=0:duration=longest,` +
      `highpass=f=70,lowpass=f=1500,aecho=0.8:0.6:180|320:0.35|0.2,` +
      `pan=stereo|c0=c0|c1=c0,stereowiden=delay=20:feedback=0.3:crossfeed=0.2:drymix=0.85,` +
      `atrim=0:30,afade=t=in:st=0:d=0.6,afade=t=out:st=27.5:d=2.5,` +
      `loudnorm=I=-33:TP=-2:LRA=3,aresample=48000[m]`
  );
  ff([...inputs, "-filter_complex", graph.join(";"), "-map", "[m]", "-c:a", "pcm_s16le", file]);
}

try {
  // Render each scene to its own exact 5.5 s segment first.
  const segs = scenes.map((scene, i) => {
    const seg = join(tmp, `s${i}.mp4`);
    ff([
      ...scene.inputs,
      "-filter_complex", scene.chain,
      "-map", "[v]",
      "-frames:v", String(FRAMES),
      "-r", String(FPS),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p",
      seg,
    ]);
    return seg;
  });

  // Join them with cross-fades.
  const inputs = segs.flatMap((seg) => ["-i", seg]);
  const graph = [];
  let last = "0:v";
  for (let i = 1; i < segs.length; i++) {
    const label = i === segs.length - 1 ? "vout" : `x${i}`;
    graph.push(
      `[${last}][${i}:v]xfade=transition=fade:duration=${FADE}:offset=${(i * (D - FADE)).toFixed(2)}[${label}]`
    );
    last = label;
  }
  const withVo = existsSync(voTrack);
  const music = join(tmp, "music.wav");
  if (withVo) {
    makeMusic(music);
    graph.push(
      `[${segs.length}:a]anull[vo];[${segs.length + 1}:a]anull[mu];` +
        `[vo][mu]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=disabled,afade=t=out:st=29.6:d=0.4[aout]`
    );
  }
  const audio = withVo
    ? ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
    : [];
  ff([
    ...inputs,
    ...(withVo ? ["-i", voTrack, "-i", music] : []),
    "-filter_complex", graph.join(";"),
    "-map", "[vout]",
    ...audio,
    "-r", String(FPS),
    "-t", "30",
    "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart",
    out,
  ]);

  const probe = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,duration", "-of", "compact=p=0", out],
    { encoding: "utf8" }
  ).trim().replace(/\n/g, " | ");
  console.log(`wrote ${out} (${probe})${withVo ? " with voiceover and music bed" : " silent"}`);

  // The landing hero plays the same clip. Refresh its copy and poster on every
  // default build so the two files cannot drift apart. Skip a custom output.
  if (out === defaultOut) {
    mkdirSync(landingAssets, { recursive: true });
    copyFileSync(out, landingClip);
    ff(["-ss", String(POSTER_AT), "-i", out, "-frames:v", "1", "-vf", "scale=1280:720:flags=lanczos", "-q:v", "3", landingPoster]);
    console.log(`synced ${landingClip} and ${landingPoster}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
