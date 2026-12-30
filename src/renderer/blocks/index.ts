import { logger } from "../../cli/logger.js";
import { ExtensionRegistry } from "../../extensions/registry.js";
import type { ExtensionBlockRenderResult } from "../../extensions/types.js";
import { defaultExtensions } from "../../stdlib/index.js";
import type { Block, BuildOptions, Lesson } from "../../types.js";
import { escAttr, escHtml } from "./utils.js";

export { blockChrome } from "../markdown/index.js";
export { escAttr, escHtml } from "./utils.js";

let fallbackRegistry: ExtensionRegistry | undefined;

function getFallbackRegistry(): ExtensionRegistry {
	if (!fallbackRegistry) {
		fallbackRegistry = new ExtensionRegistry();
		for (const ext of defaultExtensions) {
			fallbackRegistry.register(ext, undefined, { builtin: true });
		}
	}
	return fallbackRegistry;
}

function blockDisplayName(block: Block): string {
	if (block.type === "extension") return block.name;
	return "type" in block ? (block as { type: string }).type : "unknown";
}

function warnUnknownBlock(
	block: Block,
	options: BuildOptions,
): ExtensionBlockRenderResult {
	const name = blockDisplayName(block);
	const blockLabel =
		block.type === "extension" ? `extension:${block.name}` : name;
	const location = block.type === "extension" ? block.location : undefined;
	const msg = `Unknown block type encountered: ${blockLabel}`;
	options.extensionRegistry?.recordDiagnostic(
		{
			severity: "warning",
			code: "UNKNOWN_BLOCK",
			message: msg,
			...location,
		},
		options,
	);
	logger.warn(msg);
	return { html: "" };
}

export function renderBlockInner(
	block: Block,
	idx: number,
	options: BuildOptions,
	lesson?: Lesson,
): ExtensionBlockRenderResult {
	const registry = options.extensionRegistry ?? getFallbackRegistry();
	const result = registry.renderBlock(block, idx, options, lesson);
	if (result) return result;
	return warnUnknownBlock(block, options);
}

export async function renderBlockInnerAsync(
	block: Block,
	idx: number,
	options: BuildOptions,
	lesson?: Lesson,
): Promise<ExtensionBlockRenderResult> {
	const registry = options.extensionRegistry ?? getFallbackRegistry();
	const result = await registry.renderBlockAsync(block, idx, options, lesson);
	if (result) return result;
	return warnUnknownBlock(block, options);
}

function findOpeningTagEnd(html: string, startIndex: number): number {
	let quote: '"' | "'" | null = null;
	for (let i = startIndex; i < html.length; i++) {
		const ch = html[i];
		if (quote) {
			if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}
		if (ch === ">") return i;
	}
	return -1;
}

function attachSourceAttr(
	block: Block,
	result: ExtensionBlockRenderResult,
): ExtensionBlockRenderResult {
	if (
		result.html &&
		"src" in block &&
		typeof block.src === "string" &&
		!block.src.includes("\n") &&
		!/\s/.test(block.src.trim()) &&
		block.src.includes(".") &&
		!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(block.src.trim())
	) {
		const trimmed = result.html.trimStart();
		const tag = trimmed.match(/^<[a-z0-9-]+/i)?.[0];
		const tagEnd = tag ? findOpeningTagEnd(trimmed, tag.length) : -1;
		if (
			tag &&
			tagEnd !== -1 &&
			!/\bdata-bk-src\s*=/.test(trimmed.slice(tag.length, tagEnd))
		) {
			result.html = `${tag} data-bk-src="${escAttr(block.src)}"${trimmed.slice(tag.length)}`;
		}
	}
	return result;
}

function handleBlockError(
	block: Block,
	idx: number,
	options: BuildOptions,
	e: unknown,
): ExtensionBlockRenderResult {
	const msg = e instanceof Error ? e.message : String(e);
	const name = blockDisplayName(block);
	const location = block.type === "extension" ? block.location : undefined;
	const locStr = location?.file
		? `${location.file}${location.line ? `:${location.line}` : ""}`
		: "";
	if (options.strict !== false && options.isDev !== true) {
		throw e;
	}
	options.extensionRegistry?.recordDiagnostic(
		{
			severity: "warning",
			code: "BLOCK_RENDER_ERROR",
			message: locStr ? `${locStr}: ${msg}` : msg,
			...location,
		},
		options,
	);
	logger.warn(
		`  ⚠ Error rendering block ${idx + 1} (${name}${locStr ? ` at ${locStr}` : ""}): ${msg}`,
	);
	const errorHtml = `<div class="bk-callout bk-callout--warning" data-mrmd-diagnostic="BLOCK_RENDER_ERROR"><div class="bk-callout-icon"></div><div class="bk-callout-content"><div class="bk-callout-label">Block Error (${escHtml(name)}${locStr ? ` · ${escHtml(locStr)}` : ""})</div><div class="bk-callout-body"><p>${escHtml(msg)}</p></div></div></div>`;
	return { html: errorHtml };
}

export function renderBlock(
	block: Block,
	idx: number,
	options: BuildOptions,
	renderer: typeof renderBlockInner = renderBlockInner,
	lesson?: Lesson,
): ExtensionBlockRenderResult {
	try {
		return attachSourceAttr(block, renderer(block, idx, options, lesson));
	} catch (e) {
		return handleBlockError(block, idx, options, e);
	}
}

export async function renderBlockAsync(
	block: Block,
	idx: number,
	options: BuildOptions,
	lesson?: Lesson,
): Promise<ExtensionBlockRenderResult> {
	try {
		return attachSourceAttr(
			block,
			await renderBlockInnerAsync(block, idx, options, lesson),
		);
	} catch (e) {
		return handleBlockError(block, idx, options, e);
	}
}
