# Verba — Chrome Web Store submission sheet

Everything the store asks for, written out so the upload is copy-paste. Publishing itself needs the
owner's Chrome Web Store developer account, so it is the one item in the roadmap that cannot be done
from this workspace.

## Basics

- **Name:** Verba — Free AI Translator
- **Short description (132 max):** Translate a selection, hovered word, page, PDF, Word or Excel file with free AI engines. On-device, keyless API or your own key.
- **Category:** Productivity → Tools
- **Language:** English
- **Version:** 1.2.7
- **Package:** `landing/download/verba-1.2.7.zip` (manifest at the zip root, 47 files)
- **Icon:** `extension/icons/icon128.png` — 128×128 PNG, 96×96 artwork with 16 px of transparent padding on
  every side
- **Homepage:** https://erdalbirinci.github.io/Verba/
- **Privacy policy URL:** https://erdalbirinci.github.io/Verba/privacy.html

## Store images

Every image the upload asks for, in upload order. `node tools/store-images.mjs` prints this list and checks
each file, so a re-take cannot drift from the rules.

| Upload slot | File | Size | Rule |
| --- | --- | --- | --- |
| Store icon | `extension/icons/icon128.png` | 128×128 | PNG with alpha; 96×96 artwork and 16 px transparent padding per side |
| Screenshot 1 | `store/screenshots/01-hero-card.png` | 1280×800 | square corners, full bleed, 24-bit PNG, no alpha |
| Screenshot 2 | `store/screenshots/06-document-reader.png` | 1280×800 | same |
| Screenshot 3 | `store/screenshots/04-pdf-viewer.png` | 1280×800 | same |
| Screenshot 4 | `store/screenshots/03-page-translation.png` | 1280×800 | same |
| Screenshot 5 | `store/screenshots/05-popup.png` | 1280×800 | same |
| Small promo tile | `store/promo/small-verba-440x280.png` | 440×280 | 24-bit PNG, brand first, no screenshot, fills the region |
| Marquee promo tile | `store/promo/marquee-verba-1400x560.png` | 1400×560 | same |

`store/screenshots/02-hover-tooltip.png` stays off the upload: its tooltip text is too small once the store
shows the frame at 640 px. The store also accepts 640×400 screenshots, but 1280×800 is preferred.

## Detailed description

Verba is a free translation layer for Chrome. It does not need an account, a subscription or a key.

**Three engines, one shortcut**

- **On-device** — Chrome's built-in Translator API runs the model on your computer. Fast, free and offline
  once the language pack is cached. Nothing leaves the device.
- **Free API** — MyMemory's public translation API works immediately, with no setup. Auto falls back to it
  when on-device is not available.
- **AI model** — add a free-tier key from Groq, Google Gemini or OpenRouter for context-aware translation
  with tone control, glossary terms and streamed replies.

**Ways to translate**

- Select text and click the pill, press Alt + T, or use the right-click menu.
- Hold Ctrl (Option on Mac) and hover a word for an in-place tooltip.
- Translate a whole page in place, with Stop and Restore.
- Open a PDF link and read it in Verba's own reader: translate the document page by page with a progress count,
  switch between layout and text, restore the original, or hand it back to Chrome's viewer.
- Read a Word (.docx) or Excel (.xlsx) file in the same reader: open it from the popup, drop it on the page, or
  use the link menu. Paragraphs, headings, tables and cells are translated in place, with Restore.
- Replace a single paragraph or just the selected phrase without touching the rest of the page.
- Paste into the popup for 5,000 characters at a time.

**Read it your way**

- Replace mode rewrites the page; bilingual mode keeps the original and shows the translation underneath.
- Per-site rules: translate a site automatically when it opens, or never touch it.
- New content in endless feeds is translated as it arrives, up to a per-page limit that pauses and offers to continue.
- An optional local history panel keeps your last 100 translations with one-click copy.
- Keyboard shortcuts for the page (Alt+Shift+T) and the panel (Alt+Shift+V), plus glossary import/export.

**Built for reading**

68 languages with automatic detection and right-to-left output. Copy, listen with system voices, and
send a result back into the input to iterate. A glossary pins your preferred terms; local translation
memory makes repeats instant. Preferences sync between signed-in Chrome profiles, while API keys stay on
the device.

Whole-page mode sends AI translations in batches, so a page costs a fraction of the requests. If a free
daily limit or a missing key stops the run, the page bar offers the engine that can finish the job and
continues from the block where it stopped. A first-run tour covers the shortcut, the right-click menu and
hover; Settings can copy a short diagnostics block for bug reports.

**Private by design**

No account, no analytics, no telemetry, no Verba server. Only the text you choose is sent, and only to
the engine you chose.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `storage` | Save target language, engine, tone, glossary, toggles and the local translation memory. |
| `contextMenus` | Provide the "Translate selection" and "Translate this page" menu items. |
| `activeTab` | Read the current selection only when the user invokes Verba from the popup or a shortcut. |
| `scripting` | Inject the in-page card into tabs that were already open at install time. |
| `sidePanel` | Optional history panel listing the user's own recent translations, only when local history is enabled. |
| `webNavigation` | Notice when a tab navigates to a PDF and reopen it in Verba's own reader, which is the only way an extension can translate a PDF. No browsing history is stored. |
| Host: `api.mymemory.translated.net` | The keyless free translation engine. |
| Host: `api.groq.com`, `generativelanguage.googleapis.com`, `openrouter.ai` | Optional AI engines; requests are made only after the user adds a key. |
| Content script on `http/https` | Draw the translate pill and result card; reads text only after a user action. |

## Data usage answers

- Does the extension collect personally identifiable information? **No.**
- Health, financial, authentication, personal communications, location, web history? **No.**
- Does it sell or transfer data to third parties? **No.** Selected text is transmitted to the translation
  provider the user chooses, solely to perform the translation.
- Is data used for creditworthiness or lending? **No.**
- Remote code? **No.** All code ships inside the package.

## Screenshot plan (1280×800)

Chrome Web Store takes at most five, so this is the running order and one frame stays in reserve for the
landing page or a later store update. Each frame comes from the unpacked extension in Chrome 158 at 1280×800;
every frame is captured at device pixel ratio 1 except 05, whose popup is drawn at about 1.2× (see below). The
paths point at the files on disk.

1. Hero: the result card over an article, target Turkish, the selected paragraph highlighted behind it and the
   action row on its own line under the meta line — `store/screenshots/01-hero-card.png`. `node tools/screenshots.mjs
   card` re-takes it.
2. Word document in Verba's reader: headings, paragraphs and a table taken from a real .docx and translated
   in place, with "Document translated" in the top bar — `store/screenshots/06-document-reader.png`. `node
   tools/screenshots.mjs document` re-takes it; the file comes from `tools/doc-fixtures.mjs`
   (quarterly-report.docx) and goes in through the reader's own "Open file" picker.
3. PDF in Verba's own reader: the Usenix sample paper (css4.pub/2015/usenix/example.pdf) translated end to
   end, with "Document translated" in the status line, "Show original" and the "Open file" button in the
   top bar — `store/screenshots/04-pdf-viewer.png`. `node tools/screenshots.mjs pdf --engine ondevice --ext
   <unpacked verba-1.2.7.zip>` re-takes it from the package that ships. (The "Translating" counter only
   shows while the run is going and the restore button appears once it ends, so a frame holds one or the
   other.)
4. Whole-page translation in progress, the bar counting through the article's own paragraphs, caught at
   10 / 30 with the first paragraphs already Turkish — `store/screenshots/03-page-translation.png`. `node
   tools/screenshots.mjs page` takes just this frame (danluu.com/teach-debugging, light theme); the frame is
   written as soon as ten blocks are done, because one late block of the article has no on-device model.
5. Popup with a translated result, the engine and tone pickers, and the full-width "Translate a file" row
   (PDF · Word · Excel) under the Translate button — `store/screenshots/05-popup.png`. The popup is 384 px
   wide, so it is drawn at about 1.2× on a plain dark surface: the whole popup fits the 800 px frame and the
   text still reads once the store shows the frame at 640 px. No border, no shadow, nothing added. `node
   tools/screenshots.mjs popup` re-takes it. The result comes from the free API or the on-device engine, not
   a streamed AI reply, because the AI engine needs the owner's key.

CWS gets 01, 06, 04, 03 and 05 in that order: the document reader comes second because it is the 1.2.0
feature.

In reserve: the hover tooltip on a single word with Ctrl held (`store/screenshots/02-hover-tooltip.png`),
settings with glossary rows and per-site rules, the side panel with the local history list.

All six frames come from Chrome's on-device engine (`node tools/screenshots.mjs card hover page pdf popup
document --engine ondevice`), so MyMemory's free daily allowance was not needed. The UI is the same; only the
engine label in the card's meta line differs. Without the flag the script uses the free API again.

All six frames were taken from the unpacked `verba-1.2.6.zip`, so each one shows the build that ships, not the
working copy. 1.2.7 changes only the store copy of the icon, which no frame shows, so the frames still match
the current package. 02 is the same size and comes from the same run, so it can replace a frame later. To re-take any
frame from a package: `node tools/screenshots.mjs card hover page pdf popup document --ext <unpacked
verba-1.2.7.zip> --engine ondevice` reads that folder instead of `extension/`.

Capture these after loading the unpacked extension, on a real content page or a public PDF, with the browser at
1280×800 and device pixel ratio 1. Store screenshots must show the real UI.

Checked against the store's image rules on 13 December 2026: every file is 1280×800 at 24-bit PNG with no alpha,
full bleed with square corners, and no browser UI in any frame (no tab strip, address bar, window buttons or
toolbar). The store shows each frame at 640×400, so read the half-size copy before upload. 02 is in reserve
because its tooltip text is small at that size.

## Small promo tile (440×280)

`store/promo/small-verba-440x280.png` — the logo mark on the indigo→cyan gradient and the wordmark "Verba" beside
it, with a thin gradient rule along the bottom. The tile carries no other text, so it still reads at half size;
the mark sits 36 px from the left edge, inside the safe area, and there is no screenshot in it. 24-bit PNG, no
transparency.

## Marquee promo tile (1400×560)

`store/promo/marquee-verba-1400x560.png` — the same mark and wordmark at a larger size on the left, the tagline
"Read the world in your language." in Instrument Serif under it with "your language." in italic, a faint mark
bleeding off the right edge, and a short gradient rule at the bottom left. 24-bit PNG, no transparency.

Both tiles use the tokens from `landing/styles.css` (`#06050b` ground, `#f5f2fc` text, `#a6a1c0` muted, the
indigo→violet→cyan gradient, Inter and Instrument Serif) and are drawn by Chrome at device pixel ratio 1:

    node tools/promo.mjs

It writes both files again, so a brand change reaches the tiles in one run.

## Submission checklist

1. Create a Chrome Web Store developer account and pay the one-time US$5 fee.
2. Verify the contact email and enable 2FA on the publisher account.
3. Hosting is done: `landing/` runs on GitHub Pages at https://erdalbirinci.github.io/Verba/ with the
   policy at https://erdalbirinci.github.io/Verba/privacy.html. A push to `main` deploys it.
4. Zip the contents of `extension/` so `manifest.json` sits at the zip root — `node tools/package.mjs` does this,
   and checks the result against the manifest. CI runs the same check on every push.
5. Upload, paste the description, attach the five screenshots, add the privacy URL.
6. Fill the permission justifications above; reviewers reject vague answers.
7. Submit for review. Expect a few days; a policy rejection comes with a specific reason to fix.
8. After approval, replace the zip download with the store link on the landing page.

## Release notes for 1.2.7

The store copy of the icon now keeps 16 px of empty space on every side, as the Chrome Web Store asks, so the
mark is not cropped or shrunk in the listing. The toolbar icons are unchanged. The store images are checked on
every build now: `node tools/store-images.mjs` runs in CI, and a missing file or a frame that breaks a size,
colour or padding rule fails the run.

## Release notes for 1.2.6

A translated paragraph that starts with a link stays a paragraph. The whole answer used to be written into the
first text it found, so a page whose sentence began with a link turned that sentence into one long, styled link;
the text now goes into the block itself and the link keeps its own words. A short word no longer comes back
untranslated when the previous translation was into that same language: the direction is detected again. Longer
selections are split at a word boundary for the free API, so no word arrives in two pieces. Restore still returns
the exact original text and markup, and a new browser check (`node tools/page-check.mjs`) proves both on every run.
Settings are written out when the page closes, so a key typed just before closing is kept. The welcome page and
the store sheet now point at the GitHub Pages privacy policy.

## Release notes for 1.2.5

Whole-page translation works on the block now, not on every piece of inline text. A paragraph that carries
links, bold or italics used to reach the engine as a dozen fragments, so the result read like a word list
("A nehir doğal akarsu of tatlısu"). Verba now sends the whole paragraph in one request and writes the answer
back into it, so a translated page reads as sentences again. Inline elements stay where they are, and Restore
still brings the exact original text and markup back. Short pieces that used to be left behind, such as a
comma between two links, travel with their paragraph. Paragraphs longer than 2,000 characters are split into
parts, so one very long block cannot pass the per-request limit and be skipped.

## Release notes for 1.2.4

Selection and page translation no longer stop after the first blocks. A short label that the language detector
reads as another language -- a single word or a proper noun -- could not be translated on-device, and that one
error ended the whole page run: the opening blocks changed, the rest of the page kept its original language.
Verba now keeps the source language that worked for the text around it, so one odd word translates like its
neighbours, and a block the model cannot do skips itself instead of ending the run. Whole-page translation also
reaches much further: the old pass stopped silently at 30 blocks and still said "Page translated". It now takes
up to 400 blocks, and when a page is longer the bar says how many blocks are done and offers Continue. The
document reader says the same and continues where it stopped. Translators and the language detector are reused
during a run, so a long page finishes several times faster.

## Release notes for 1.2.3

A block the document reader cannot translate no longer stops the file. That line keeps its original text, the
rest of the document still translates, and the status line says how many blocks were left behind
("Document translated · blocks left as-is: 1"). The error now shows only when nothing at all could be
translated. Reports came from on-device runs of PDFs that carry short labels.

## Release notes for 1.2.2

The file reader is easier to find: the popup has a full-width "Translate a file" button under Translate, marked
with the file types it takes (PDF · Word · Excel). It opens the reader, where the file can also be dropped on the
page.

## Release notes for 1.2.1

Small update to the document reader: "Open file" is a real button now, so it can be reached with Tab and opened
with Enter or Space. Mouse and touch work as before, and the look is unchanged.

## Release notes for 1.2.0

Verba now reads Word and Excel files as well as PDFs. Open a .docx or .xlsx with the popup's new "Translate a
file" button, drop the file on the reader page, or right-click a document link and choose "Read this document
in Verba". Headings, paragraphs, tables and cells are taken from the file itself and translated in place, with
Show original to put the source text back; numbers and dates are left alone. Old .doc and .xls files get a clear
message, and the readers ship inside the package with no new dependency. The reader page also accepts a PDF from
the disk, and its Layout/Text switch now appears only when a PDF is open.

## Release notes for 1.1.0

Hover-to-translate with a configurable modifier, whole-page translation with restore, glossary terms,
local translation memory, tone control, streamed AI replies, and synced preferences (API keys stay local).
Page mode batches AI requests and can switch engines mid-run; bilingual mode keeps the original text;
per-site auto/never rules; selected phrases and whole paragraphs can be replaced in place; new content
in infinite feeds is translated as it arrives, capped per page so a feed cannot translate forever, with a one-click continue; PDF links open in Verba's own reader, where the whole document can be translated page by
page with progress and restored in one click; an opt-in local history panel, glossary import/export,
page and panel shortcuts, language-pack download progress and copyable diagnostics round out the release.
