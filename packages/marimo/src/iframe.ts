import { escapeScriptJson } from "mr-md/kit";
import { buildMarimoWorkerPrebootScript } from "./accel.js";
import { MARIMO_BK_UI_CSS, resolveMarimoAssetUrls } from "./theme.js";

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

export function renderMarimoLoadingPlaceholder(
	idx: number,
	label = "Preparing interactive lab",
): string {
	if (idx > 0) {
		return '<span class="bk-marimo-loading bk-marimo-loading--sibling" hidden></span>';
	}
	return `<div class="bk-marimo-loading" role="status" aria-live="polite">
        <div class="bk-marimo-loading-row">
          <span class="bk-marimo-spinner" aria-hidden="true"></span>
          <span class="bk-marimo-loading-label">${escapeHtml(label)}</span>
          <span class="bk-marimo-timer">0 ms</span>
        </div>
        <div class="bk-marimo-skeleton" aria-hidden="true">
          <span class="bk-marimo-skel-line bk-marimo-skel-line--lg"></span>
          <span class="bk-marimo-skel-line bk-marimo-skel-line--md"></span>
        </div>
      </div>`;
}

export function renderMarimoIslandElements(cells: string[]): string {
	return cells
		.map(
			(
				code,
				idx,
			) => `    <marimo-island data-app-id="main" data-reactive="true">
      <marimo-cell-output>${renderMarimoLoadingPlaceholder(idx)}</marimo-cell-output>
      <marimo-cell-code hidden>${escapeHtml(encodeURIComponent(code))}</marimo-cell-code>
    </marimo-island>`,
		)
		.join("\n");
}

export function buildMarimoIframeDoc(
	cells: string[],
	frameId: string,
	assetBase?: string,
): string {
	const islandsHtml = renderMarimoIslandElements(cells);
	const assetUrls = resolveMarimoAssetUrls(assetBase);
	const preconnects = assetUrls.isCustom
		? ""
		: `<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n<link rel="preconnect" href="https://wasm.marimo.app" crossorigin>\n`;
	return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
${preconnects}${buildMarimoWorkerPrebootScript(assetUrls.jsUrl)}
<link rel="modulepreload" href="${escapeHtml(assetUrls.jsUrl)}" crossorigin>
<link rel="preload" as="style" href="${escapeHtml(assetUrls.cssUrl)}" crossorigin="anonymous">
<link rel="stylesheet" href="${escapeHtml(assetUrls.cssUrl)}" crossorigin="anonymous">
<style title="marimo-bk-theme">
${MARIMO_BK_UI_CSS}
</style>
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: transparent;
    overflow-x: hidden;
  }
  html[data-theme="light"] { color-scheme: light; }
  html[data-theme="dark"] { color-scheme: dark; }
  body {
    font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "IBM Plex Sans", "Segoe UI", sans-serif);
    color: var(--ink, #09090b);
  }
  .bk-marimo-iframe-root {
    position: relative;
    padding: 4px 6px;
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
  }
  .bk-marimo-stage-ghost {
    opacity: 0.52;
    pointer-events: none;
    user-select: none;
    transition: opacity 0.14s ease;
  }
  .bk-marimo-stage-buffer.is-buffering {
    position: absolute;
    top: 4px;
    left: 6px;
    right: 6px;
    opacity: 0;
    pointer-events: none;
  }
  marimo-island,
  marimo-island.marimo {
    display: block;
    min-width: 0;
    max-width: 100%;
    background: transparent !important;
    background-color: transparent !important;
    --background: transparent !important;
    --foreground: var(--bk-m-ink) !important;
    --muted: color-mix(in srgb, var(--bk-m-ink) 6%, transparent) !important;
    --muted-foreground: var(--bk-m-muted) !important;
    --card: var(--bk-m-paper) !important;
    --card-foreground: var(--bk-m-ink) !important;
    --popover: var(--bk-m-paper) !important;
    --popover-foreground: var(--bk-m-ink) !important;
    --border: var(--bk-m-line) !important;
    --input: var(--bk-m-line-strong) !important;
    --primary: var(--bk-m-accent) !important;
    --primary-foreground: var(--bk-m-accent-fg) !important;
    --secondary: color-mix(in srgb, var(--bk-m-ink) 6%, transparent) !important;
    --secondary-foreground: var(--bk-m-ink) !important;
    --accent: var(--bk-m-accent-soft) !important;
    --accent-foreground: var(--bk-m-accent) !important;
    --link: var(--bk-m-accent) !important;
    --text-font: var(--bk-m-font-sans) !important;
    --heading-font: var(--bk-m-font-display) !important;
    --monospace-font: var(--bk-m-font-mono) !important;
    color: var(--bk-m-ink);
    font-family: var(--bk-m-font-sans);
  }
  marimo-island + marimo-island {
    margin-top: 12px;
  }
  marimo-island .bg-background {
    background-color: transparent !important;
  }
  marimo-island .output,
  marimo-island .markdown {
    min-width: 0;
    max-width: 100%;
  }
  marimo-stat {
    display: block;
    border-radius: var(--bk-m-radius, 7px);
    border: 1px solid var(--bk-m-line);
    background: color-mix(in srgb, var(--bk-m-ink) 2.5%, var(--bk-m-paper));
  }
  marimo-table {
    display: block;
    max-width: 100%;
  }
  marimo-island img,
  marimo-island svg {
    max-width: 100%;
    height: auto;
  }
  .bk-marimo-loading {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 4px 0;
    font-size: 12.5px;
    color: var(--bk-m-muted);
  }
  .bk-marimo-loading[hidden] {
    display: none;
  }
  .bk-marimo-loading--rerun {
    min-height: 84px;
    justify-content: center;
    align-items: center;
  }
  .bk-marimo-loading--rerun .bk-marimo-loading-row {
    padding: 6px 12px;
    border-radius: 9999px;
    border: 1px solid var(--bk-m-line);
    background: color-mix(in srgb, var(--bk-m-paper) 88%, transparent);
  }
  .bk-marimo-loading-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .bk-marimo-spinner {
    width: 14px;
    height: 14px;
    border-radius: 9999px;
    border: 2px solid color-mix(in srgb, var(--bk-m-ink) 16%, transparent);
    border-top-color: var(--bk-m-accent);
    animation: bk-marimo-spin 0.75s linear infinite;
    flex-shrink: 0;
  }
  @keyframes bk-marimo-spin {
    to { transform: rotate(360deg); }
  }
  .bk-marimo-loading-label {
    font-weight: 500;
    color: var(--bk-m-ink);
  }
  .bk-marimo-timer {
    margin-left: auto;
    font-family: var(--bk-m-font-mono);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    color: var(--bk-m-muted);
  }
  .bk-marimo-skeleton {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .bk-marimo-skel-line {
    display: block;
    height: 10px;
    border-radius: 6px;
    background: linear-gradient(90deg, color-mix(in srgb, var(--bk-m-ink) 7%, transparent) 25%, color-mix(in srgb, var(--bk-m-ink) 14%, transparent) 50%, color-mix(in srgb, var(--bk-m-ink) 7%, transparent) 75%);
    background-size: 200% 100%;
    animation: bk-marimo-shimmer 1.3s ease-in-out infinite;
  }
  .bk-marimo-skel-line--lg { width: 72%; }
  .bk-marimo-skel-line--md { width: 46%; }
  @keyframes bk-marimo-shimmer {
    from { background-position: 180% 0; }
    to { background-position: -20% 0; }
  }
  .bk-marimo-error,
  .bk-marimo-error .bk-marimo-loading-label {
    color: #e11d48;
  }
  .bk-marimo-retry-btn {
    margin-left: 8px;
    height: 24px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--bk-m-line-strong);
    background: var(--bk-m-paper);
    color: var(--bk-m-ink);
    font-family: var(--bk-m-font-sans);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
  }
</style>
<script type="module" data-bk-marimo-entry="true" src="${escapeHtml(assetUrls.jsUrl)}" onerror="window.__bkMarimoFailed && window.__bkMarimoFailed('Failed to load Marimo runtime.')"></script>
</head>
<body>
<div class="bk-marimo-iframe-root" id="bk-marimo-root">
${islandsHtml}
</div>
<script>
(function() {
  var frameId = ${escapeScriptJson(frameId)};
  var rootEl = document.documentElement;
  var container = document.getElementById("bk-marimo-root");
  var currentMode = "light";
  var updateQueue = Promise.resolve();
  var marimoModulePromise = null;
  var isUpdatingCells = false;
  var updateLockSeq = 0;
  function getMarimoModule() {
    if (!marimoModulePromise) {
      var entry = document.querySelector('script[data-bk-marimo-entry="true"]');
      var url = entry ? entry.src : ${escapeScriptJson(assetUrls.jsUrl)};
      marimoModulePromise = import(url);
    }
    return marimoModulePromise;
  }
  function showFailure(msg) {
    document.querySelectorAll(".bk-marimo-loading").forEach(function(el) {
      el.classList.add("bk-marimo-error");
      var spinner = el.querySelector(".bk-marimo-spinner");
      if (spinner) spinner.hidden = true;
      var skeleton = el.querySelector(".bk-marimo-skeleton");
      if (skeleton) skeleton.hidden = true;
      var lbl = el.querySelector(".bk-marimo-loading-label");
      if (lbl) {
        lbl.textContent = msg;
      } else {
        el.textContent = msg;
      }
      var row = el.querySelector(".bk-marimo-loading-row");
      if (row && !row.querySelector(".bk-marimo-retry-btn")) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bk-marimo-retry-btn";
        btn.textContent = "Retry";
        btn.addEventListener("click", function() {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "bk:marimo-retry", frameId: frameId }, "*");
          }
        });
        row.appendChild(btn);
      }
    });
  }
  var loadStartedAt = performance.now();
  setInterval(function() {
    var timers = document.querySelectorAll(".bk-marimo-loading:not(.bk-marimo-error) .bk-marimo-timer");
    if (!timers.length) return;
    var ms = Math.max(0, performance.now() - loadStartedAt);
    var elapsed = ms >= 1000 ? (ms / 1000).toFixed(1) + " s" : Math.round(ms) + " ms";
    timers.forEach(function(el) { if (el.textContent !== elapsed) el.textContent = elapsed; });
  }, 100);
  window.__bkMarimoFailed = showFailure;
  window.addEventListener("error", function(ev) {
    if (ev && ev.message && document.querySelector(".bk-marimo-loading")) {
      showFailure("Marimo runtime error: " + ev.message);
    }
  });
  function applyTheme(state) {
    if (!state) return;
    var mode = state.theme === "dark" ? "dark" : "light";
    currentMode = mode;
    rootEl.setAttribute("data-theme", mode);
    if (state.palette) rootEl.setAttribute("data-palette", state.palette);
    if (state.ui) rootEl.setAttribute("data-ui", state.ui);
    rootEl.classList.toggle("dark", mode === "dark");
    rootEl.classList.toggle("light", mode === "light");
    if (state.colors) {
      if (state.colors.bg) rootEl.style.setProperty("--bg", state.colors.bg);
      if (state.colors.paper) rootEl.style.setProperty("--paper", state.colors.paper);
      if (state.colors.line) rootEl.style.setProperty("--line", state.colors.line);
      if (state.colors["line-strong"]) rootEl.style.setProperty("--line-strong", state.colors["line-strong"]);
      if (state.colors.text) rootEl.style.setProperty("--ink", state.colors.text);
      if (state.colors["text-light"]) rootEl.style.setProperty("--muted", state.colors["text-light"]);
      if (state.colors.accent) rootEl.style.setProperty("--accent", state.colors.accent);
      if (state.colors["accent-soft"]) rootEl.style.setProperty("--accent-soft", state.colors["accent-soft"]);
      if (state.colors["accent-fg"]) rootEl.style.setProperty("--accent-foreground", state.colors["accent-fg"]);
    }
    if (state.fonts) {
      if (state.fonts.sans) rootEl.style.setProperty("--font-sans", state.fonts.sans);
      if (state.fonts.display) rootEl.style.setProperty("--font-display", state.fonts.display);
      if (state.fonts.mono) rootEl.style.setProperty("--font-mono", state.fonts.mono);
    }
    document.querySelectorAll("marimo-island").forEach(function(el) {
      el.classList.toggle("dark", mode === "dark");
      el.classList.toggle("light", mode === "light");
    });
  }
  function createRootSnapshot() {
    if (!container) return null;
    var existing = container.querySelector(":scope > .bk-marimo-stage-ghost");
    if (existing) return existing;
    var islands = container.querySelectorAll("marimo-island");
    if (!islands.length) return null;
    var hasContent = false;
    var ghost = document.createElement("div");
    ghost.className = "bk-marimo-stage-ghost";
    ghost.setAttribute("aria-hidden", "true");
    for (var i = 0; i < islands.length; i++) {
      var isl = islands[i];
      var out = isl.querySelector(".output");
      if (!out || isl.querySelector(".bk-marimo-loading:not([hidden])")) continue;
      hasContent = true;
      var clone = out.cloneNode(true);
      var origAll = Array.prototype.slice.call(out.querySelectorAll("*"));
      var cloneAll = Array.prototype.slice.call(clone.querySelectorAll("*"));
      for (var k = 0; k < origAll.length; k++) {
        var sr = origAll[k].shadowRoot;
        if (!sr) continue;
        var target = cloneAll[k];
        if (!target || target.shadowRoot) continue;
        try {
          var newSr = target.attachShadow({ mode: "open" });
          if ("adoptedStyleSheets" in newSr && sr.adoptedStyleSheets) {
            newSr.adoptedStyleSheets = Array.prototype.slice.call(sr.adoptedStyleSheets);
          }
          var srChildren = Array.prototype.slice.call(sr.childNodes);
          for (var c = 0; c < srChildren.length; c++) {
            newSr.appendChild(srChildren[c].cloneNode(true));
          }
        } catch (err) {}
      }
      ghost.appendChild(clone);
    }
    return hasContent ? ghost : null;
  }
  function revealRootBuffer() {
    if (!container) return;
    var g = container.querySelector(":scope > .bk-marimo-stage-ghost");
    if (g) g.remove();
    var b = container.querySelector(":scope > .bk-marimo-stage-buffer.is-buffering");
    if (b) b.classList.remove("is-buffering");
  }
  function renderIslandsIntoRoot(nextCells, ghost) {
    if (!container) return;
    var tmp = document.createElement("div");
    var html = [];
    var loaderHtml = ghost
      ? '<span class="bk-marimo-loading bk-marimo-loading--sibling" hidden></span>'
      : '<div class="bk-marimo-loading" role="status" aria-live="polite"><div class="bk-marimo-loading-row"><span class="bk-marimo-spinner" aria-hidden="true"></span><span class="bk-marimo-loading-label">Running Python cells</span><span class="bk-marimo-timer">0 ms</span></div><div class="bk-marimo-skeleton" aria-hidden="true"><span class="bk-marimo-skel-line bk-marimo-skel-line--lg"></span><span class="bk-marimo-skel-line bk-marimo-skel-line--md"></span></div></div>';
    for (var i = 0; i < nextCells.length; i++) {
      if (i === 0) {
        html.push('<marimo-island data-app-id="main" data-reactive="true" class="' + currentMode + '"><marimo-cell-output>' + loaderHtml + '</marimo-cell-output><marimo-cell-code hidden></marimo-cell-code></marimo-island>');
      } else {
        html.push('<marimo-island data-app-id="main" data-reactive="true" class="' + currentMode + '"><marimo-cell-output><span class="bk-marimo-loading bk-marimo-loading--sibling" hidden></span></marimo-cell-output><marimo-cell-code hidden></marimo-cell-code></marimo-island>');
      }
    }
    tmp.innerHTML = html.join("");
    var nodes = Array.prototype.slice.call(tmp.children);
    for (var j = 0; j < nodes.length; j++) {
      var codeEl = nodes[j].querySelector("marimo-cell-code");
      if (codeEl) codeEl.textContent = encodeURIComponent(nextCells[j]);
    }
    if (ghost) {
      var buffer = document.createElement("div");
      buffer.className = "bk-marimo-stage-buffer is-buffering";
      buffer.append.apply(buffer, nodes);
      container.replaceChildren(ghost, buffer);
    } else {
      container.replaceChildren.apply(container, nodes);
    }
  }
  function waitUntilIslandsIdle(seq) {
    return new Promise(function(resolve) {
      function isStillRunning() {
        return Boolean(document.querySelector('marimo-island[data-status="running"], marimo-island[data-status="queued"], .bk-marimo-loading:not(.bk-marimo-error):not([hidden])'));
      }
      function finish() {
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(function() { requestAnimationFrame(resolve); });
        } else {
          setTimeout(resolve, 32);
        }
      }
      var deadline = Date.now() + 15000;
      function poll() {
        if (!isStillRunning() || seq !== updateLockSeq || Date.now() >= deadline) {
          finish();
          return;
        }
        setTimeout(poll, 32);
      }
      poll();
    });
  }
  window.addEventListener("message", function(e) {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.type === "bk:theme-sync") {
      applyTheme(e.data.state);
    } else if (e.data.type === "bk:marimo-update-cells" && Array.isArray(e.data.cells)) {
      var nextCells = e.data.cells;
      var forceRerun = Boolean(e.data.forceRerun);
      updateQueue = updateQueue.then(async function() {
        var mySeq = ++updateLockSeq;
        try {
          loadStartedAt = performance.now();
          isUpdatingCells = true;
          var prevH = container ? Math.ceil(container.getBoundingClientRect().height || container.scrollHeight || 0) : 0;
          var ghost = prevH > 0 ? createRootSnapshot() : null;
          if (container && prevH > 0) {
            container.style.minHeight = prevH + "px";
          }
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "bk:marimo-status", frameId: frameId, status: "running" }, "*");
          }
          var mod = await getMarimoModule();
          var canReplace = !forceRerun && typeof mod.canReplaceApp === "function" && mod.canReplaceApp();
          if (!canReplace && typeof mod.stopApp === "function") {
            await mod.stopApp("main").catch(function() {});
          }
          renderIslandsIntoRoot(nextCells, ghost);
          if (typeof mod.initialize === "function") {
            await mod.initialize();
          }
          await waitUntilIslandsIdle(mySeq);
          if (mySeq === updateLockSeq) {
            revealRootBuffer();
            isUpdatingCells = false;
            if (container) container.style.minHeight = "";
            if (window.parent && window.parent !== window) {
              window.parent.postMessage({ type: "bk:marimo-status", frameId: frameId, status: "idle" }, "*");
            }
            schedulePostHeight();
          }
        } catch (err) {
          if (mySeq === updateLockSeq) {
            revealRootBuffer();
            isUpdatingCells = false;
            if (container) container.style.minHeight = "";
          }
          showFailure("Marimo update error: " + (err && err.message ? err.message : String(err)));
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "bk:marimo-status", frameId: frameId, status: "error" }, "*");
          }
          schedulePostHeight();
        }
      });
    }
  });
  (function wireIframeCoalescer() {
    var dragging = false;
    var dragOid = null;
    var timers = {};
    var targets = {};
    var lastSent = {};
    var bypass = null;
    function isBusy() {
      return Boolean(document.querySelector('marimo-island[data-status="running"], marimo-island[data-status="queued"]'));
    }
    function isSlider(path) {
      for (var i = 0; i < path.length; i++) {
        var n = path[i];
        if (!n || !n.tagName) continue;
        if (n.getAttribute && (n.getAttribute("role") === "slider" || n.getAttribute("data-testid") === "track" || n.getAttribute("data-testid") === "thumb")) return true;
        if (n.tagName === "INPUT" && n.type === "range") return true;
        if (n.tagName === "MARIMO-SLIDER" || n.tagName === "MARIMO-RANGE-SLIDER") return true;
      }
      return false;
    }
    function findOid(path) {
      for (var i = 0; i < path.length; i++) {
        var n = path[i];
        if (n && n.getAttribute) {
          var oid = n.getAttribute("object-id") || n.getAttribute("data-object-id");
          if (oid) return oid;
        }
      }
      return null;
    }
    function flush(oid, force) {
      if (timers[oid]) { clearTimeout(timers[oid]); delete timers[oid]; }
      var t = targets[oid];
      if (!t) return;
      if (!force && dragging && isBusy()) {
        timers[oid] = setTimeout(function() { flush(oid, false); }, 50);
        return;
      }
      delete targets[oid];
      lastSent[oid] = Date.now();
      var evt = new CustomEvent("marimo-value-ready", { bubbles: true, composed: true, detail: { objectId: oid } });
      bypass = evt;
      t.dispatchEvent(evt);
      bypass = null;
    }
    document.addEventListener("pointerdown", function(ev) {
      var p = ev.composedPath ? ev.composedPath() : [];
      if (!isSlider(p)) return;
      dragging = true;
      dragOid = findOid(p);
    }, { capture: true, passive: true });
    function endDrag() {
      if (!dragging) return;
      dragging = false;
      var oid = dragOid;
      dragOid = null;
      if (oid && targets[oid]) { flush(oid, true); return; }
      Object.keys(targets).forEach(function(k) { flush(k, true); });
    }
    window.addEventListener("pointerup", endDrag, { capture: true, passive: true });
    window.addEventListener("pointercancel", endDrag, { capture: true, passive: true });
    window.addEventListener("blur", endDrag, { passive: true });
    document.addEventListener("marimo-value-ready", function(ev) {
      if (ev === bypass) return;
      var oid = ev.detail && ev.detail.objectId;
      if (!oid) return;
      var p = ev.composedPath ? ev.composedPath() : [];
      var isDrag = dragging && (dragOid === null || dragOid === oid) && isSlider(p);
      if (!isDrag) return;
      ev.stopImmediatePropagation();
      targets[oid] = ev.target || document;
      if (!timers[oid]) {
        var elapsed = Date.now() - (lastSent[oid] || 0);
        var delay = elapsed >= 24 ? 0 : 24 - elapsed;
        timers[oid] = setTimeout(function() { flush(oid, false); }, delay);
      }
    }, { capture: true });
  })();
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: "bk:request-theme" }, "*");
  }
  var lastHeight = 0;
  var resizeRaf = 0;
  function postHeight() {
    resizeRaf = 0;
    if (!container || !window.parent || window.parent === window) return;
    var h = Math.ceil(container.scrollHeight || container.getBoundingClientRect().height);
    var busy = isUpdatingCells || Boolean(document.querySelector('marimo-island[data-status="running"], marimo-island[data-status="queued"], .bk-marimo-loading:not(.bk-marimo-error)'));
    if (busy && lastHeight > 0 && h < lastHeight) return;
    if (h > 0 && h !== lastHeight) {
      lastHeight = h;
      window.parent.postMessage({ type: "bk:marimo-resize", frameId: frameId, height: h }, "*");
    }
  }
  function schedulePostHeight() {
    if (resizeRaf) return;
    if (typeof requestAnimationFrame === "function") {
      resizeRaf = requestAnimationFrame(postHeight);
    } else {
      resizeRaf = setTimeout(postHeight, 16);
    }
  }
  if (typeof ResizeObserver !== "undefined" && container) {
    window.__bkMarimoRO = new ResizeObserver(schedulePostHeight);
    window.__bkMarimoRO.observe(container);
  }
  document.addEventListener("load", schedulePostHeight, true);
  window.addEventListener("resize", schedulePostHeight);
  schedulePostHeight();
})();
</script>
</body>
</html>`;
}
