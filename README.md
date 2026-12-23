# Verba — free AI translator for Chrome

Verba translates what you read. Select a word, hover a sentence, translate a whole page, or open a PDF, Word
or Excel file in its own reader. It runs on Chrome's on-device model, a keyless free API, or your own AI key.
There is no account, no analytics and no Verba server.

[![checks](https://github.com/ErdalBirinci/Verba/actions/workflows/checks.yml/badge.svg)](https://github.com/ErdalBirinci/Verba/actions/workflows/checks.yml)
[![pages](https://github.com/ErdalBirinci/Verba/actions/workflows/pages.yml/badge.svg)](https://github.com/ErdalBirinci/Verba/actions/workflows/pages.yml)
![version](https://img.shields.io/badge/version-1.2.7-7c3aed)
![chrome](https://img.shields.io/badge/Chrome-116%2B-4285F4)
![manifest](https://img.shields.io/badge/Manifest-V3-1f9d55)

**[Live site](https://erdalbirinci.github.io/Verba/)** · **[Download 1.2.7](https://erdalbirinci.github.io/Verba/download/verba-1.2.7.zip)** ·
**[Privacy policy](https://erdalbirinci.github.io/Verba/privacy.html)** · **[Store sheet](store/listing.md)**

![Verba result card over an article](store/screenshots/01-hero-card.png)

## Table of contents

- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [Engines](#engines)
- [Install](#install)
- [Document reader](#document-reader)
- [Repository layout](#repository-layout)
- [How the extension is built](#how-the-extension-is-built)
- [Development](#development)
- [Tests and the CI workflows](#tests-and-the-ci-workflows)
- [Release process](#release-process)
- [Store submission](#store-submission)
- [Privacy and permissions](#privacy-and-permissions)
- [Known limitations](#known-limitations)
- [License](#license)

## What it does

**Translate text where it is**

- Select text and use the in-page pill, press <kbd>Alt</kbd>+<kbd>T</kbd>, or use the right-click menu.
- Hold <kbd>Ctrl</kbd> (<kbd>Option</kbd> on Mac) and hover a word for a tooltip in place.
- Replace a single paragraph, or only the selected phrase, and leave the rest of the page alone.
- Paste up to 5,000 characters into the popup.

**Translate a whole page**

- Replace mode rewrites the page; bilingual mode keeps the original and shows the translation under it.
- Stop and Restore at any time.
- New content in endless feeds is translated as it arrives, with a per-page limit and a continue button.
- Per-site rules: translate a site automatically when it opens, or never touch it.

**Translate documents**

- PDF links open in Verba's own reader: translate page by page with a progress count, switch between layout and
  text, restore the original, or hand the file back to Chrome's viewer.
- Word (`.docx`) and Excel (`.xlsx`) files open in the same reader: open from the popup, drop the file on the
  page, or right-click a document link. Headings, paragraphs, tables and cells are translated in place.

**Read it your way**

- 68 languages with automatic detection and right-to-left output.
- Three engines plus `Auto`, which falls back when on-device is not available.
- Glossary terms, local translation memory, tone control for the AI engine.
- Copy, listen with system voices, or send a result back into the input.
- Optional local history panel with the last 100 translations.
- Preferences sync between signed-in Chrome profiles; API keys stay on the device.
- Shortcuts: <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> for the page, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> for the panel.

## Screenshots

All frames come from the real extension in Chrome at 1280×800, device pixel ratio 1. They are the same files the
store listing uses.

| Whole page, in progress | Popup |
| --- | --- |
| ![Page translation with progress](store/screenshots/03-page-translation.png) | ![Popup with the Translate a file row](store/screenshots/05-popup.png) |
| The bar counts through the article's own paragraphs. | Text, engines, tone, and the full-width **Translate a file** button. |

| PDF reader | Word reader |
| --- | --- |
| ![PDF translated in the reader](store/screenshots/04-pdf-viewer.png) | ![Word document translated in the reader](store/screenshots/06-document-reader.png) |
| A public PDF translated end to end, with Layout/Text, Show original and Open in Chrome. | A real `.docx` report: headings, paragraphs and a table, translated in place. |

![Hover tooltip on a single word](store/screenshots/02-hover-tooltip.png)

The hover tooltip on one word, with the modifier held. This frame is held in reserve for a later store update.

Two more real frames, `07-original-article.png` (the untranslated article) and `08-xlsx-reader.png` (an Excel workbook
translated in the reader), are used only by the launch film.

## Engines

| Engine | What it is | Needs | Where the text goes |
| --- | --- | --- | --- |
| **On-device** | Chrome's built-in Translator API | Chrome 116+, a one-time language-pack download | Nowhere. The model runs on your computer. |
| **Free API** | MyMemory public API | Nothing | MyMemory (`api.mymemory.translated.net`) |
| **AI model** | Groq, Google Gemini or OpenRouter | Your own free-tier key | The provider you chose, with your key |
| **Auto** | On-device when available, MyMemory otherwise | Nothing | Depends on the pick above |

The AI engine adds tone control, glossary terms, context-aware translation and streamed replies. Whole-page AI
runs are batched, so a page costs a fraction of the requests.

## Install

**From the package (recommended)**

1. Download [verba-1.2.7.zip](https://erdalbirinci.github.io/Verba/download/verba-1.2.7.zip).
2. Extract it. `manifest.json` must sit at the top of the folder.
3. Open `chrome://extensions`, turn on **Developer mode**.
4. Click **Load unpacked** and pick the extracted folder.

**From this repository (development)**

1. Clone the repository.
2. Open `chrome://extensions`, turn on **Developer mode**.
3. Click **Load unpacked** and pick the `extension/` folder.

Chrome loads `_locales/<lang>/messages.json` from your browser's interface language. English and Turkish ship
today; `default_locale` is `en`, so other languages fall back to English.

## Document reader

The reader is a normal extension page (`src/viewer.html`), which is the only way an extension may translate a PDF:
Chrome's built-in PDF viewer is a browser-internal page and cannot be scripted.

- **PDF** — parsed with the bundled pdf.js (`vendor/pdf.min.js`, Apache-2.0). The worker notices a tab that
  navigates to a `.pdf` address and reopens it in the reader.
- **Word and Excel** — no dependency. `lib/unzip.js` reads the ZIP container, `lib/xml.js` parses
  `word/document.xml` and `xl/worksheets/*.xml`, and `lib/docx.js` / `lib/xlsx.js` turn them into blocks.
- **Numbers and dates stay as they are.** A cell or line that is only digits, currency or a date is drawn, not
  sent to an engine.
- **Old formats are refused.** `.doc` and `.xls` get a clear message instead of a broken render.
- **A run has a budget.** One press translates up to 600 units, and the status line always shows the count.
- **One bad block is skipped, not fatal.** If the engine refuses a line (a label, a stray symbol, a language it
  cannot read), that block keeps its original text and the rest of the file still translates. The status line
  then reads `Document translated · blocks left as-is: 2`. The run only stops with an error when nothing at
  all came back.

## Repository layout

```
.
├── extension/                 the unpacked Chrome extension (this is what ships)
│   ├── manifest.json          MV3 manifest; version lives only here
│   ├── _locales/{en,tr}/      every interface string
│   ├── icons/                 16, 32, 48, 128
│   ├── vendor/                pdf.js + worker + license
│   └── src/
│       ├── background.js      service worker: engines, menus, PDF redirect, streams
│       ├── content.js         content-script entry
│       ├── content/           card, hover, page mode, shared base
│       ├── popup.html/.js/.css
│       ├── options.html/.js/.css
│       ├── sidepanel.html/.js/.css
│       ├── welcome.html/.js/.css
│       ├── viewer.html/.js/.css      the document reader
│       ├── theme.css                 shared tokens
│       └── lib/               settings, engines, languages, memory, history,
│                              pdf, document, docx, xlsx, unzip, xml, i18n,
│                              stream, docrun (the document chunk runner)
├── landing/                   the public site, and the download it points at
│   ├── index.html, privacy.html, styles.css, app.js
│   ├── assets/                logo.svg, promo clip, poster, English captions
│   └── download/verba-1.2.7.zip
├── store/
│   ├── listing.md             copy-paste store sheet: descriptions, permissions, frames
│   ├── screenshots/           01…06 store frames + 07–08 film frames, all 1280×800
│   ├── promo/                 tiles: small 440×280, marquee 1400×560, LinkedIn card, 30 s clip
│   └── film/                  launch film: 120 s 4K video, voiceover, score, credits, script
├── tools/                     build, test, screenshot and promo scripts
│   └── film/                  launch-film page (HTML/CSS/JS) and score synthesiser
└── .github/workflows/         checks.yml, pages.yml
```

## How the extension is built

- **Manifest V3**, one module service worker (`src/background.js`). All engine calls, the context menus, the PDF
  redirect and the streaming port live there.
- **Content scripts** are injected at `document_idle` on `http/https`. They draw the pill and the card inside a
  closed shadow root, so page CSS cannot break them.
- **One source for text.** Every string lives in `_locales`, pages mark elements with `data-i18n*` attributes, and
  `lib/i18n.js` writes them. No interface string is hard-coded in HTML.
- **No build step.** The extension runs from source as-is. `vendor/pdf.min.js` is the only third-party code, and
  its license sits next to it.
- **One source for the version.** `tools/package.mjs` reads `extension/manifest.json`, names the archive after it
  and checks the package against the sources, so the file name and the zip contents cannot drift from the
  manifest.

## Development

Requirements: Node 18+ (CI uses 20) and Chrome 116+. There are no npm dependencies and no `package.json`.

| Command | What it does |
| --- | --- |
| `node tools/serve.mjs` | Serves `landing/` on `127.0.0.1:4173` (second argument = port, first = another folder). Sends video MIME types and answers byte-range requests, so the hero clip and the launch film can stream and seek, as they do on GitHub Pages. |
| `node tools/check.mjs` | Parses every shipped script and runs the offline smoke suite. This is the CI gate. |
| `node tools/page-check.mjs` | Browser check: a link-first paragraph stays a paragraph, and Restore returns the exact HTML. Needs Chrome. |
| `node tools/smoke.mjs` | The suite on its own: settings, engine fallbacks, AI batch parsing, stream client, manifest targets, locale parity. |
| `node tools/package.mjs` | Builds `landing/download/verba-<manifest version>.zip` with forward-slash entries, then checks the name, the root `manifest.json`, every file in it, and that `landing/index.html`, `store/listing.md`, `README.md` and the two extension page footers name the same version. Exits 1 on a mismatch. |
| `node tools/screenshots.mjs` | Takes the store frames: `card hover page pdf popup document`. |
| `node tools/screenshots.mjs pdf --engine ondevice --ext <unzipped build>` | Takes one frame from the package that ships. Options: `--engine ondevice`, `--ext <dir>`, `--pdf <url>`. |
| `node tools/store-images.mjs` | Lists the icon, the five screenshots and both promo tiles, and checks each against the store's image rules. |
| `node tools/promo.mjs` | Draws the store promo tiles, `store/promo/small-verba-440x280.png` and `store/promo/marquee-verba-1400x560.png`, with the landing colours and fonts. Needs Chrome. |
| `node tools/video.mjs` | Builds `store/promo/verba-linkedin-30s.mp4`: a 30 s, 1920×1080, 30 fps promo clip from the store screenshots with on-screen English captions. Muxes the English voiceover track `store/promo/verba-linkedin-30s-en.mp3` when it exists and lays a quiet synthesised music bed under it; the narration lines sit at the top of the script. Needs ffmpeg and the Windows Segoe UI fonts. The landing hero plays a copy of this clip: a default build also copies it to `landing/assets/verba-promo.mp4` and redraws `verba-promo-poster.jpg` from the frame at 1.2 s. Update `landing/assets/verba-promo.vtt` by hand when the narration changes. |
| `node tools/film-captures.mjs` | Takes the two extra launch-film frames: `07-original-article.png` (the untranslated article) and `08-xlsx-reader.png` (the Excel reader). Drives Chrome like `screenshots.mjs`; the xlsx frame uses MyMemory. |
| `node tools/film-audio.mjs` | Builds the launch-film audio: narration segments in `store/film/voice/` via `edge-tts` 7.4+ (`en-US-AndrewNeural`; set `EDGE_TTS` if the binary lives elsewhere), the synthesised score and sound design from `tools/film/score.mjs` (no samples), then `store/film/verba-launch-film-voiceover-en.mp3`, `verba-launch-film-music.mp3` and `voiceover-script.md`. Needs ffmpeg. |
| `node tools/film.mjs` | Renders the 120 s launch film `store/film/verba-launch-film-120s.mp4`: 3840×2160, 24 fps, H.264 + AAC 320k, 16:9, American English narration, no subtitles or counters. Calls `film-audio.mjs`, drives `tools/film/index.html` frame by frame in headless Chrome and muxes the mix. `--stills "3,31.3"` writes 1920×1080 review stills. A default render also refreshes the landing page copy `landing/assets/verba-film.mp4` (1080p, 29 MB) and `verba-film-poster.jpg` from the frame at 37.1 s; `--web` rebuilds only those two files from the existing master. GitHub Pages does not serve Git LFS objects, so the page uses this copy. Needs Chrome, ffmpeg and Node 20+. Credits and licences: `store/film/LICENSING.md`. |
| `node tools/make-icons.mjs` | Regenerates the icon set from the source mark. |

The screenshot tool drives the real extension over the DevTools pipe. Branded Chrome ignores `--load-extension`,
so it starts with `--enable-unsafe-extension-debugging` and loads the folder through `Extensions.loadUnpacked`.
Set `CHROME_PATH` if Chrome lives somewhere else.

`tools/zip.mjs` (ZIP writer) and `tools/doc-fixtures.mjs` (generates `quarterly-report.docx` for the document
frame) are shared by the scripts above.

## Tests and the CI workflows

Two workflows run on GitHub Actions. Neither needs a secret or a token.

### 1. `checks.yml` — every push and pull request

```yaml
name: checks
on:
  push:
  pull_request:

jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Syntax and smoke tests
        run: node tools/check.mjs
      - name: Store image rules
        run: node tools/store-images.mjs
      - name: Package name and contents
        run: node tools/package.mjs
```

- **Trigger:** every push to any branch, and every pull request. No path filter, because an engine change can
  break anything.
- **Runner:** `ubuntu-latest`, Node 20 from `actions/setup-node`.
- **What it checks:** `tools/check.mjs` copies each `extension/src/**/*.js` file and `landing/app.js` to a temp
  folder with an `.mjs` name and runs `node --check` on it, then runs `tools/smoke.mjs`. The smoke suite stubs
  `chrome.storage` and `chrome.i18n`, then asserts settings defaults and persistence, engine fallback order, AI
  batch parsing, the stream client, every file the manifest points at, and that `en` and `tr` carry the same
  message keys, and that one refused block does not end a document run. Current state: **42/42 passed**
  locally, about 15 seconds in CI.
- **Store images:** `tools/store-images.mjs` lists the icon, the five screenshots and both
  promo tiles, and checks each one against the store's image rules: 128×128 icon with 96×96 artwork and 16 px
  of padding, 1280×800 screenshots at 24-bit PNG without alpha, 440×280 and 1400×560 promo tiles. The job
  fails when a file is missing or breaks a rule, so a re-take cannot reach the store off-spec.
- **Package and version:** `tools/package.mjs` reads the version from `extension/manifest.json` and requires
  `landing/download/verba-<version>.zip` to be the only zip there. It checks that `manifest.json` sits at the zip
  root with the same version, that all 47 files of `extension/` are inside with the same bytes, and that the zip
  holds nothing else. It also reads the hand-written version strings: every download link and `v`-label in
  `landing/index.html`, the version line, package paths and newest release-notes heading in `store/listing.md`,
  the badge, download label and every zip name in `README.md`, and the footer version in
  `extension/src/options.html` and `extension/src/welcome.html` must match the manifest. A source change
  without a new package, a leftover release, or a document that still points at the old zip fails the job.
- **Failure means:** a syntax error in a shipped script, a real behaviour change in the libraries above, or a
  store image that no longer matches the rules.
- **Run it locally:** `node tools/check.mjs` and `node tools/store-images.mjs`.

### 2. `pages.yml` — deploys `landing/` to GitHub Pages

```yaml
name: pages
on:
  push:
    branches: [main]
    paths:
      - "landing/**"
      - ".github/workflows/pages.yml"
  workflow_dispatch:
```

- **Trigger:** a push to `main` that changes anything under `landing/`, or this workflow file itself. A push that
  touches only `extension/` or documentation does not redeploy the site. `workflow_dispatch` adds a manual
  **Run workflow** button.
- **Permissions:** `contents: read`, `pages: write`, `id-token: write`. The last two are what let the job publish
  and mint the OIDC token Pages expects.
- **Concurrency:** group `pages`, `cancel-in-progress: true`. A newer push cancels a deploy still in progress, so
  the last commit always wins.
- **Environment:** the job runs in the `github-pages` environment, and its URL comes from
  `steps.deployment.outputs.page_url`.
- **Steps:** `actions/checkout@v4` → `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3` with
  `path: landing` (artifact name `github-pages`) → `actions/deploy-pages@v4`.
- **What gets published:** the contents of `landing/` only, at the site root. `index.html`, `privacy.html`,
  `styles.css`, `app.js`, `assets/` and `download/verba-1.2.7.zip` are all relative, so they work under the
  `/Verba/` sub-path without changes.
- **Site:** <https://erdalbirinci.github.io/Verba/>
- **Repository setting:** Pages must use **Source: GitHub Actions** (`build_type: workflow`). No `gh-pages` branch
  is used or needed; the branch that existed for the first deploy was deleted.
- **Note on the first run:** a deploy can fail once with `Found 0 artifact(s)` even though the upload step passed.
  The deploy call read the artifact list a moment too early. Re-running the job fixes it, and later runs are
  normally fine.
- **Deploy by hand:** Actions → **pages** → **Run workflow**, or `gh workflow run pages.yml`.

## Release process

1. Change the version in `extension/manifest.json`. That is the only place it is written.
2. Update the two footer labels (`src/options.html`, `src/welcome.html`) and every download link in
   `landing/index.html`.
3. Delete the old archive, then run `node tools/package.mjs`. It writes `landing/download/verba-<version>.zip`
   and stops if the name or the contents do not match the manifest.
4. Run `node tools/check.mjs`, then load the new zip with **Load unpacked** and try the changed flow.
5. Re-take any frame that shows the changed surface (`node tools/screenshots.mjs …`).
6. Update `store/listing.md` (version, package path, release notes) and push. The `pages` workflow republishes the
   site, including the new zip, because `landing/` changed.

## Store submission

`store/listing.md` is the copy-paste sheet: name, short and detailed description, category, permission
justifications, data-usage answers, the five-frame running order and release notes. Publishing itself needs the
owner's Chrome Web Store developer account.

The zipped package is 47 files and about 525 KB, with `manifest.json` at the root, which is what the Web Store
expects.

## Privacy and permissions

No account, no analytics, no telemetry, no Verba server. Only the text you choose is sent, and only to the engine
you chose. The full policy is at <https://erdalbirinci.github.io/Verba/privacy.html>.

| Permission | Why |
| --- | --- |
| `storage` | Target language, engine, tone, glossary, toggles, translation memory. |
| `contextMenus` | The translate and "read this document" menu items. |
| `activeTab` | Read the selection only when you invoke Verba. |
| `scripting` | Inject the in-page card into tabs that were open at install time. |
| `sidePanel` | Optional local history panel. |
| `webNavigation` | Notice a tab that opens a PDF and reopen it in the reader. No history is stored. |
| `http/https` + translation hosts | Draw the card, and call MyMemory, Groq, Gemini or OpenRouter. |

## Known limitations

- Scanned PDFs have no selectable text. OCR is not part of Verba.
- `.doc` and `.xls` are refused with a message; save as `.docx` or `.xlsx`.
- On-device mode downloads a language pack the first time you use a language pair. A fresh profile can refuse
  the first call; the second one usually works.
- The AI engine needs your own key. Without a key, use on-device or the free API.
- A Microsoft Store or Edge port does not exist. The code targets Chrome's APIs only.

## License

Verba is released under the MIT License. See [LICENSE](LICENSE). The pdf.js copy in `extension/vendor/`
remains Apache-2.0 and ships with its own `pdf.LICENSE`.
