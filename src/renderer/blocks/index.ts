import { logger } from "../../cli/logger.js";
import { ExtensionRegistry } from "../../extensions/registry.js";
import { defaultExtensions } from "../../stdlib/index.js";
import type { Block, BuildOptions, Lesson } from "../../types.js";
import type { NavItem } from "../utils.js";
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

export function renderBlockInner(
	block: Block,
	idx: number,
	options: BuildOptions,
	lesson?: Lesson,
): { html: string; navItems?: NavItem[]; head?: string } {
	const registry = options.extensionRegistry ?? getFallbackRegistry();
	const result = registry.renderBlock(block, idx, options, lesson);
	if (result) return result;

	const blockLabel =
		block.type === "extension"
			? `extension:${block.name}`
			: "type" in block
				? (block as { type: string }).type
				: "unknown";
	logger.warn(`Unknown block type encountered: ${blockLabel}`);
	return { html: "" };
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

export function renderBlock(
	block: Block,
	idx: number,
	options: BuildOptions,
	renderer: typeof renderBlockInner = renderBlockInner,
	lesson?: Lesson,
): { html: string; navItems?: NavItem[]; head?: string } {
	try {
		const result = renderer(block, idx, options, lesson);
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
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		if (options.strict !== false) {
			throw e;
		}
		logger.warn(`  ⚠ Error rendering block ${idx + 1} (${block.type}): ${msg}`);
		const errorHtml = `<div class="bk-callout bk-callout--warning"><div class="bk-callout-icon"></div><div class="bk-callout-content"><div class="bk-callout-label">Block Error (${escHtml(block.type)})</div><div class="bk-callout-body"><p>${escHtml(msg)}</p></div></div></div>`;
		return { html: errorHtml };
	}
}
