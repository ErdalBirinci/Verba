import { AI_PROVIDERS, ENGINES, TONES, translate, translateBatch, translateStream } from "./lib/engines.js";
import { AUTO_LANGUAGE, LANGUAGES } from "./lib/languages.js";
import { loadSettings, saveSettings } from "./lib/settings.js";
import { addHistory, clearHistory, loadHistory } from "./lib/history.js";
import { CONTENT_FILES } from "./lib/content-files.js";
import { isPdfUrl, viewerUrl } from "./lib/pdf.js";
import "./lib/i18n.js";

const MENU_SELECTION = "verba-translate-selection";
const MENU_PAGE = "verba-translate-page";
const MENU_DOCUMENT = "verba-open-document";

// Chrome starts a download for these, so the viewer opens from the link menu
// instead of following the navigation.
const DOCUMENT_LINKS = ["*://*/*.docx*", "*://*/*.docm*", "*://*/*.doc*", "*://*/*.xlsx*", "*://*/*.xlsm*", "*://*/*.xls*"];
const CARD_MESSAGE = "verba:open-card";
const PAGE_MESSAGE = "verba:translate-page";
const STREAM_PORT = "verba-stream";
const VIEWER_PAGE = "src/viewer.html";

const t = globalThis.VerbaI18n.t;

function errorInfo(error) {
  return {
    message: error?.message ?? t("errorGeneric"),
    code: error?.code ?? "error",
  };
}

function remember(settings, request, result) {
  if (!settings.rememberHistory || !result?.text) return;
  addHistory({
    source: String(request.text ?? ""),
    text: result.text,
    target: result.target ?? request.target,
    engine: result.engine,
  });
}

async function openSidePanel(windowId) {
  try {
    await chrome.sidePanel.open(windowId ? { windowId } : undefined);
    return true;
  } catch {
    return false;
  }
}

try {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })?.catch?.(() => {});
} catch {
  // Older Chrome builds have no side panel API.
}

/* ------------------------------------------------------------------ *
 * PDFs and document links
 * ------------------------------------------------------------------ */

function viewerUrlFor(fileUrl, translate) {
  return viewerUrl(chrome.runtime.getURL(VIEWER_PAGE), fileUrl, translate);
}

/** Reopens a PDF tab in the viewer; resolves to whether the tab moved. */
async function openPdfInViewer(tab, translate) {
  if (!tab?.id || !tab.url) return false;
  try {
    await chrome.tabs.update(tab.id, { url: viewerUrlFor(tab.url, translate) });
    return true;
  } catch {
    return false;
  }
}

chrome.webNavigation?.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0 || !isPdfUrl(details.url)) return;
  chrome.tabs.update(details.tabId, { url: viewerUrlFor(details.url, false) }).catch(() => {});
});

function createContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: MENU_SELECTION,
        // "%s" is filled in by Chrome with the selected text.
        title: t("menuSelection", ["%s"]),
        contexts: ["selection"],
      },
      () => void chrome.runtime.lastError
    );
    chrome.contextMenus.create(
      {
        id: MENU_PAGE,
        title: t("menuPage"),
        contexts: ["page"],
      },
      () => void chrome.runtime.lastError
    );
    chrome.contextMenus.create(
      {
        id: MENU_DOCUMENT,
        title: t("menuDocument"),
        contexts: ["link"],
        targetUrlPatterns: DOCUMENT_LINKS,
      },
      () => void chrome.runtime.lastError
    );
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  createContextMenu();
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/welcome.html") });
  }
});
chrome.runtime.onStartup.addListener(createContextMenu);

async function bootstrap() {
  // Content scripts get preferences only; API keys never leave the extension pages.
  const { apiKeys, ...settings } = await loadSettings();
  return {
    ok: true,
    settings,
    languages: LANGUAGES,
    auto: AUTO_LANGUAGE,
    engines: ENGINES,
    providers: AI_PROVIDERS,
    tones: TONES,
    onDevice: typeof globalThis.Translator?.create === "function",
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return undefined;

  if (message.type === "verba:bootstrap") {
    bootstrap()
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: errorInfo(error) }));
    return true;
  }

  if (message.type === "verba:translate") {
    (async () => {
      const settings = await loadSettings();
      try {
        const result = await translate(message.payload ?? {}, settings);
        remember(settings, message.payload ?? {}, result);
        sendResponse({ ok: true, result });
      } catch (error) {
        sendResponse({ ok: false, error: errorInfo(error) });
      }
    })();
    return true;
  }

  if (message.type === "verba:translate-batch") {
    (async () => {
      const settings = await loadSettings();
      try {
        const result = await translateBatch(message.payload ?? {}, settings);
        sendResponse({ ok: true, result });
      } catch (error) {
        sendResponse({ ok: false, error: errorInfo(error) });
      }
    })();
    return true;
  }

  if (message.type === "verba:save-settings") {
    saveSettings(message.patch ?? {})
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((error) => sendResponse({ ok: false, error: errorInfo(error) }));
    return true;
  }

  if (message.type === "verba:open-options") {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "verba:open-side-panel") {
    openSidePanel(_sender?.tab?.windowId).then((ok) => sendResponse({ ok }));
    return true;
  }

  if (message.type === "verba:open-pdf") {
    (async () => {
      try {
        const tab = await chrome.tabs.get(message.tabId);
        sendResponse({ ok: await openPdfInViewer(tab, message.translate !== false) });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === "verba:history") {
    (async () => {
      if (message.action === "clear") await clearHistory();
      sendResponse({ ok: true, items: await loadHistory() });
    })();
    return true;
  }

  return undefined;
});

/* ------------------------------------------------------------------ *
 * Streaming channel
 * ------------------------------------------------------------------ */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== STREAM_PORT) return;

  let controller = null;

  port.onDisconnect.addListener(() => {
    controller?.abort();
    controller = null;
  });

  port.onMessage.addListener((message) => {
    if (message?.type !== "verba:translate-stream") return;

    controller?.abort();
    controller = new AbortController();
    const current = controller;

    (async () => {
      const settings = await loadSettings();
      try {
        const result = await translateStream(message.payload ?? {}, settings, {
          signal: current.signal,
          onDelta: (text) => {
            if (current.signal.aborted) return;
            try {
              port.postMessage({ type: "delta", text });
            } catch {
              current.abort();
            }
          },
          onStatus: (status) => {
            if (current.signal.aborted) return;
            try {
              port.postMessage({ type: "status", ...status });
            } catch {
              current.abort();
            }
          },
        });
        remember(settings, message.payload ?? {}, result);
        port.postMessage({ type: "done", result });
      } catch (error) {
        if (error?.name === "AbortError") return;
        try {
          port.postMessage({ type: "error", error: errorInfo(error) });
        } catch {
          // The port closed while the request was in flight.
        }
      }
    })();
  });
});

/* ------------------------------------------------------------------ *
 * Tab messaging
 * ------------------------------------------------------------------ */

/** Send a message to a tab, injecting the content script when needed. */
async function sendToTab(tabId, message) {
  if (!tabId) return false;
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return true;
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
      await chrome.tabs.sendMessage(tabId, message);
      return true;
    } catch {
      // Chrome pages and the web store do not allow injection; PDF tabs are
      // reopened in the viewer by the callers instead.
      try {
        chrome.action.setBadgeBackgroundColor({ color: "#a855f7" });
        chrome.action.setBadgeText({ text: "!", tabId });
        setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }), 2500);
      } catch {
        // The tab may already be gone.
      }
      return false;
    }
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_DOCUMENT && info.linkUrl) {
    chrome.tabs.create({ url: viewerUrlFor(info.linkUrl, true) }).catch(() => {});
    return;
  }

  if (isPdfUrl(tab?.url)) {
    openPdfInViewer(tab, info.menuItemId === MENU_PAGE);
    return;
  }

  if (info.menuItemId === MENU_SELECTION) {
    sendToTab(tab?.id, {
      type: CARD_MESSAGE,
      text: (info.selectionText ?? "").trim(),
      autoTranslate: true,
    });
    return;
  }
  if (info.menuItemId === MENU_PAGE) {
    sendToTab(tab?.id, { type: PAGE_MESSAGE });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  if (isPdfUrl(tab.url)) {
    openPdfInViewer(tab, command === "translate-page");
    return;
  }

  if (command === "translate-page") {
    sendToTab(tab.id, { type: PAGE_MESSAGE });
    return;
  }

  if (command === "open-panel") {
    openSidePanel(tab.windowId);
    return;
  }

  if (command !== "translate-selection") return;

  let text = "";
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => String(window.getSelection() ?? ""),
    });
    text = String(injection?.result ?? "").trim();
  } catch {
    text = "";
  }

  sendToTab(tab.id, { type: CARD_MESSAGE, text, autoTranslate: Boolean(text) });
});
