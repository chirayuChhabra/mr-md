import { blockChrome, escAttr } from "../shared/html.js";
import type { AnimationBlock, BuildOptions } from "../types.js";
import { iframeDoc } from "./iframe.js";
import { resolveContent } from "./utils.js";

export function renderAnimation(
	block: AnimationBlock,
	_idx: number,
	options: BuildOptions,
	renderMarkdown?: (markdown: string) => string,
): { html: string } {
	const animSrc = resolveContent(block.src, options, "js");
	const heightStyle =
		typeof block.height === "number" &&
		Number.isFinite(block.height) &&
		block.height > 0
			? ` style="height:${Math.round(block.height)}px"`
			: "";
	return {
		html: blockChrome(
			"Animation",
			block.label,
			block.caption,
			`<div class="bk-embed-frame bk-embed-interactive" data-is-animation="true"${heightStyle}>
            <div class="bk-embed-overlay" tabindex="0" role="button" aria-label="Activate interactive animation">
              <span class="bk-embed-overlay-text">Click to interact</span>
            </div>
            <iframe title="${escAttr(block.label || "Animation")}" data-mrmd-theme-frame="true" srcdoc="${iframeDoc(animSrc, "{}", block.loop)}"
              sandbox="allow-scripts"
              style="width:100%;height:100%;border:none;display:block;">
            </iframe>
          </div>`,
			block.accent ?? "neutral",
			true,
			undefined,
			undefined,
			renderMarkdown,
		),
	};
}
