/**
 * Shared streaming client for the background port.
 *
 * The popup imports this file (it is a valid ES module with no exports, so the
 * side effect runs first); the content parts load it as a plain script ahead of
 * base.js. Both surfaces therefore use one implementation instead of a copy
 * each. The result is attached to `globalThis.VerbaStream`.
 *
 * A rejection with `error.code === "port"` means the channel itself failed
 * (disconnect, timeout) before the translation finished; callers retry that
 * case with the one-shot `verba:translate` message.
 */
(function (global) {
  "use strict";

  const PORT_NAME = "verba-stream";
  const TIMEOUT_MS = 45000;

  function portFailure(message) {
    const error = new Error(message);
    error.code = "port";
    return error;
  }

  /** Integer 0–100 for a "downloading" status, shared by popup and content. */
  function downloadPercent(status) {
    return Math.round(Math.max(0, Math.min(1, Number(status?.progress) || 0)) * 100);
  }

  function requestTranslateStream(payload, onDelta, onStatus) {
    return new Promise((resolve, reject) => {
      let port;
      try {
        port = chrome.runtime.connect({ name: PORT_NAME });
      } catch (error) {
        reject(error);
        return;
      }

      let settled = false;
      let timer = 0;

      const finish = (settle, value) => {
        if (settled) return;
        settled = true;
        global.clearTimeout(timer);
        try {
          port.disconnect();
        } catch {
          // The port may already be gone.
        }
        settle(value);
      };

      timer = global.setTimeout(() => finish(reject, portFailure("timeout")), TIMEOUT_MS);

      port.onMessage.addListener((message) => {
        if (message?.type === "delta") {
          onDelta?.(message.text ?? "");
          return;
        }
        if (message?.type === "status") {
          onStatus?.(message);
          return;
        }
        if (message?.type === "done") {
          finish(resolve, message.result);
          return;
        }
        if (message?.type === "error") {
          const error = new Error(message.error?.message ?? "Translation failed.");
          error.code = message.error?.code;
          finish(reject, error);
        }
      });

      port.onDisconnect.addListener(() => finish(reject, portFailure("disconnected")));

      try {
        port.postMessage({ type: "verba:translate-stream", payload });
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  global.VerbaStream = { PORT_NAME, requestTranslateStream, downloadPercent };
})(globalThis);
