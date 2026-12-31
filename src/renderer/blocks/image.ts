import * as path from "node:path";
import { logger } from "../../cli/logger.js";
import type { BuildOptions, ImageBlock } from "../../types.js";
import { blockChrome } from "../markdown/index.js";
import { resolveAssetSrc } from "../utils.js";
import { escAttr, escHtml } from "./utils.js";

const NON_IMAGE_EMBED_EXTS = new Set([
	".ts",
	".js",
	".tsx",
	".jsx",
	".json",
	".quiz.md",
]);

function getNonImageEmbedExt(src: string): string | null {
	const trimmed = src.trim();
	if (/^(?:https?:|data:|\/\/)/i.test(trimmed)) return null;
	const clean = trimmed.split(/[?#]/, 1)[0].toLowerCase();
	if (clean.endsWith(".quiz.md")) return ".quiz.md";
	const ext = path.extname(clean);
	if (ext && NON_IMAGE_EMBED_EXTS.has(ext)) return ext;
	return null;
}

export function renderImage(
	block: ImageBlock,
	_idx: number,
	options: BuildOptions,
): { html: string } {
	const nonImageExt = getNonImageEmbedExt(block.src);
	if (nonImageExt) {
		const hasHandler = options.extensionRegistry?.hasEmbedHandler(block.src);
		const message = hasHandler
			? `File embed "${block.src}" was not resolved by an extension handling "${nonImageExt}" embeds.`
			: `File embed "${block.src}" requires an extension handling "${nonImageExt}" embeds in mrmd.config.json.`;
		if (options.strict !== false) {
			throw new Error(message);
		}
		logger.warn(message);
		return {
			html: `<div class="bk-callout bk-callout--warning"><div class="bk-callout-content"><div class="bk-callout-label">Missing Extension</div><div class="bk-callout-body"><p>${escHtml(message)}</p></div></div></div>`,
		};
	}
	const src = resolveAssetSrc(block.src, options);
	return {
		html: blockChrome(
			"image",
			block.label,
			block.caption,
			`<div class="bk-media bk-media--image"><img src="${escAttr(src)}" alt="${escAttr(block.caption ?? "")}" loading="lazy" decoding="async"></div>`,
			"neutral",
			true,
			undefined,
			undefined,
			options,
		),
	};
}
