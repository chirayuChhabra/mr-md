import DOMPurify from "isomorphic-dompurify";
import { logger } from "../../cli/logger.js";
import { escHtml } from "../blocks.js";
import { resolveAssetSrc } from "../utils.js";
import { normalizeLanguage, shiki } from "./highlighter.js";
import { marked } from "./math.js";
import { getLanguageDisplay } from "./syntax-theme.js";

const domPurifyConfig = {
	USE_PROFILES: { html: true, mathMl: true, svg: true },
	ADD_TAGS: [
		"semantics",
		"annotation",
		"path",
		"svg",
		"polyline",
		"polygon",
		"rect",
		"line",
		"circle",
		"textarea",
	],
	ADD_ATTR: [
		"encoding",
		"d",
		"viewBox",
		"preserveAspectRatio",
		"data-lang",
		"data-initial-code",
		"data-editable",
		"data-autorun",
		"data-timeout",
		"data-title",
		"data-stdin",
		"data-challenge",
		"data-expected",
		"data-match",
		"data-hint",
		"data-mode",
		"points",
		"stroke",
		"stroke-width",
		"stroke-linecap",
		"stroke-linejoin",
		"fill",
		"spellcheck",
		"autocomplete",
		"autocapitalize",
		"readonly",
		"aria-hidden",
	],
};

export function sanitizeHtml(htmlRaw: string): string {
	return DOMPurify.sanitize(htmlRaw, domPurifyConfig);
}

import type { BuildOptions } from "../../types.js";

export function renderCodeBlock(text: string, lang?: string): string {
	const raw = (lang || "").trim();
	const rawLang = raw.split(/\s+/)[0] || "";
	const safeLang = rawLang || "text";
	const normalizedLang = normalizeLanguage(rawLang);

	let highlightedHtml = `<pre><code>${escHtml(text)}</code></pre>`;

	if (shiki && normalizedLang !== "text") {
		try {
			highlightedHtml = shiki.codeToHtml(text, {
				lang: normalizedLang,
				theme: "mr-md",
			});
		} catch (_e) {
			highlightedHtml = `<pre><code>${escHtml(text)}</code></pre>`;
		}
	}

	const langLabel = getLanguageDisplay(safeLang, normalizedLang);

	return `<div class="bk-code-block">
  <div class="bk-code-header">
    <div class="bk-code-header-left">
      <span class="bk-code-badge bk-code-lang">${escHtml(langLabel)}</span>
    </div>
    <div class="bk-code-header-actions">
      <button type="button" class="bk-copy-btn" title="Copy code" aria-label="Copy code">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
        </svg>
      </button>
    </div>
  </div>
  <div class="bk-code-scroll">
    ${highlightedHtml}
  </div>
</div>`;
}

export function mdToHtml(
	md: string,
	options?: BuildOptions,
	_callerDir?: string,
): {
	html: string;
	title: string;
	headings: { id: string; text: string; level: number }[];
} {
	let title = "";

	const headings: { id: string; text: string; level: number }[] = [];
	let headingIdCounter = 0;

	const renderer = new marked.Renderer();
	renderer.heading = function (token) {
		const depth = token.depth;
		const rawText = token.text;
		if (!title && (depth === 1 || depth === 2)) title = rawText.trim();
		const plainText = DOMPurify.sanitize(rawText.replace(/`/g, ""), {
			ALLOWED_TAGS: [],
		});
		const slug = plainText
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/(^-|-$)/g, "");
		const id = `bk-${slug}-${headingIdCounter++}`;
		if (depth === 2 || depth === 3) {
			headings.push({ id, text: plainText, level: depth });
		}
		const parsedText = sanitizeHtml(this.parser.parseInline(token.tokens));
		return `<h${depth} id="${id}" class="bk-heading-${depth}">${parsedText}</h${depth}>`;
	};

	renderer.hr = () => {
		return '<hr class="bk-divider">';
	};

	renderer.code = ({ text, lang }) =>
		options?.codeRenderer
			? options.codeRenderer({ code: text, language: lang ?? "", options })
			: renderCodeBlock(text, lang);

	renderer.image = ({ href, title, text }) => {
		let resolvedHref = href;
		if (options) {
			try {
				resolvedHref = resolveAssetSrc(href, options);
			} catch (e) {
				logger.error(
					`resolveAssetSrc failed: ${e instanceof Error ? e.message : e}`,
				);
			}
		}
		return `<img src="${resolvedHref}" alt="${text || ""}" title="${title || ""}" loading="lazy" decoding="async">`;
	};

	const processedMd = md.replace(
		/\|(\s*):(center|left|right):(\s*)(?=\|)/gi,
		(match, p1, p2, p3) => {
			const lower = p2.toLowerCase();
			if (lower === "center") return `|${p1}:-:${p3}`;
			if (lower === "left") return `|${p1}:---${p3}`;
			if (lower === "right") return `|${p1}---:${p3}`;
			return match;
		},
	);

	const htmlRaw = marked.parse(processedMd, { renderer }) as string;
	const html = sanitizeHtml(htmlRaw);

	return { html, title, headings };
}

export function mdInline(text: string): string {
	const htmlRaw = marked.parseInline(text) as string;
	return sanitizeHtml(htmlRaw);
}
