import "./lib/i18n.js";

const t = globalThis.VerbaI18n.t;
const el = (id) => document.getElementById(id);
const list = el("list");
const empty = el("empty");

globalThis.VerbaI18n.apply();
document.documentElement.lang = globalThis.VerbaI18n.lang();

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function render(items) {
  list.replaceChildren();
  empty.hidden = items.length > 0;

  for (const item of items) {
    const row = document.createElement("li");
    row.className = "entry";

    const source = document.createElement("p");
    source.className = "entry__source";
    source.textContent = item.source;

    const text = document.createElement("p");
    text.className = "entry__text";
    text.textContent = item.text;
    text.dir = "auto";

    const foot = document.createElement("div");
    foot.className = "entry__foot";

    const meta = document.createElement("span");
    meta.textContent = [item.target, item.engine, formatTime(item.at)].filter(Boolean).join(" · ");

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "entry__copy";
    copy.textContent = t("panelCopy");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(item.text);
        copy.textContent = t("panelCopied");
        setTimeout(() => (copy.textContent = t("panelCopy")), 1200);
      } catch {
        copy.textContent = t("panelCopyBlocked");
        setTimeout(() => (copy.textContent = t("panelCopy")), 1200);
      }
    });

    foot.append(meta, copy);
    row.append(source, text, foot);
    list.append(row);
  }
}

async function refresh() {
  const response = await chrome.runtime.sendMessage({ type: "verba:history" });
  render(Array.isArray(response?.items) ? response.items : []);
}

el("clear").addEventListener("click", async () => {
  const response = await chrome.runtime.sendMessage({ type: "verba:history", action: "clear" });
  render(Array.isArray(response?.items) ? response.items : []);
});

el("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

refresh().catch((error) => console.error("Verba history failed to load", error));
