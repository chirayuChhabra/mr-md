import {
	buildMarimoIframeDoc,
	renderMarimoIslandElements,
} from "./iframe.js";
import {
	analyzePythonCell,
	extractMarimoCellInfos,
	hashMarimoCells,
	hasMarimoAppCells,
	type MarimoCellInfo,
	stripDuplicateImportsFromCell,
	validatePythonSyntax,
} from "./python-analyzer.js";

function escHtml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function escAttr(s: string): string {
	return escHtml(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

export type { MarimoCellInfo };
export { extractMarimoCellInfos, hashMarimoCells, validatePythonSyntax };

export interface MarimoRenderOptions {
	title?: string;
	sourceName?: string;
	isolated?: boolean;
	unified?: boolean;
	lazy?: boolean;
	height?: number;
	frameId?: string;
	showCode?: boolean;
	openCode?: boolean;
	editable?: boolean;
	sourceCodeForDisplay?: string;
	assetBase?: string;
}

interface MarimoLessonContext {
	importsSeen: Set<string>;
	definedNames: Set<string>;
	isolatedCount: number;
	inlineCount: number;
}

const lessonMarimoContexts = new WeakMap<object, MarimoLessonContext>();

function getMarimoLessonContext(options: object): MarimoLessonContext {
	let ctx = lessonMarimoContexts.get(options);
	if (!ctx) {
		ctx = {
			importsSeen: new Set<string>(),
			definedNames: new Set<string>(),
			isolatedCount: 0,
			inlineCount: 0,
		};
		lessonMarimoContexts.set(options, ctx);
	}
	return ctx;
}

export interface CoordinatedMarimoCells {
	isolated: boolean;
	lazy: boolean;
	cells: string[];
	inlineIndex: number;
}

function coordinateMarimoCells(
	cells: string[],
	options?: object,
	forceIsolated?: boolean,
	trackInlineIndex = false,
): CoordinatedMarimoCells {
	if (!options) {
		return {
			isolated: Boolean(forceIsolated),
			lazy: false,
			cells,
			inlineIndex: 0,
		};
	}
	const ctx = getMarimoLessonContext(options);
	const inlineIndex = trackInlineIndex ? ctx.inlineCount++ : 0;
	if (forceIsolated === true) {
		const lazy = ctx.isolatedCount > 0;
		ctx.isolatedCount++;
		return { isolated: true, lazy, cells, inlineIndex };
	}

	const analyses = cells.map((c) => analyzePythonCell(c));
	let hasCollision = false;
	for (const analysis of analyses) {
		for (const name of analysis.nonImportNames) {
			if (ctx.definedNames.has(name)) {
				hasCollision = true;
				break;
			}
		}
		if (hasCollision) break;
		for (const imp of analysis.imports) {
			if (ctx.importsSeen.has(imp.normalizedKey)) continue;
			if (imp.boundNames.some((n) => ctx.definedNames.has(n))) {
				hasCollision = true;
				break;
			}
		}
		if (hasCollision) break;
	}

	if (hasCollision) {
		const lazy = ctx.isolatedCount > 0;
		ctx.isolatedCount++;
		return { isolated: true, lazy, cells, inlineIndex };
	}

	const deduped: string[] = [];
	for (let i = 0; i < cells.length; i++) {
		const stripped = stripDuplicateImportsFromCell(
			cells[i],
			analyses[i],
			ctx.importsSeen,
		);
		for (const imp of analyses[i].imports) {
			for (const name of imp.boundNames) ctx.definedNames.add(name);
		}
		for (const name of analyses[i].nonImportNames) ctx.definedNames.add(name);
		if (stripped) deduped.push(stripped);
	}

	return {
		isolated: false,
		lazy: false,
		cells: deduped.length > 0 ? deduped : cells,
		inlineIndex,
	};
}

export function coordinateInlineMarimoCells(
	cells: string[],
	options?: object,
	forceIsolated?: boolean,
): CoordinatedMarimoCells {
	return coordinateMarimoCells(cells, options, forceIsolated, true);
}

export function registerInlineMarimoCells(
	cells: string[],
	options?: object,
): string[] {
	return coordinateMarimoCells(cells, options, false, false).cells;
}

export function coordinateMarimoFileCells(
	cells: string[],
	options?: object,
	forceIsolated?: boolean,
): { isolated: boolean; lazy: boolean; cells: string[] } {
	const result = coordinateMarimoCells(cells, options, forceIsolated, false);
	return {
		isolated: result.isolated,
		lazy: result.lazy,
		cells: result.cells,
	};
}

function trimTrailingNewlines(text: string): string {
	let end = text.length;
	while (
		end > 0 &&
		(text.charCodeAt(end - 1) === 10 || text.charCodeAt(end - 1) === 13)
	) {
		end--;
	}
	return text.slice(0, end);
}

export function renderMarimoSourceCode(rawSource: string): string {
	const normalized = trimTrailingNewlines(rawSource);
	return `<pre><code>${escHtml(normalized)}</code></pre>`;
}

export interface RenderedMarimoSource {
	bodyHtml: string;
	hasCellSplit: boolean;
	cellCount: number;
	lineCount: number;
	hasLongCells: boolean;
	statsText: string;
}

const CELL_PREVIEW_THRESHOLD = 18;

function countLines(text: string): number {
	const trimmed = trimTrailingNewlines(text);
	return trimmed ? trimmed.split(/\r?\n/).length : 0;
}

function formatIoList(items: string[], prefix: string): string {
	const visible = items.slice(0, 3);
	const suffix = items.length > 3 ? ` +${items.length - 3}` : "";
	return `${prefix} ${visible.join(", ")}${suffix}`;
}

export function renderMarimoSourceBody(
	rawSource: string,
	editable = false,
): RenderedMarimoSource {
	const normalizedFull = trimTrailingNewlines(rawSource);
	const lineCount = countLines(normalizedFull);
	const isNotebook = hasMarimoAppCells(normalizedFull);
	const cellInfos = isNotebook ? extractMarimoCellInfos(normalizedFull) : [];
	const hasCellSplit = isNotebook && cellInfos.length > 0;
	const cellCount = hasCellSplit ? cellInfos.length : 1;
	const fullErrorHtml = editable
		? '<div class="bk-marimo-cell-error" role="alert" hidden></div>'
		: "";
	const fullPanelHtml = `<div class="bk-marimo-code-panel bk-marimo-code-panel--full" data-marimo-panel="full"${hasCellSplit ? " hidden" : ""}>
      <div class="bk-code-scroll">${renderMarimoSourceCode(normalizedFull)}</div>
      ${fullErrorHtml}
    </div>`;

	if (!hasCellSplit) {
		const statsText = `${lineCount} ${lineCount === 1 ? "line" : "lines"}`;
		return {
			bodyHtml: fullPanelHtml,
			hasCellSplit: false,
			cellCount: 1,
			lineCount,
			hasLongCells: lineCount > 24,
			statsText,
		};
	}

	let hasLongCells = false;
	const cellsHtml = cellInfos
		.map((cell, idx) => {
			const isLong = cell.lineCount > CELL_PREVIEW_THRESHOLD;
			if (isLong) hasLongCells = true;
			const titleText = cell.name
				? `Cell ${idx + 1} · ${cell.name}`
				: `Cell ${idx + 1}`;
			const badges: string[] = [];
			if (cell.isAsync) {
				badges.push('<span class="bk-marimo-cell-tag">async</span>');
			}
			if (cell.hideCode) {
				badges.push('<span class="bk-marimo-cell-tag">hidden</span>');
			}
			if (cell.inputs.length > 0) {
				badges.push(
					`<span class="bk-marimo-io bk-marimo-io--in" title="${escAttr(`Reads: ${cell.inputs.join(", ")}`)}">${escHtml(formatIoList(cell.inputs, "←"))}</span>`,
				);
			}
			if (cell.outputs.length > 0) {
				badges.push(
					`<span class="bk-marimo-io bk-marimo-io--out" title="${escAttr(`Exports: ${cell.outputs.join(", ")}`)}">${escHtml(formatIoList(cell.outputs, "→"))}</span>`,
				);
			}
			const hiddenLines = cell.lineCount - 14;
			const moreBtnHtml = isLong
				? `<button type="button" class="bk-marimo-cell-more" aria-expanded="false">Show all ${cell.lineCount} lines (${hiddenLines} more)</button>`
				: "";
			const cellRunHtml = editable
				? `<button type="button" class="bk-marimo-cell-run" aria-label="${escAttr(`Run Cell ${idx + 1}`)}" title="Run notebook (Cmd/Ctrl+Enter)">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
              <span>Run</span>
            </button>`
				: "";
			const cellDeleteHtml = editable
				? `<button type="button" class="bk-marimo-cell-delete" aria-label="${escAttr(`Delete Cell ${idx + 1}`)}" title="Delete cell"${cellCount <= 1 ? " hidden" : ""}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>`
				: "";
			const cellErrorHtml = editable
				? '<div class="bk-marimo-cell-error" role="alert" hidden></div>'
				: "";

			return `<div class="bk-marimo-cell-card${isLong ? " is-folded" : ""}" data-marimo-cell-index="${idx}" data-marimo-cell-lines="${cell.lineCount}">
        <div class="bk-marimo-cell-header">
          <div class="bk-marimo-cell-header-left">
            <button type="button" class="bk-marimo-cell-toggle" aria-expanded="true" title="Collapse cell">
              <svg class="bk-marimo-cell-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
              <span class="bk-marimo-cell-index">${escHtml(titleText)}</span>
            </button>
            ${badges.join("\n            ")}
          </div>
          <div class="bk-marimo-cell-header-right">
            <span class="bk-marimo-cell-lines">${cell.lineCount} ${cell.lineCount === 1 ? "line" : "lines"}</span>
            ${cellRunHtml}
            <button type="button" class="bk-marimo-cell-copy" aria-label="${escAttr(`Copy Cell ${idx + 1}`)}" title="Copy cell">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              <span>Copy</span>
            </button>
            ${cellDeleteHtml}
          </div>
        </div>
        <div class="bk-marimo-cell-body">
          <div class="bk-code-scroll">${renderMarimoSourceCode(cell.code)}</div>
          ${cellErrorHtml}
          ${moreBtnHtml}
        </div>
      </div>`;
		})
		.join("\n");

	const addCellFooterHtml = editable
		? `\n      <div class="bk-marimo-cells-footer">
        <button type="button" class="bk-marimo-add-cell-btn" title="Add Python cell">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>Add cell</span>
        </button>
      </div>`
		: "";
	const cellsPanelHtml = `<div class="bk-marimo-code-panel bk-marimo-code-panel--cells" data-marimo-panel="cells">
      ${cellsHtml}${addCellFooterHtml}
    </div>`;
	const statsText = `${cellCount} ${cellCount === 1 ? "cell" : "cells"} · ${lineCount} ${lineCount === 1 ? "line" : "lines"}`;

	return {
		bodyHtml: `${cellsPanelHtml}\n    ${fullPanelHtml}`,
		hasCellSplit: true,
		cellCount,
		lineCount,
		hasLongCells: hasLongCells || lineCount > 24,
		statsText,
	};
}

/**
 * Extracts individual cell bodies from a Marimo `@app.cell` notebook file,
 * or returns plain Python scripts as a single cell.
 */
export function extractMarimoCells(source: string): string[] {
	return extractMarimoCellInfos(source).map((c) => c.code);
}

export function renderMarimoCellsHtml(
	cells: string[],
	options: MarimoRenderOptions = {},
): string {
	const title = options.title ?? "";
	const sourceName = options.sourceName ?? "";
	const showCode = Boolean(options.showCode);
	const openCode = Boolean(options.openCode);
	const editable = showCode && options.editable !== false;
	const isIsolated = Boolean(options.isolated);
	const isUnified = !isIsolated && Boolean(options.unified);
	const isLazy = Boolean(options.lazy);
	const framed = isIsolated || isUnified || Boolean(title) || showCode;
	const trackUpdates = isIsolated || isUnified;
	const cellsHash = trackUpdates ? hashMarimoCells(cells) : "";

	let stageContent: string;
	if (isIsolated) {
		const frameId = options.frameId || "marimo-embed";
		const initialHeight =
			options.height && Number.isFinite(options.height) && options.height > 0
				? Math.round(options.height)
				: 120;
		const srcdoc = buildMarimoIframeDoc(cells, frameId, options.assetBase);
		const docAttr = isLazy ? "data-bk-marimo-srcdoc" : "srcdoc";
		stageContent = `    <iframe class="bk-marimo-frame" data-bk-theme-frame="true" data-bk-marimo-frame="${escAttr(frameId)}" title="${escAttr(title || "Marimo Python embed")}" sandbox="allow-scripts allow-same-origin" ${docAttr}="${escAttr(srcdoc)}" style="width:100%;height:${initialHeight}px;border:none;display:block;"></iframe>`;
	} else {
		stageContent = renderMarimoIslandElements(cells);
	}

	const sourceId = showCode
		? `${options.frameId || `marimo-${cellsHash || hashMarimoCells(cells)}`}-source`
		: "";
	let sourceHtml = "";
	if (showCode) {
		const rawSource = options.sourceCodeForDisplay ?? cells.join("\n\n");
		const rendered = renderMarimoSourceBody(rawSource, editable);
		const showExpandBtn = rendered.hasLongCells;
		const expandLabel = rendered.hasCellSplit ? "Expand all" : "Expand";
		const runLabel = rendered.hasCellSplit ? "Run all" : "Run";
		const editActionsHtml = editable
			? `<button type="button" class="bk-marimo-reset-btn" title="Reset to original code" hidden>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
          <span>Reset</span>
        </button>
        <button type="button" class="bk-marimo-run-btn" title="Run notebook (Cmd/Ctrl+Enter or Shift+Enter)">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
          <span>${runLabel}</span>
        </button>`
			: "";
		sourceHtml = `<div id="${escAttr(sourceId)}" class="bk-marimo-source" data-marimo-view="${rendered.hasCellSplit ? "cells" : "full"}"${editable ? ' data-marimo-editable="true"' : ""}${openCode ? "" : " hidden"}>
    <div class="bk-marimo-source-toolbar">
      <div class="bk-marimo-source-meta">
        <span class="bk-marimo-source-badge">Python</span>
        ${sourceName ? `<span class="bk-marimo-source-file">${escHtml(sourceName)}</span>` : ""}
        <span class="bk-marimo-source-stats">${escHtml(rendered.statsText)}</span>
      </div>
      <div class="bk-marimo-source-actions">
        ${
					rendered.hasCellSplit
						? `<div class="bk-marimo-view-switch" role="group" aria-label="Source view">
          <button type="button" class="bk-marimo-view-btn is-active" data-marimo-view-target="cells" aria-pressed="true">Cells</button>
          <button type="button" class="bk-marimo-view-btn" data-marimo-view-target="full" aria-pressed="false">Full file</button>
        </div>`
						: ""
				}
        ${editActionsHtml}
        ${
					showExpandBtn
						? `<button type="button" class="bk-marimo-expand-btn" aria-pressed="false" title="Expand all code">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
          <span>${expandLabel}</span>
        </button>`
						: ""
				}
        <button type="button" class="bk-marimo-copy-btn" aria-label="Copy Python code" title="Copy code">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
          <span>Copy</span>
        </button>
      </div>
    </div>
    <div class="bk-marimo-source-body">
      ${rendered.bodyHtml}
    </div>
  </div>`;
	}

	const codeToggleHtml = showCode
		? `<button type="button" class="bk-marimo-code-toggle" aria-expanded="${openCode ? "true" : "false"}" aria-controls="${escAttr(sourceId)}">
        <svg class="bk-marimo-code-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>
        <span>Code</span>
        <svg class="bk-marimo-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
      </button>`
		: "";

	const headerTitle = title || (showCode ? sourceName || "Python" : "");
	const headerTitleClass = title
		? "bk-marimo-title"
		: "bk-marimo-title bk-marimo-title--muted";
	const headerHtml =
		title || showCode
			? `<div class="bk-marimo-header">
    <span class="${headerTitleClass}">${escHtml(headerTitle)}</span>
    <div class="bk-marimo-header-actions">
      <span class="bk-marimo-status" aria-live="polite" hidden></span>
      ${codeToggleHtml}
    </div>
  </div>`
			: framed
				? `<span class="bk-marimo-status bk-marimo-status--floating" aria-live="polite" hidden></span>`
				: "";

	const classes = framed
		? "bk-marimo-island bk-marimo-island--framed"
		: "bk-marimo-island";
	const cellsScript = trackUpdates
		? `\n  <script type="application/json" class="bk-marimo-cells-data">${escapeScriptJson(cells)}</script>`
		: "";
	const modeAttr = isIsolated
		? ` data-marimo-mode="isolated" data-marimo-hash="${escAttr(cellsHash)}"`
		: isUnified
			? ` data-marimo-mode="unified" data-marimo-hash="${escAttr(cellsHash)}"`
			: "";

	return `<div class="${classes}"${modeAttr}>
  ${headerHtml}
  <div class="bk-marimo-stage">
${stageContent}
  </div>
  ${sourceHtml}${cellsScript}
</div>`;
}
