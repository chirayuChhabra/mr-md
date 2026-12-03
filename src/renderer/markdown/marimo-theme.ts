export const MARIMO_ISLANDS_VERSION = "0.26.0";
export const MARIMO_ISLANDS_CSS_URL = `https://cdn.jsdelivr.net/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}/dist/style.css`;
export const MARIMO_ISLANDS_JS_URL = `https://cdn.jsdelivr.net/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}/dist/main.js`;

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
  --bk-m-radius: 8px;
  --bk-m-pill-radius: 9999px;
  --bk-m-checkbox-radius: 4px;
  --bk-m-ctrl-border: 1px solid var(--bk-m-line-strong);
  --bk-m-ctrl-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
  --bk-m-track-border: none;
  --bk-m-thumb-size: 16px;
  --bk-m-thumb-bg: var(--bk-m-paper);
  --bk-m-thumb-border: 2px solid var(--bk-m-accent);
}

html[data-ui="neo"], .bk-shell[data-ui="neo"] {
  --bk-m-radius: 0px;
  --bk-m-pill-radius: 0px;
  --bk-m-checkbox-radius: 0px;
  --bk-m-ctrl-border: 2px solid var(--bk-m-ink);
  --bk-m-ctrl-shadow: 2px 2px 0px var(--bk-m-ink);
  --bk-m-track-border: 1.5px solid var(--bk-m-ink);
  --bk-m-thumb-size: 18px;
  --bk-m-thumb-bg: var(--bk-m-paper);
  --bk-m-thumb-border: 2px solid var(--bk-m-ink);
}

html[data-ui="playful"], .bk-shell[data-ui="playful"] {
  --bk-m-radius: 12px;
  --bk-m-pill-radius: 9999px;
  --bk-m-checkbox-radius: 6px;
  --bk-m-ctrl-border: 1.5px solid var(--bk-m-line-strong);
  --bk-m-ctrl-shadow: 0 2px 6px color-mix(in srgb, var(--bk-m-accent) 22%, transparent);
  --bk-m-track-border: none;
  --bk-m-thumb-size: 18px;
  --bk-m-thumb-bg: var(--bk-m-accent);
  --bk-m-thumb-border: 2px solid var(--bk-m-paper);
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

.marimo code,
.marimo pre {
  font-family: var(--bk-m-font-mono) !important;
}

.marimo a {
  color: var(--bk-m-accent) !important;
}

/* Slider & Range Slider */
.marimo [data-testid="track"] {
  background: color-mix(in srgb, var(--bk-m-ink) 14%, transparent) !important;
  border-radius: var(--bk-m-pill-radius) !important;
  border: var(--bk-m-track-border) !important;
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
  box-shadow: var(--bk-m-ctrl-shadow) !important;
}

.marimo [data-testid="thumb"]:hover,
.marimo [role="slider"]:hover,
.marimo [role="slider"]:focus-visible {
  background: var(--bk-m-accent) !important;
  border-color: var(--bk-m-accent) !important;
}

/* Buttons */
.marimo button:not([role="switch"]):not([role="checkbox"]):not([role="radio"]):not([role="tab"]):not([role="combobox"]) {
  border-radius: var(--bk-m-radius) !important;
  border: var(--bk-m-ctrl-border) !important;
  box-shadow: var(--bk-m-ctrl-shadow) !important;
  background: var(--bk-m-paper) !important;
  color: var(--bk-m-ink) !important;
  font-family: var(--bk-m-font-sans) !important;
  font-weight: 500 !important;
  transition: transform 0.12s ease, border-color 0.15s ease, background-color 0.15s ease !important;
}

.marimo button[class*="bg-blue"],
.marimo button[class*="bg-primary"],
.marimo button[class*="bg-green"],
.marimo button[data-kind="info"] {
  background: var(--bk-m-accent) !important;
  color: var(--bk-m-accent-fg) !important;
  border-color: var(--bk-m-accent) !important;
}

/* Text, Number, Textarea, Select, Dropdown */
.marimo input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
.marimo textarea,
.marimo select,
.marimo [role="combobox"] {
  background: var(--bk-m-paper) !important;
  color: var(--bk-m-ink) !important;
  border: var(--bk-m-ctrl-border) !important;
  border-radius: var(--bk-m-radius) !important;
  box-shadow: var(--bk-m-ctrl-shadow) !important;
  font-family: var(--bk-m-font-sans) !important;
}

.marimo input:not([type="checkbox"]):not([type="radio"]):focus,
.marimo textarea:focus,
.marimo select:focus,
.marimo [role="combobox"]:focus {
  border-color: var(--bk-m-accent) !important;
  outline: none !important;
}

/* Checkbox, Switch, Radio */
.marimo [role="checkbox"] {
  border: var(--bk-m-ctrl-border) !important;
  border-radius: var(--bk-m-checkbox-radius) !important;
  background: var(--bk-m-paper) !important;
}

.marimo [role="checkbox"][data-state="checked"],
.marimo [role="checkbox"][aria-checked="true"] {
  background: var(--bk-m-accent) !important;
  border-color: var(--bk-m-accent) !important;
  color: var(--bk-m-accent-fg) !important;
}

.marimo [role="switch"] {
  border: var(--bk-m-ctrl-border) !important;
  border-radius: var(--bk-m-pill-radius) !important;
  background: color-mix(in srgb, var(--bk-m-ink) 14%, transparent) !important;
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
  border: var(--bk-m-ctrl-border) !important;
  border-radius: var(--bk-m-pill-radius) !important;
}

.marimo [role="radio"][data-state="checked"],
.marimo [role="radio"][aria-checked="true"] {
  border-color: var(--bk-m-accent) !important;
  color: var(--bk-m-accent) !important;
}

/* Tabs & Cards */
.marimo [role="tablist"] {
  border-bottom: 1px solid var(--bk-m-line) !important;
}

.marimo [role="tab"][aria-selected="true"] {
  color: var(--bk-m-accent) !important;
  border-bottom: 2px solid var(--bk-m-accent) !important;
}

.marimo [data-testid="marimo-stat"],
.marimo .callout {
  border-radius: var(--bk-m-radius) !important;
  border: var(--bk-m-ctrl-border) !important;
  box-shadow: var(--bk-m-ctrl-shadow) !important;
  background: var(--bk-m-paper) !important;
  color: var(--bk-m-ink) !important;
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
