/**
 * The content-script files, in the order they must run.
 *
 * There is no build step: base.js creates the `Verba` context, the page, hover
 * and card parts register themselves on it, and content.js boots the listeners.
 * The manifest lists the same files (it cannot import this module); background
 * and popup use this array when they inject the script into a tab that lost it.
 */
export const CONTENT_FILES = [
  "src/lib/stream.js",
  "src/lib/i18n.js",
  "src/content/base.js",
  "src/content/page.js",
  "src/content/hover.js",
  "src/content/card.js",
  "src/content.js",
];
