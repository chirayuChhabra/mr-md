import * as path from "node:path";
import { logger } from "../../cli/logger.js";
import type { BuildOptions, ImageBlock } from "../../types.js";
import { blockChrome } from "../markdown/index.js";
import { resolveAssetSrc } from "../utils.js";
import { escAttr, escHtml } from "./utils.js";

function isScriptEmbedPath(src: string): boolean {
	if (/^(https?:|data:|\/\/)/i.test(src.trim())) return false;
	const clean = src.split(/[?#]/, 1)[0];
	const ext = path.extname(clean).toLowerCase();
	return ext === ".ts" || ext === ".js" || ext === ".tsx" || ext === ".jsx";
}

function isQuizEmbedPath(src: string): boolean {
	if (/^(https?:|data:|\/\/)/i.test(src.trim())) return false;
	const clean = src.split(/[?#]/, 1)[0].toLowerCase();
	return clean.endsWith(".quiz.md") || path.extname(clean) === ".json";
}

export function renderImage(
	block: ImageBlock,
	_idx: number,
	options: BuildOptions,
): { html: string } {
	if (isScriptEmbedPath(block.src)) {
		const message = `Simulation script "${block.src}" requires the "@mr-md/simulations" extension in mrmd.config.json.`;
		if (options.strict !== false) {
			throw new Error(message);
		}
		logger.warn(message);
		return {
			html: `<div class="bk-callout bk-callout--warning"><div class="bk-callout-content"><div class="bk-callout-label">Missing Extension</div><div class="bk-callout-body"><p>${escHtml(message)}</p></div></div></div>`,
		};
	}
	if (isQuizEmbedPath(block.src)) {
		const message = options.extensionRegistry?.hasBlock("quiz")
			? `Quiz file "${block.src}" was not transformed by the loaded quiz extension (handle .quiz.md embeds via transformLesson, or use a <quiz src="..." /> block).`
			: `Quiz file "${block.src}" requires a quiz extension (such as "@mr-md/quiz") in mrmd.config.json.`;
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
