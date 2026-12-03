import type { BuildOptions } from "../../types.js";
import { escAttr, escHtml } from "../blocks/utils.js";
import { escapeScriptJson } from "./chrome.js";
import { shiki } from "./highlighter.js";
import {
	MARIMO_BK_UI_CSS,
	MARIMO_ISLANDS_CSS_URL,
	MARIMO_ISLANDS_JS_URL,
} from "./marimo-theme.js";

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
	sourceCodeForDisplay?: string;
}

interface MarimoImportStmt {
	startLine: number;
	endLine: number;
	normalizedKey: string;
	boundNames: string[];
}

interface AnalyzedPythonCell {
	imports: MarimoImportStmt[];
	nonImportNames: string[];
}

interface MarimoLessonContext {
	importsSeen: Set<string>;
	definedNames: Set<string>;
	isolatedCount: number;
	inlineCount: number;
}

const lessonMarimoContexts = new WeakMap<BuildOptions, MarimoLessonContext>();

function getMarimoLessonContext(options: BuildOptions): MarimoLessonContext {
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

const PYTHON_KEYWORDS = new Set([
	"False",
	"None",
	"True",
	"and",
	"as",
	"assert",
	"async",
	"await",
	"break",
	"class",
	"continue",
	"def",
	"del",
	"elif",
	"else",
	"except",
	"finally",
	"for",
	"from",
	"global",
	"if",
	"import",
	"in",
	"is",
	"lambda",
	"nonlocal",
	"not",
	"or",
	"pass",
	"raise",
	"return",
	"try",
	"while",
	"with",
	"yield",
]);

function countLineBracketsAndUpdateQuotes(
	line: string,
	tripleQuote: string | null,
): { delta: number; tripleQuote: string | null } {
	let delta = 0;
	let quote = tripleQuote;
	let inSingle: string | null = null;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		const three = line.slice(i, i + 3);
		if (quote) {
			if (three === quote) {
				quote = null;
				i += 2;
			} else if (ch === "\\") {
				i++;
			}
			continue;
		}
		if (inSingle) {
			if (ch === "\\") {
				i++;
			} else if (ch === inSingle) {
				inSingle = null;
			}
			continue;
		}
		if (ch === "#") break;
		if (three === '"""' || three === "'''") {
			quote = three;
			i += 2;
			continue;
		}
		if (ch === '"' || ch === "'") {
			inSingle = ch;
			continue;
		}
		if (ch === "(" || ch === "[" || ch === "{") delta++;
		else if (ch === ")" || ch === "]" || ch === "}") delta--;
	}
	return { delta, tripleQuote: quote };
}

function parseImportBoundNames(stmt: string): string[] {
	const clean = stmt
		.replace(/#[^\n]*$/gm, "")
		.replace(/\s+/g, " ")
		.trim();
	const names: string[] = [];
	if (clean.startsWith("import ")) {
		const rest = clean.slice(7);
		for (const part of rest.split(",")) {
			const trimmed = part.trim();
			if (!trimmed) continue;
			const asMatch = trimmed.match(
				/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+as\s+([A-Za-z_]\w*)$/,
			);
			if (asMatch) {
				names.push(asMatch[2]);
			} else {
				const top = trimmed.split(".")[0]?.trim();
				if (top && /^[A-Za-z_]\w*$/.test(top)) names.push(top);
			}
		}
		return names;
	}
	const fromMatch = clean.match(/^from\s+\S+\s+import\s+(.+)$/);
	if (fromMatch) {
		const inner = fromMatch[1].replace(/^\((.*)\)$/, "$1");
		for (const part of inner.split(",")) {
			const trimmed = part.trim();
			if (!trimmed || trimmed === "*") continue;
			const asMatch = trimmed.match(/^([A-Za-z_]\w*)\s+as\s+([A-Za-z_]\w*)$/);
			if (asMatch) {
				names.push(asMatch[2]);
			} else if (/^[A-Za-z_]\w*$/.test(trimmed)) {
				names.push(trimmed);
			}
		}
	}
	return names;
}

function extractTargetIdentifiers(lhs: string): string[] {
	const names: string[] = [];
	for (const part of lhs.split(",")) {
		const clean = part
			.trim()
			.replace(/^[(*\s]+|[)\s]+$/g, "")
			.replace(/:.+$/, "")
			.trim();
		if (clean && /^[A-Za-z_]\w*$/.test(clean) && !PYTHON_KEYWORDS.has(clean)) {
			names.push(clean);
		}
	}
	return names;
}

function analyzePythonCell(code: string): AnalyzedPythonCell {
	const lines = code.split(/\r?\n/);
	const imports: MarimoImportStmt[] = [];
	const nonImportSet = new Set<string>();
	let tripleQuote: string | null = null;
	let depth = 0;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const trimmed = line.trim();
		const atTopLevel =
			tripleQuote === null &&
			depth === 0 &&
			trimmed !== "" &&
			!trimmed.startsWith("#") &&
			!/^[ \t]/.test(line);

		if (atTopLevel) {
			if (/^(?:import|from)\s+/.test(trimmed)) {
				const startLine = i;
				let stmt = trimmed;
				let step = countLineBracketsAndUpdateQuotes(line, tripleQuote);
				tripleQuote = step.tripleQuote;
				depth += step.delta;
				while (i + 1 < lines.length && (depth > 0 || stmt.endsWith("\\"))) {
					i++;
					stmt += ` ${lines[i].trim()}`;
					step = countLineBracketsAndUpdateQuotes(lines[i], tripleQuote);
					tripleQuote = step.tripleQuote;
					depth += step.delta;
				}
				const normalizedKey = stmt
					.replace(/\\\s*/g, " ")
					.replace(/\s+/g, " ")
					.trim();
				imports.push({
					startLine,
					endLine: i,
					normalizedKey,
					boundNames: parseImportBoundNames(normalizedKey).filter(
						(n) => !n.startsWith("_"),
					),
				});
				continue;
			}

			const defMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
			if (defMatch && !defMatch[1].startsWith("_")) {
				nonImportSet.add(defMatch[1]);
			} else {
				const classMatch = trimmed.match(/^class\s+([A-Za-z_]\w*)\b/);
				if (classMatch && !classMatch[1].startsWith("_")) {
					nonImportSet.add(classMatch[1]);
				} else {
					const forMatch = trimmed.match(/^(?:async\s+)?for\s+(.+?)\s+in\s+/);
					if (forMatch) {
						for (const n of extractTargetIdentifiers(forMatch[1])) {
							if (!n.startsWith("_")) nonImportSet.add(n);
						}
					} else if (
						!/^(?:if|elif|else|while|with|try|except|finally|return|raise|assert|del|pass|break|continue|yield|@)\b/.test(
							trimmed,
						)
					) {
						const eqMatch = trimmed.match(/^([^=<>!+\-*/%&|^~@]+?)\s*=(?!=)/);
						if (eqMatch && !eqMatch[1].includes("(")) {
							for (const n of extractTargetIdentifiers(eqMatch[1])) {
								if (!n.startsWith("_")) nonImportSet.add(n);
							}
						}
					}
				}
			}
		}

		const step = countLineBracketsAndUpdateQuotes(line, tripleQuote);
		tripleQuote = step.tripleQuote;
		depth += step.delta;
	}

	return { imports, nonImportNames: Array.from(nonImportSet) };
}

function stripDuplicateImportsFromCell(
	code: string,
	analysis: AnalyzedPythonCell,
	seenImports: Set<string>,
): string {
	if (analysis.imports.length === 0) return code;
	const lines = code.split(/\r?\n/);
	const skipLine = new Set<number>();
	for (const imp of analysis.imports) {
		if (seenImports.has(imp.normalizedKey)) {
			for (let idx = imp.startLine; idx <= imp.endLine; idx++) {
				skipLine.add(idx);
			}
		} else {
			seenImports.add(imp.normalizedKey);
		}
	}
	if (skipLine.size === 0) return code;
	return lines
		.filter((_, idx) => !skipLine.has(idx))
		.join("\n")
		.trim();
}

export interface CoordinatedMarimoCells {
	isolated: boolean;
	lazy: boolean;
	cells: string[];
	inlineIndex: number;
}

function coordinateMarimoCells(
	cells: string[],
	options?: BuildOptions,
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
	options?: BuildOptions,
	forceIsolated?: boolean,
): CoordinatedMarimoCells {
	return coordinateMarimoCells(cells, options, forceIsolated, true);
}

export function registerInlineMarimoCells(
	cells: string[],
	options?: BuildOptions,
): string[] {
	return coordinateMarimoCells(cells, options, false, false).cells;
}

export function coordinateMarimoFileCells(
	cells: string[],
	options?: BuildOptions,
	forceIsolated?: boolean,
): { isolated: boolean; lazy: boolean; cells: string[] } {
	const result = coordinateMarimoCells(cells, options, forceIsolated, false);
	return {
		isolated: result.isolated,
		lazy: result.lazy,
		cells: result.cells,
	};
}

export function hashMarimoCells(cells: string[]): string {
	let hash = 0x811c9dc5;
	for (let c = 0; c < cells.length; c++) {
		const cell = cells[c];
		for (let i = 0; i < cell.length; i++) {
			hash ^= cell.charCodeAt(i);
			hash = Math.imul(hash, 0x01000193);
		}
		hash ^= 0xff;
		hash = Math.imul(hash, 0x01000193);
	}
	return `m${(hash >>> 0).toString(16)}`;
}

export function renderMarimoSourceCode(rawSource: string): string {
	const normalized = rawSource.replace(/\r?\n+$/, "");
	if (shiki) {
		try {
			return shiki.codeToHtml(normalized, {
				lang: "python",
				theme: "mr-md",
			});
		} catch (_e) {
			// Fall back to plain pre/code when Python grammar is unavailable.
		}
	}
	return `<pre><code>${escHtml(normalized)}</code></pre>`;
}

export interface MarimoCellInfo {
	code: string;
	name: string | null;
	inputs: string[];
	outputs: string[];
	isAsync: boolean;
	hideCode: boolean;
	lineCount: number;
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
	const trimmed = text.replace(/\r?\n+$/, "");
	return trimmed ? trimmed.split(/\r?\n/).length : 0;
}

function formatIoList(items: string[], prefix: string): string {
	const visible = items.slice(0, 3);
	const suffix = items.length > 3 ? ` +${items.length - 3}` : "";
	return `${prefix} ${visible.join(", ")}${suffix}`;
}

export function renderMarimoSourceBody(
	rawSource: string,
): RenderedMarimoSource {
	const normalizedFull = rawSource.replace(/\r?\n+$/, "");
	const lineCount = countLines(normalizedFull);
	const isNotebook = /^@app\.cell\b/m.test(normalizedFull);
	const cellInfos = isNotebook ? extractMarimoCellInfos(normalizedFull) : [];
	const hasCellSplit = isNotebook && cellInfos.length > 0;
	const cellCount = hasCellSplit ? cellInfos.length : 1;
	const fullPanelHtml = `<div class="bk-marimo-code-panel bk-marimo-code-panel--full" data-marimo-panel="full"${hasCellSplit ? " hidden" : ""}>
      <div class="bk-code-scroll">${renderMarimoSourceCode(normalizedFull)}</div>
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
            <button type="button" class="bk-marimo-cell-copy" aria-label="${escAttr(`Copy Cell ${idx + 1}`)}" title="Copy cell">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              <span>Copy</span>
            </button>
          </div>
        </div>
        <div class="bk-marimo-cell-body">
          <div class="bk-code-scroll">${renderMarimoSourceCode(cell.code)}</div>
          ${moreBtnHtml}
        </div>
      </div>`;
		})
		.join("\n");

	const cellsPanelHtml = `<div class="bk-marimo-code-panel bk-marimo-code-panel--cells" data-marimo-panel="cells">
      ${cellsHtml}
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

function parseReturnOutputs(returnText: string): string[] {
	const cleaned = returnText
		.replace(/^return\b/, "")
		.replace(/#[^\n]*$/gm, "")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^\((.*)\)$/, "$1");
	if (!cleaned || cleaned === "None") return [];
	return cleaned
		.split(",")
		.map((part) => part.trim())
		.filter(
			(name) => /^[A-Za-z_]\w*$/.test(name) && !PYTHON_KEYWORDS.has(name),
		);
}

function stripTrailingReturn(lines: string[]): {
	bodyLines: string[];
	outputs: string[];
} {
	const trimmed = [...lines];
	while (trimmed.length > 0 && trimmed[trimmed.length - 1].trim() === "") {
		trimmed.pop();
	}
	if (trimmed.length === 0) return { bodyLines: trimmed, outputs: [] };

	const last = trimmed[trimmed.length - 1];
	if (/^return\b/.test(last)) {
		const retLine = trimmed.pop() ?? "";
		return { bodyLines: trimmed, outputs: parseReturnOutputs(retLine) };
	}

	if (last.trim() === ")") {
		for (let i = trimmed.length - 2; i >= 0; i--) {
			if (/^return\s*\(/.test(trimmed[i])) {
				const retSlice = trimmed.slice(i).join(" ");
				return {
					bodyLines: trimmed.slice(0, i),
					outputs: parseReturnOutputs(retSlice),
				};
			}
			if (trimmed[i].length > 0 && !/^\s/.test(trimmed[i])) {
				break;
			}
		}
	}

	return { bodyLines: trimmed, outputs: [] };
}

function parseCellSignature(sigText: string): {
	isAsync: boolean;
	name: string | null;
	inputs: string[];
} {
	const clean = sigText
		.replace(/#[^\n]*$/gm, "")
		.replace(/\s+/g, " ")
		.trim();
	const match = clean.match(
		/^(async\s+)?def\s+([A-Za-z_]\w*)\s*\(([\s\S]*?)\)\s*(?:->[\s\S]*?)?:/,
	);
	if (!match) {
		return { isAsync: false, name: null, inputs: [] };
	}
	const isAsync = Boolean(match[1]);
	const fnName = match[2] === "_" ? null : match[2];
	const rawParams = match[3] || "";
	const inputs = rawParams
		.split(",")
		.map((p) => p.trim().replace(/^\*+/, "").split(/[:=]/)[0]?.trim())
		.filter(
			(name): name is string =>
				Boolean(name) &&
				/^[A-Za-z_]\w*$/.test(name) &&
				!PYTHON_KEYWORDS.has(name),
		);
	return { isAsync, name: fnName, inputs };
}

export function extractMarimoCellInfos(source: string): MarimoCellInfo[] {
	if (!/^@app\.cell\b/m.test(source)) {
		const normalized = source.replace(/\r?\n+$/, "");
		return [
			{
				code: normalized,
				name: null,
				inputs: [],
				outputs: [],
				isAsync: false,
				hideCode: false,
				lineCount: countLines(normalized),
			},
		];
	}

	const lines = source.split(/\r?\n/);
	const cells: MarimoCellInfo[] = [];
	let i = 0;

	while (i < lines.length) {
		if (!/^@app\.cell\b/.test(lines[i])) {
			i++;
			continue;
		}
		let decoratorText = lines[i];
		let decDepth =
			(decoratorText.match(/\(/g)?.length ?? 0) -
			(decoratorText.match(/\)/g)?.length ?? 0);
		i++;
		while (i < lines.length && decDepth > 0) {
			decoratorText += ` ${lines[i]}`;
			decDepth +=
				(lines[i].match(/\(/g)?.length ?? 0) -
				(lines[i].match(/\)/g)?.length ?? 0);
			i++;
		}
		const hideCode = /\bhide_code\s*=\s*True\b/.test(decoratorText);

		while (i < lines.length && lines[i].trim() === "") i++;
		if (i >= lines.length || !/^(?:async\s+)?def\s+/.test(lines[i])) {
			continue;
		}

		let sigText = lines[i];
		while (i + 1 < lines.length && !/:\s*(?:#.*)?$/.test(lines[i])) {
			i++;
			sigText += ` ${lines[i]}`;
		}
		i++;
		const sig = parseCellSignature(sigText);

		const rawBodyLines: string[] = [];
		while (i < lines.length) {
			const line = lines[i];
			if (line.trim() !== "" && !/^[ \t]/.test(line)) {
				break;
			}
			rawBodyLines.push(line);
			i++;
		}

		const firstIndented = rawBodyLines.find((l) => l.trim() !== "");
		if (!firstIndented) continue;
		const indentLen = firstIndented.match(/^[ \t]*/)?.[0].length ?? 0;
		const dedented = rawBodyLines.map((l) =>
			l.length >= indentLen ? l.slice(indentLen) : l,
		);
		const { bodyLines, outputs } = stripTrailingReturn(dedented);
		const code = bodyLines.join("\n").trim();
		if (code && code !== "pass") {
			cells.push({
				code,
				name: sig.name,
				inputs: sig.inputs,
				outputs,
				isAsync: sig.isAsync,
				hideCode,
				lineCount: countLines(code),
			});
		}
	}

	if (cells.length === 0) {
		const normalized = source.replace(/\r?\n+$/, "");
		return [
			{
				code: normalized,
				name: null,
				inputs: [],
				outputs: [],
				isAsync: false,
				hideCode: false,
				lineCount: countLines(normalized),
			},
		];
	}
	return cells;
}

/**
 * Extracts individual cell bodies from a Marimo `@app.cell` notebook file,
 * or returns plain Python scripts as a single cell.
 */
export function extractMarimoCells(source: string): string[] {
	return extractMarimoCellInfos(source).map((c) => c.code);
}

function renderLoadingPlaceholder(
	idx: number,
	label = "Preparing interactive lab",
): string {
	if (idx > 0) {
		return '<span class="bk-marimo-loading bk-marimo-loading--sibling" hidden></span>';
	}
	return `<div class="bk-marimo-loading" role="status" aria-live="polite">
        <div class="bk-marimo-loading-row">
          <span class="bk-marimo-spinner" aria-hidden="true"></span>
          <span class="bk-marimo-loading-label">${escHtml(label)}</span>
          <span class="bk-marimo-timer">0 ms</span>
        </div>
        <div class="bk-marimo-skeleton" aria-hidden="true">
          <span class="bk-marimo-skel-line bk-marimo-skel-line--lg"></span>
          <span class="bk-marimo-skel-line bk-marimo-skel-line--md"></span>
        </div>
      </div>`;
}

function renderIslandElements(cells: string[]): string {
	return cells
		.map(
			(
				code,
				idx,
			) => `    <marimo-island data-app-id="main" data-reactive="true">
      <marimo-cell-output>${renderLoadingPlaceholder(idx)}</marimo-cell-output>
      <marimo-cell-code hidden>${escHtml(encodeURIComponent(code))}</marimo-cell-code>
    </marimo-island>`,
		)
		.join("\n");
}

function buildMarimoIframeDoc(cells: string[], frameId: string): string {
	const islandsHtml = renderIslandElements(cells);
	return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="preconnect" href="https://wasm.marimo.app" crossorigin>
<link rel="modulepreload" href="${escAttr(MARIMO_ISLANDS_JS_URL)}" crossorigin>
<link rel="preload" as="style" href="${escAttr(MARIMO_ISLANDS_CSS_URL)}" crossorigin="anonymous">
<link rel="stylesheet" href="${escAttr(MARIMO_ISLANDS_CSS_URL)}" crossorigin="anonymous">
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
    padding: 2px 0;
  }
  marimo-island,
  marimo-island.marimo {
    display: block;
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
  .bk-marimo-error {
    color: #e11d48;
  }
</style>
<script type="module" data-bk-marimo-entry="true" src="${escAttr(MARIMO_ISLANDS_JS_URL)}" onerror="window.__bkMarimoFailed && window.__bkMarimoFailed('Failed to load Marimo runtime from CDN.')"></script>
</head>
<body>
<div class="bk-marimo-iframe-root" id="bk-marimo-root">
${islandsHtml}
</div>
<script>
(function() {
  var frameId = ${JSON.stringify(frameId)};
  var rootEl = document.documentElement;
  var container = document.getElementById("bk-marimo-root");
  var currentMode = "light";
  var updateQueue = Promise.resolve();
  var marimoModulePromise = null;
  function getMarimoModule() {
    if (!marimoModulePromise) {
      var entry = document.querySelector('script[data-bk-marimo-entry="true"]');
      var url = entry ? entry.src : ${JSON.stringify(MARIMO_ISLANDS_JS_URL)};
      marimoModulePromise = import(url);
    }
    return marimoModulePromise;
  }
  function showFailure(msg) {
    document.querySelectorAll(".bk-marimo-loading").forEach(function(el) {
      var lbl = el.querySelector(".bk-marimo-loading-label");
      if (lbl) {
        lbl.textContent = msg;
      } else {
        el.textContent = msg;
      }
      el.classList.add("bk-marimo-error");
    });
  }
  var loadStartedAt = performance.now();
  setInterval(function() {
    var timers = document.querySelectorAll(".bk-marimo-loading .bk-marimo-timer");
    if (!timers.length) return;
    var elapsed = Math.max(0, Math.round(performance.now() - loadStartedAt)) + " ms";
    timers.forEach(function(el) { el.textContent = elapsed; });
  }, 50);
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
  function renderIslandsIntoRoot(nextCells) {
    if (!container) return;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < nextCells.length; i++) {
      var island = document.createElement("marimo-island");
      island.setAttribute("data-app-id", "main");
      island.setAttribute("data-reactive", "true");
      island.classList.add(currentMode);
      var out = document.createElement("marimo-cell-output");
      var loading = document.createElement("span");
      loading.className = "bk-marimo-loading";
      if (i === 0) {
        loading.textContent = "Updating interactive cells…";
      } else {
        loading.hidden = true;
      }
      out.appendChild(loading);
      var codeEl = document.createElement("marimo-cell-code");
      codeEl.setAttribute("hidden", "");
      codeEl.textContent = encodeURIComponent(nextCells[i]);
      island.appendChild(out);
      island.appendChild(codeEl);
      frag.appendChild(island);
    }
    container.replaceChildren(frag);
  }
  window.addEventListener("message", function(e) {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.type === "bk:theme-sync") {
      applyTheme(e.data.state);
    } else if (e.data.type === "bk:marimo-update-cells" && Array.isArray(e.data.cells)) {
      var nextCells = e.data.cells;
      updateQueue = updateQueue.then(async function() {
        try {
          var mod = await getMarimoModule();
          var canReplace = typeof mod.canReplaceApp === "function" && mod.canReplaceApp();
          if (!canReplace && typeof mod.stopApp === "function") {
            await mod.stopApp("main").catch(function() {});
          }
          renderIslandsIntoRoot(nextCells);
          if (typeof mod.initialize === "function") {
            await mod.initialize();
          }
          schedulePostHeight();
        } catch (err) {
          showFailure("Marimo update error: " + (err && err.message ? err.message : String(err)));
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

export function renderMarimoCellsHtml(
	cells: string[],
	options: MarimoRenderOptions = {},
): string {
	const title = options.title ?? "";
	const sourceName = options.sourceName ?? "";
	const showCode = Boolean(options.showCode);
	const openCode = Boolean(options.openCode);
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
		const srcdoc = buildMarimoIframeDoc(cells, frameId);
		const docAttr = isLazy ? "data-bk-marimo-srcdoc" : "srcdoc";
		stageContent = `    <iframe class="bk-marimo-frame" data-bk-marimo-frame="${escAttr(frameId)}" title="${escAttr(title || "Marimo Python embed")}" sandbox="allow-scripts" ${docAttr}="${escAttr(srcdoc)}" style="width:100%;height:${initialHeight}px;border:none;display:block;"></iframe>`;
	} else {
		stageContent = renderIslandElements(cells);
	}

	const sourceId = showCode
		? `${options.frameId || `marimo-${cellsHash || hashMarimoCells(cells)}`}-source`
		: "";
	let sourceHtml = "";
	if (showCode) {
		const rawSource = options.sourceCodeForDisplay ?? cells.join("\n\n");
		const rendered = renderMarimoSourceBody(rawSource);
		const showExpandBtn = rendered.hasLongCells;
		const expandLabel = rendered.hasCellSplit ? "Expand all" : "Expand";
		sourceHtml = `<div id="${escAttr(sourceId)}" class="bk-marimo-source" data-marimo-view="${rendered.hasCellSplit ? "cells" : "full"}"${openCode ? "" : " hidden"}>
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
