export const MARIMO_ISLANDS_VERSION = "0.26.0";
export const MARIMO_ISLANDS_CDN_BASE = `https://cdn.jsdelivr.net/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}`;
export const MARIMO_ISLANDS_CSS_URL = `${MARIMO_ISLANDS_CDN_BASE}/dist/style.css`;
export const MARIMO_ISLANDS_JS_URL = `${MARIMO_ISLANDS_CDN_BASE}/dist/main.js`;

function trimTrailingSlashes(value: string): string {
	let end = value.length;
	while (end > 0 && value.charCodeAt(end - 1) === 47) {
		end--;
	}
	return value.slice(0, end);
}

export function resolveMarimoAssetUrls(assetBase?: string): {
	base: string;
	cssUrl: string;
	jsUrl: string;
	isCustom: boolean;
} {
	const cleaned = assetBase ? trimTrailingSlashes(assetBase.trim()) : "";
	if (cleaned) {
		return {
			base: cleaned,
			cssUrl: `${cleaned}/dist/style.css`,
			jsUrl: `${cleaned}/dist/main.js`,
			isCustom: true,
		};
	}
	return {
		base: MARIMO_ISLANDS_CDN_BASE,
		cssUrl: MARIMO_ISLANDS_CSS_URL,
		jsUrl: MARIMO_ISLANDS_JS_URL,
		isCustom: false,
	};
}

/**
 * Stylesheet titled `marimo-bk-theme` so Marimo's Shadow DOM `copyStyles()`
 * adopts it into every `marimo-*` UI component, driven by inherited `--bk-m-*` tokens.
 */
export const MARIMO_BK_UI_CSS = `
:root {
  --bk-m-accent: var(--accent, #2563eb);
  --bk-m-accent-fg: var(--accent-foreground, #ffffff);
  --bk-m-accent-soft: var(--accent-soft, rgba(37, 99, 235, 0.1));
  --bk-m-ink: var(--ink, #09090b);
  --bk-m-muted: var(--muted, #71717a);
  --bk-m-paper: var(--paper, #ffffff);
  --bk-m-bg: var(--bg, #f5f8fc);
  --bk-m-line: var(--line, #e2e8f0);
  --bk-m-line-strong: var(--line-strong, #cbd5e1);
  --bk-m-font-sans: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  --bk-m-font-display: var(--font-display, Georgia, serif);
  --bk-m-font-mono: var(--font-mono, ui-monospace, monospace);
  --bk-m-radius: 7px;
  --bk-m-pill-radius: 9999px;
  --bk-m-checkbox-radius: 4px;
  --bk-m-ctrl-bg: var(--bk-m-paper);
  --bk-m-ctrl-border: 1px solid var(--bk-m-line-strong);
  --bk-m-ctrl-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  --bk-m-ctrl-focus-shadow: 0 0 0 2px var(--bk-m-accent-soft);
  --bk-m-thumb-size: 16px;
  --bk-m-thumb-bg: var(--bk-m-paper);
  --bk-m-thumb-border: 2px solid var(--bk-m-accent);
  --bk-m-thumb-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}

html[data-theme="dark"], .bk-shell[data-theme="dark"] {
  --bk-m-ctrl-bg: color-mix(in srgb, var(--bk-m-ink) 4%, var(--bk-m-paper));
  --bk-m-ctrl-border: 1px solid color-mix(in srgb, var(--bk-m-ink) 14%, var(--bk-m-line-strong));
  --bk-m-ctrl-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  --bk-m-thumb-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
}

html[data-ui="neo"], .bk-shell[data-ui="neo"] {
  --bk-m-radius: 0px;
  --bk-m-pill-radius: 0px;
  --bk-m-checkbox-radius: 0px;
  --bk-m-ctrl-bg: var(--bk-m-paper);
  --bk-m-ctrl-border: 1.5px solid color-mix(in srgb, var(--bk-m-ink) 72%, var(--bk-m-line-strong));
  --bk-m-ctrl-shadow: 2px 2px 0px color-mix(in srgb, var(--bk-m-ink) 18%, var(--bk-m-line-strong));
  --bk-m-ctrl-focus-shadow: 2px 2px 0px var(--bk-m-accent);
  --bk-m-thumb-size: 16px;
  --bk-m-thumb-bg: var(--bk-m-paper);
  --bk-m-thumb-border: 2px solid var(--bk-m-accent);
  --bk-m-thumb-shadow: 1.5px 1.5px 0px color-mix(in srgb, var(--bk-m-ink) 28%, transparent);
}

html[data-ui="neo"][data-theme="dark"], .bk-shell[data-ui="neo"][data-theme="dark"] {
  --bk-m-ctrl-bg: color-mix(in srgb, var(--bk-m-ink) 4%, var(--bk-m-paper));
  --bk-m-ctrl-border: 1.5px solid color-mix(in srgb, var(--bk-m-ink) 22%, var(--bk-m-line-strong));
  --bk-m-ctrl-shadow: 2px 2px 0px rgba(0, 0, 0, 0.55);
  --bk-m-ctrl-focus-shadow: 2px 2px 0px var(--bk-m-accent);
  --bk-m-thumb-bg: var(--bk-m-paper);
  --bk-m-thumb-border: 2px solid var(--bk-m-accent);
  --bk-m-thumb-shadow: 1.5px 1.5px 0px rgba(0, 0, 0, 0.7);
}

html[data-ui="playful"], .bk-shell[data-ui="playful"] {
  --bk-m-radius: 10px;
  --bk-m-pill-radius: 9999px;
  --bk-m-checkbox-radius: 6px;
  --bk-m-ctrl-bg: var(--bk-m-paper);
  --bk-m-ctrl-border: 1.5px solid var(--bk-m-line-strong);
  --bk-m-ctrl-shadow: 0 2px 6px color-mix(in srgb, var(--bk-m-accent) 14%, rgba(0, 0, 0, 0.06));
  --bk-m-ctrl-focus-shadow: 0 0 0 3px var(--bk-m-accent-soft);
  --bk-m-thumb-size: 17px;
  --bk-m-thumb-bg: var(--bk-m-accent);
  --bk-m-thumb-border: 2px solid var(--bk-m-paper);
  --bk-m-thumb-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
}

html[data-ui="playful"][data-theme="dark"], .bk-shell[data-ui="playful"][data-theme="dark"] {
  --bk-m-ctrl-bg: color-mix(in srgb, var(--bk-m-ink) 4%, var(--bk-m-paper));
  --bk-m-ctrl-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
}

.marimo {
  color: var(--bk-m-ink);
  font-family: var(--bk-m-font-sans);
}

.marimo label,
.marimo .mo-label,
.marimo .markdown,
.marimo .prose {
  color: var(--bk-m-ink) !important;
  font-family: var(--bk-m-font-sans) !important;
}

.marimo .mo-label {
  gap: 8px 12px !important;
}

.marimo label {
  font-size: 13px !important;
  font-weight: 500 !important;
  letter-spacing: -0.005em;
}

.marimo code,
.marimo pre {
  font-family: var(--bk-m-font-mono) !important;
}

.marimo a {
  color: var(--bk-m-accent) !important;
}

/* Display KaTeX inside marimo-tex Shadow DOM: scroll cleanly instead of overflowing frame */
:host(:has(.katex-display)) {
  display: block;
  max-width: 100%;
}

.marimo .katex-display {
  display: block !important;
  max-width: 100% !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  padding: 6px 2px !important;
  margin: 0.65em 0 !important;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--bk-m-ink) 22%, transparent) transparent;
}

.marimo .katex-display::-webkit-scrollbar {
  height: 5px;
}

.marimo .katex-display::-webkit-scrollbar-track {
  background: transparent;
}

.marimo .katex-display::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--bk-m-ink) 22%, transparent);
  border-radius: 9999px;
}

/* Slider & Range Slider */
.marimo [data-testid="track"] {
  height: 6px !important;
  background: color-mix(in srgb, var(--bk-m-ink) 16%, transparent) !important;
  border-radius: var(--bk-m-pill-radius) !important;
  border: none !important;
  overflow: hidden !important;
}

.marimo [data-testid="range"] {
  background: var(--bk-m-accent) !important;
  border-radius: var(--bk-m-pill-radius) !important;
}

.marimo [data-testid="thumb"],
.marimo [role="slider"] {
  width: var(--bk-m-thumb-size) !important;
  height: var(--bk-m-thumb-size) !important;
  border-radius: var(--bk-m-pill-radius) !important;
  border: var(--bk-m-thumb-border) !important;
  background: var(--bk-m-thumb-bg) !important;
  box-shadow: var(--bk-m-thumb-shadow) !important;
  cursor: grab !important;
  transition: transform 0.12s ease, background-color 0.12s ease, border-color 0.12s ease !important;
}

.marimo [data-testid="thumb"]:hover,
.marimo [role="slider"]:hover {
  background: var(--bk-m-accent) !important;
  border-color: var(--bk-m-accent) !important;
  transform: scale(1.06);
}

.marimo [role="slider"]:focus-visible {
  background: var(--bk-m-accent) !important;
  border-color: var(--bk-m-accent) !important;
  outline: 2px solid color-mix(in srgb, var(--bk-m-accent) 45%, transparent) !important;
  outline-offset: 2px !important;
}

/* Action Buttons (skip checkboxes, switches, radios, tabs, comboboxes, link buttons, and compact icon buttons) */
.marimo button:not([role="switch"]):not([role="checkbox"]):not([role="radio"]):not([role="tab"]):not([role="combobox"]):not(.text-link):not(.h-5.w-5):not(.latex-tangle__reset) {
  border-radius: var(--bk-m-radius) !important;
  border: var(--bk-m-ctrl-border) !important;
  box-shadow: var(--bk-m-ctrl-shadow) !important;
  background: var(--bk-m-ctrl-bg) !important;
  color: var(--bk-m-ink) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-weight: 500 !important;
  transition: transform 0.12s ease, border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease !important;
}

.marimo button:not([role="switch"]):not([role="checkbox"]):not([role="radio"]):not([role="tab"]):not([role="combobox"]):not(.text-link):not(.h-5.w-5):not(.latex-tangle__reset):hover:not(:disabled) {
  border-color: var(--bk-m-accent) !important;
  background: color-mix(in srgb, var(--bk-m-accent) 8%, var(--bk-m-ctrl-bg)) !important;
}

.marimo button.text-link {
  border: none !important;
  box-shadow: none !important;
  background: transparent !important;
  color: var(--bk-m-accent) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-weight: 500 !important;
}

.marimo button.bg-primary,
.marimo button.bg-blue-500,
.marimo button.bg-green-500,
.marimo button[data-kind="info"] {
  background: var(--bk-m-accent) !important;
  color: var(--bk-m-accent-fg) !important;
  border-color: var(--bk-m-accent) !important;
}

/* Marimo floating cell copy / re-run buttons */
marimo-island .absolute.top-0.right-0 button {
  width: 24px !important;
  height: 24px !important;
  padding: 0 !important;
  border-radius: var(--bk-m-radius) !important;
  border: 1px solid var(--bk-m-line-strong) !important;
  box-shadow: none !important;
  background: color-mix(in srgb, var(--bk-m-paper) 92%, transparent) !important;
  color: var(--bk-m-muted) !important;
}

marimo-island .absolute.top-0.right-0 button:hover {
  color: var(--bk-m-ink) !important;
  border-color: var(--bk-m-accent) !important;
  background: var(--bk-m-paper) !important;
}

/* Text, Number, Textarea, Select, Dropdown */
.marimo input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not(.border-none):not(.border-0),
.marimo textarea,
.marimo select,
.marimo [role="combobox"] {
  background: var(--bk-m-ctrl-bg) !important;
  color: var(--bk-m-ink) !important;
  border: var(--bk-m-ctrl-border) !important;
  border-radius: var(--bk-m-radius) !important;
  box-shadow: var(--bk-m-ctrl-shadow) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-size: 13px !important;
  line-height: 1.35 !important;
  box-sizing: border-box !important;
}

.marimo select,
.marimo [data-testid="marimo-plugin-text-input"],
.marimo [data-testid="marimo-plugin-number-input"],
.marimo [role="combobox"] {
  min-height: 32px !important;
  height: auto !important;
  padding: 5px 10px !important;
  margin-bottom: 0 !important;
}

.marimo select {
  padding-right: 26px !important;
}

.marimo [data-testid="marimo-plugin-text-input"] {
  font-family: var(--bk-m-font-mono) !important;
  font-size: 12.5px !important;
}

.marimo input.border-none,
.marimo input.border-0 {
  border: none !important;
  box-shadow: none !important;
  background: transparent !important;
  color: var(--bk-m-ink) !important;
  font-family: var(--bk-m-font-sans) !important;
}

.marimo input:not([type="checkbox"]):not([type="radio"]):not(.border-none):not(.border-0):focus,
.marimo input:not([type="checkbox"]):not([type="radio"]):not(.border-none):not(.border-0):focus-visible,
.marimo textarea:focus,
.marimo select:focus,
.marimo [role="combobox"]:focus {
  border-color: var(--bk-m-accent) !important;
  box-shadow: var(--bk-m-ctrl-focus-shadow) !important;
  outline: none !important;
}

/* Checkbox, Switch, Radio */
.marimo [role="checkbox"] {
  border: 1.5px solid color-mix(in srgb, var(--bk-m-ink) 32%, var(--bk-m-line-strong)) !important;
  border-radius: var(--bk-m-checkbox-radius) !important;
  background: var(--bk-m-ctrl-bg) !important;
  box-shadow: none !important;
  color: var(--bk-m-accent-fg) !important;
  transition: background-color 0.12s ease, border-color 0.12s ease !important;
}

.marimo [role="checkbox"]:hover:not(:disabled) {
  border-color: var(--bk-m-accent) !important;
}

.marimo [role="checkbox"][data-state="checked"],
.marimo [role="checkbox"][data-state="indeterminate"],
.marimo [role="checkbox"][aria-checked="true"],
.marimo [role="checkbox"][aria-checked="mixed"] {
  background: var(--bk-m-accent) !important;
  border-color: var(--bk-m-accent) !important;
  color: var(--bk-m-accent-fg) !important;
}

.marimo [role="switch"] {
  border: 1px solid color-mix(in srgb, var(--bk-m-ink) 20%, var(--bk-m-line-strong)) !important;
  border-radius: var(--bk-m-pill-radius) !important;
  background: color-mix(in srgb, var(--bk-m-ink) 14%, transparent) !important;
  box-shadow: none !important;
}

.marimo [role="switch"][data-state="checked"],
.marimo [role="switch"][aria-checked="true"] {
  background: var(--bk-m-accent) !important;
  border-color: var(--bk-m-accent) !important;
}

.marimo [role="switch"] > span {
  border-radius: var(--bk-m-pill-radius) !important;
  background: var(--bk-m-paper) !important;
}

.marimo [role="radio"] {
  border: 1.5px solid color-mix(in srgb, var(--bk-m-ink) 32%, var(--bk-m-line-strong)) !important;
  border-radius: var(--bk-m-pill-radius) !important;
  background: var(--bk-m-ctrl-bg) !important;
  box-shadow: none !important;
}

.marimo [role="radio"][data-state="checked"],
.marimo [role="radio"][aria-checked="true"] {
  border-color: var(--bk-m-accent) !important;
  color: var(--bk-m-accent) !important;
}

/* Tabs */
.marimo [role="tablist"] {
  border-bottom: 1px solid var(--bk-m-line) !important;
  background: transparent !important;
  gap: 4px !important;
}

.marimo [role="tab"] {
  border-radius: var(--bk-m-radius) var(--bk-m-radius) 0 0 !important;
  color: var(--bk-m-muted) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
  border-bottom: 2px solid transparent !important;
  transition: color 0.14s ease, border-color 0.14s ease !important;
}

.marimo [role="tab"]:hover {
  color: var(--bk-m-ink) !important;
}

.marimo [role="tab"][aria-selected="true"] {
  color: var(--bk-m-accent) !important;
  border-bottom: 2px solid var(--bk-m-accent) !important;
  background: transparent !important;
}

/* Stat cards & Callouts */
.marimo .text-card-foreground {
  padding: 12px 14px !important;
  color: var(--bk-m-ink) !important;
}

.marimo .text-card-foreground h3 {
  color: var(--bk-m-muted) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-size: 11.5px !important;
  font-weight: 500 !important;
  letter-spacing: 0.01em !important;
}

.marimo .text-card-foreground .text-2xl {
  font-family: var(--bk-m-font-mono) !important;
  font-variant-numeric: tabular-nums !important;
  font-size: 1.28rem !important;
  font-weight: 650 !important;
  letter-spacing: -0.02em !important;
  color: var(--bk-m-ink) !important;
}

.marimo .callout {
  border-radius: var(--bk-m-radius) !important;
  border: 1px solid var(--bk-m-line-strong) !important;
  box-shadow: var(--bk-m-ctrl-shadow) !important;
  background: color-mix(in srgb, var(--bk-m-ink) 3%, var(--bk-m-paper)) !important;
  color: var(--bk-m-ink) !important;
}

/* Data tables */
.marimo table {
  border-color: var(--bk-m-line) !important;
  font-family: var(--bk-m-font-sans) !important;
}

.marimo th {
  color: var(--bk-m-muted) !important;
  font-weight: 600 !important;
  border-color: var(--bk-m-line) !important;
}

.marimo td {
  border-color: var(--bk-m-line) !important;
}

/* Anywidget / wigglystuff TangleLatex styled as a native Mr. Markdown LaTeX block */
.latex-tangle,
.latex-tangle.latex-tangle--theme-light,
.latex-tangle.latex-tangle--theme-dark {
  --lt-surface: transparent !important;
  --lt-stage: transparent !important;
  --lt-ink: var(--bk-m-ink) !important;
  --lt-muted: var(--bk-m-muted) !important;
  --lt-line: var(--bk-m-line) !important;
  width: 100% !important;
  max-width: 100% !important;
  font-family: var(--bk-m-font-sans) !important;
}

.latex-tangle__stage {
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  background: transparent !important;
  padding-inline: 0 !important;
  min-height: 0 !important;
}

.latex-tangle__formula {
  color: var(--bk-m-ink) !important;
  font-size: clamp(1.1rem, 2.2vw, 1.44rem) !important;
}

.latex-tangle__label {
  color: var(--bk-m-muted) !important;
}

.latex-tangle__footer {
  display: flex !important;
  justify-content: flex-end !important;
  margin-top: 2px !important;
}

.marimo button.latex-tangle__reset,
.latex-tangle__reset {
  border: none !important;
  border-radius: var(--bk-m-radius) !important;
  background: transparent !important;
  box-shadow: none !important;
  color: var(--bk-m-muted) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-size: 11.5px !important;
  padding: 2px 6px !important;
  opacity: 0.65 !important;
  transition: opacity 120ms ease, color 120ms ease !important;
}

.latex-tangle__reset:hover {
  opacity: 1 !important;
  color: var(--bk-m-ink) !important;
}
`;
