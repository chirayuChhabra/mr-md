import {
	frameRedrawRuntime,
	simulationAuthoringRuntime,
	workspaceKeyboardBridge,
} from "./simulation-runtime.js";
import { snapshotRuntimeCode } from "./snapshot-runtime.js";

const inlineJsCache = new Map<string, string>();

/** Strip full-line/block comments and leading indentation while keeping expression formatting intact. */
export function minifyInlineJs(code: string): string {
	const cached = inlineJsCache.get(code);
	if (cached !== undefined) return cached;
	const result = code
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("//"))
		.join("\n");
	inlineJsCache.set(code, result);
	return result;
}

export const sharedIframeThemeAndTelemetryRuntime = `
window.__bkTheme = { colors: {}, theme: "light", palette: "ink", ui: "standard" };
window.bkThemeMode = function() {
  const rootTheme = window.__bkTheme.theme;
  if (rootTheme === "auto") {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? "dark" : "light";
  }
  return rootTheme || "light";
};
window.bkColor = function(name) {
  if (window.__bkTheme.colors && window.__bkTheme.colors[name]) {
    return window.__bkTheme.colors[name];
  }
  const isDark = window.bkThemeMode() === "dark";
  const fallbacks = {
    bg: isDark ? "#080c14" : "#f8fafc",
    paper: isDark ? "#0f172a" : "#ffffff",
    accent: isDark ? "#38bdf8" : "#0284c7",
    "accent-soft": isDark ? "rgba(56, 189, 248, 0.2)" : "rgba(2, 132, 199, 0.15)",
    text: isDark ? "#f1f5f9" : "#0f172a",
    "text-light": isDark ? "#94a3b8" : "#64748b",
    line: isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.08)",
    "line-strong": isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(15, 23, 42, 0.18)"
  };
  return fallbacks[name] || (isDark ? "#ffffff" : "#000000");
};
window.bkUi = function() { return window.__bkTheme.ui; };
function bkSyncBackground() {
  const bg = window.bkColor("bg");
  if (bg) {
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
  }
}
bkSyncBackground();
window.addEventListener("message", function(e) {
  if (e.source !== window.parent) return;
  if (e.data && e.data.type === "bk:theme-sync") {
    window.__bkTheme = e.data.state;
    const background = window.__bkTheme.colors && window.__bkTheme.colors.bg;
    if (background) {
      document.documentElement.style.backgroundColor = background;
      document.body.style.backgroundColor = background;
    } else {
      bkSyncBackground();
    }
    window.dispatchEvent(new CustomEvent("bk:theme-changed", { detail: window.__bkTheme }));
  }
});
if (window.parent && window.parent !== window) {
  window.parent.postMessage({ type: "bk:request-theme" }, "*");
}
window.bkTelemetry = function(data) {
  if (!data || typeof data !== "object") return;
  if (window.parent && window.parent !== window) {
    try {
      window.parent.postMessage({ type: "bk:telemetry", data: data }, "*");
    } catch (_) {}
  }
};
`;

const sharedRuntimeCache = new Map<boolean, string>();

export function sharedIframePreamble(includeKeyboardBridge: boolean): string {
	const cached = sharedRuntimeCache.get(includeKeyboardBridge);
	if (cached !== undefined) return cached;
	const raw = [
		simulationAuthoringRuntime,
		snapshotRuntimeCode,
		frameRedrawRuntime,
		includeKeyboardBridge ? workspaceKeyboardBridge : "",
		sharedIframeThemeAndTelemetryRuntime,
	].join("\n");
	const minified = minifyInlineJs(raw);
	sharedRuntimeCache.set(includeKeyboardBridge, minified);
	return minified;
}
