import DOMPurify from "isomorphic-dompurify";
import { Marked } from "marked";
import { logger } from "../../cli/logger.js";
import { FORBIDDEN_MRMD_RUNTIME_ATTRS } from "../../extensions/security.js";
import { escAttr, escHtml } from "../blocks.js";
import { resolveAssetSrc } from "../utils.js";
import { normalizeLanguage, shiki } from "./highlighter.js";
import { marked, mathMarkedExtension } from "./math.js";
import { getLanguageDisplay, LANG_DISPLAY } from "./syntax-theme.js";

const domPurifyConfig = {
	USE_PROFILES: { html: true, mathMl: true, svg: true },
	FORBID_TAGS: ["template"],
	FORBID_ATTR: [...FORBIDDEN_MRMD_RUNTIME_ATTRS],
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
		"data-variant-count",
		"data-variant-sync",
		"data-variant-index",
		"data-variant-label",
		"data-variant-lang",
		"data-variant-lang-display",
		"data-mrmd-trusted",
		"hidden",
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

const COPY_BTN_HTML = `<button type="button" class="bk-copy-btn" title="Copy code" aria-label="Copy code">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
        </svg>
      </button>`;

export interface CodeBlockVariantInput {
	text: string;
	lang?: string;
	label: string;
	isDefault?: boolean;
}

interface ParsedCodeBlockMeta {
	raw: string;
	rawLang: string;
	safeLang: string;
	normalizedLang: string;
	langLabel: string;
	flags: string[];
	isRunnable: boolean;
	group?: string;
	title?: string;
	noSync: boolean;
}

function parseCodeInfoAttr(raw: string, keys: string[]): string | undefined {
	const pattern = new RegExp(
		`(?:^|\\s)(?:${keys.join("|")})=(?:"([^"]*)"|'([^']*)'|([^\\s"']+))`,
	);
	const match = raw.match(pattern);
	if (!match) return undefined;
	return match[1] ?? match[2] ?? match[3];
}

function parseCodeBlockMeta(_text: string, lang?: string): ParsedCodeBlockMeta {
	const raw = (lang || "").trim();
	const tokens = raw.split(/\s+/);
	const rawLang = tokens[0] || "";
	const flags = tokens.slice(1);
	const isRunnable =
		raw.includes("expected=") ||
		flags.some(
			(f) =>
				f === "run" ||
				f === "runnable" ||
				f.startsWith("run=") ||
				f === "challenge" ||
				f === "test",
		);
	const safeLang = rawLang || "text";
	const normalizedLang = normalizeLanguage(rawLang);
	const langLabel = getLanguageDisplay(safeLang, normalizedLang);

	const title = parseCodeInfoAttr(raw, ["title", "label"]);
	const group = parseCodeInfoAttr(raw, ["group", "sync"]);
	const noSync =
		parseCodeInfoAttr(raw, ["sync"]) === "false" || flags.includes("nosync");

	return {
		raw,
		rawLang,
		safeLang,
		normalizedLang,
		langLabel,
		flags,
		isRunnable,
		group,
		title,
		noSync,
	};
}

const NON_AUTO_VARIANT_LANGS = new Set([
	"markdown",
	"mdx",
	"diff",
	"patch",
	"yaml",
]);

function stripQuotes(s: string): string {
	if (
		s.length >= 2 &&
		((s[0] === '"' && s[s.length - 1] === '"') ||
			(s[0] === "'" && s[s.length - 1] === "'"))
	) {
		return s.slice(1, -1);
	}
	return s;
}

function isVariantSectionHeader(line: string): string | undefined {
	if (!line.startsWith("---")) return undefined;
	const after = line.slice(3);
	if (after.length === 0 || (after[0] !== " " && after[0] !== "\t")) {
		return undefined;
	}
	const header = after.trim();
	if (!header || header.startsWith("-") || header.endsWith("--")) {
		return undefined;
	}
	return header;
}

function parseVariantSectionHeader(
	header: string,
	fallbackLang: string,
): { lang: string; label: string; isDefault: boolean } {
	let headerText = header.trim();
	let isDefault = false;
	const lower = headerText.toLowerCase();
	for (const keyword of ["(default)", "default"]) {
		if (lower.endsWith(keyword)) {
			const prefix = headerText.slice(0, -keyword.length);
			if (
				prefix.length > 0 &&
				(prefix.endsWith(" ") || prefix.endsWith("\t"))
			) {
				const candidate = prefix.trim();
				if (candidate) {
					isDefault = true;
					headerText = candidate;
				}
			}
			break;
		}
	}

	const firstWord = headerText.split(/\s+/, 1)[0] ?? "";
	const firstLower = firstWord.toLowerCase();

	if (
		firstWord &&
		(firstLower in LANG_DISPLAY || firstLower === "jsx" || firstLower === "tsx")
	) {
		const restLabel = stripQuotes(headerText.slice(firstWord.length).trim());
		const normalized = normalizeLanguage(firstWord);
		return {
			lang: firstWord,
			label: restLabel || getLanguageDisplay(firstWord, normalized),
			isDefault,
		};
	}

	return {
		lang: fallbackLang || "text",
		label: stripQuotes(headerText),
		isDefault,
	};
}

function extractSingleBlockVariants(
	text: string,
	meta: ParsedCodeBlockMeta,
): CodeBlockVariantInput[] | null {
	if (meta.isRunnable) return null;

	const explicitVariantsFlag = meta.flags.some((f) =>
		["variants", "switch", "tabs", "options"].includes(f),
	);
	if (
		!explicitVariantsFlag &&
		NON_AUTO_VARIANT_LANGS.has(meta.normalizedLang)
	) {
		return null;
	}

	const lines = text.split(/\r?\n/);
	const firstNonEmpty = lines.find((line) => line.trim().length > 0);
	if (!firstNonEmpty || !isVariantSectionHeader(firstNonEmpty)) {
		return null;
	}

	const sections: { header: string; lines: string[] }[] = [];
	for (const line of lines) {
		const header = isVariantSectionHeader(line);
		if (header) {
			sections.push({ header, lines: [] });
		} else if (sections.length > 0) {
			sections[sections.length - 1].lines.push(line);
		}
	}

	if (sections.length < 2) return null;

	return sections.map((section) => {
		const bodyLines = [...section.lines];
		while (bodyLines.length > 0 && bodyLines[0].trim() === "")
			bodyLines.shift();
		while (
			bodyLines.length > 0 &&
			bodyLines[bodyLines.length - 1].trim() === ""
		) {
			bodyLines.pop();
		}
		const parsed = parseVariantSectionHeader(section.header, meta.rawLang);
		return {
			text: bodyLines.join("\n"),
			lang: parsed.lang,
			label: parsed.label,
			isDefault: parsed.isDefault,
		};
	});
}

function highlightDisplayCode(text: string, normalizedLang: string): string {
	if (shiki && normalizedLang !== "text") {
		try {
			return shiki.codeToHtml(text, {
				lang: normalizedLang,
				theme: "mr-md",
			});
		} catch (_e) {
			// Fall back to plain escaped block if Shiki does not recognize the language
		}
	}
	return `<pre><code>${escHtml(text)}</code></pre>`;
}

function renderCodeBlockVariants(
	variants: CodeBlockVariantInput[],
	meta: ParsedCodeBlockMeta,
): string {
	const resolved = variants.map((variant) => {
		const rawLang = variant.lang || "text";
		const normalizedLang = normalizeLanguage(rawLang);
		return {
			text: variant.text,
			normalizedLang,
			langLabel: getLanguageDisplay(rawLang, normalizedLang),
			label: variant.label,
			isDefault: Boolean(variant.isDefault),
		};
	});

	let defaultIdx = resolved.findIndex((item) => item.isDefault);
	if (defaultIdx < 0) defaultIdx = 0;

	const active = resolved[defaultIdx];
	const syncAttr = meta.noSync
		? "false"
		: meta.group && meta.group !== "false"
			? `group:${meta.group}`
			: "auto";

	const optionsHtml = resolved
		.map(
			(item, idx) =>
				`<option value="${idx}" data-variant-label="${escAttr(item.label)}"${idx === defaultIdx ? " selected" : ""}>${escHtml(item.label)}</option>`,
		)
		.join("\n        ");

	const panelsHtml = resolved
		.map((item, idx) => {
			const highlighted = highlightDisplayCode(item.text, item.normalizedLang);
			return `<div class="bk-code-panel" data-variant-index="${idx}" data-variant-label="${escAttr(item.label)}" data-variant-lang="${escAttr(item.normalizedLang)}" data-variant-lang-display="${escAttr(item.langLabel)}"${idx !== defaultIdx ? " hidden" : ""}>${highlighted}</div>`;
		})
		.join("\n    ");

	return `<div class="bk-code-block bk-code-block--variants" data-variant-count="${resolved.length}" data-variant-sync="${escAttr(syncAttr)}">
  <div class="bk-code-header">
    <div class="bk-code-header-left">
      <span class="bk-code-badge bk-code-lang">${escHtml(active.langLabel)}</span>
      ${meta.title ? `<span class="bk-code-label">${escHtml(meta.title)}</span>` : ""}
    </div>
    <div class="bk-code-header-actions">
      <label class="bk-code-variant-picker">
        <select class="bk-code-variant-select" aria-label="${escAttr(meta.title ? `${meta.title} variant` : "Code variant")}">
        ${optionsHtml}
        </select>
      </label>
      ${COPY_BTN_HTML}
    </div>
  </div>
  <div class="bk-code-scroll">
    ${panelsHtml}
  </div>
</div>`;
}

export function renderCodeBlock(text: string, lang?: string): string {
	const meta = parseCodeBlockMeta(text, lang);
	const { normalizedLang, langLabel, title } = meta;

	const singleBlockVariants = extractSingleBlockVariants(text, meta);
	if (singleBlockVariants && singleBlockVariants.length >= 2) {
		return renderCodeBlockVariants(singleBlockVariants, meta);
	}

	const highlightedHtml = highlightDisplayCode(text, normalizedLang);

	return `<div class="bk-code-block">
  <div class="bk-code-header">
    <div class="bk-code-header-left">
      <span class="bk-code-badge bk-code-lang">${escHtml(langLabel)}</span>
      ${title ? `<span class="bk-code-label">${escHtml(title)}</span>` : ""}
    </div>
    <div class="bk-code-header-actions">
      ${COPY_BTN_HTML}
    </div>
  </div>
  <div class="bk-code-scroll">
    ${highlightedHtml}
  </div>
</div>`;
}

interface ActiveMarkdownRenderState {
	title: string;
	headings: { id: string; text: string; level: number }[];
	headingIdCounter: { value: number };
	options?: BuildOptions;
}

const activeMarkdownRenderStack = new WeakMap<
	BuildOptions,
	ActiveMarkdownRenderState[]
>();

function currentRenderState(
	options: BuildOptions,
): ActiveMarkdownRenderState | undefined {
	const stack = activeMarkdownRenderStack.get(options);
	return stack?.[stack.length - 1];
}

function makeRendererOverrides(
	getState: () => ActiveMarkdownRenderState | undefined,
) {
	return {
		heading(
			this: {
				parser: { parseInline: (tokens: unknown[]) => string };
			},
			token: { depth: number; text: string; tokens: unknown[] },
		) {
			const state = getState();
			const depth = token.depth;
			const rawText = token.text;
			if (state && !state.title && (depth === 1 || depth === 2)) {
				state.title = rawText.trim();
			}
			const plainText = DOMPurify.sanitize(rawText.replace(/`/g, ""), {
				ALLOWED_TAGS: [],
			});
			const slug = plainText
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/(^-|-$)/g, "");
			const id = `bk-${slug}-${state ? state.headingIdCounter.value++ : 0}`;
			if (state && (depth === 2 || depth === 3)) {
				state.headings.push({ id, text: plainText, level: depth });
			}
			const parsedText = sanitizeHtml(this.parser.parseInline(token.tokens));
			return `<h${depth} id="${id}" class="bk-heading-${depth}">${parsedText}</h${depth}>`;
		},
		hr() {
			return '<hr class="bk-divider">';
		},
		code({ text, lang }: { text: string; lang?: string }) {
			return renderCodeBlock(text, lang);
		},
		image({
			href,
			title: imgTitle,
			text,
		}: {
			href: string;
			title: string | null;
			text: string;
		}) {
			const cleanHref = href.split(/[?#]/, 1)[0].toLowerCase();
			if (
				!/^(?:https?:|data:|\/\/)/i.test(href.trim()) &&
				/\.(?:ts|js|tsx|jsx)$/.test(cleanHref)
			) {
				const message = `Simulation script "${href}" requires the "@mr-md/simulations" extension in mrmd.config.json.`;
				logger.warn(message);
				return `<span class="bk-callout bk-callout--warning">${escHtml(message)}</span>`;
			}
			if (
				!/^(?:https?:|data:|\/\/)/i.test(href.trim()) &&
				(cleanHref.endsWith(".quiz.md") || cleanHref.endsWith(".json"))
			) {
				const message = `Quiz file "${href}" requires a quiz extension (such as "@mr-md/quiz") in mrmd.config.json.`;
				logger.warn(message);
				return `<span class="bk-callout bk-callout--warning">${escHtml(message)}</span>`;
			}
			let resolvedHref = href;
			const opts = getState()?.options;
			if (opts) {
				try {
					resolvedHref = resolveAssetSrc(href, opts);
				} catch (e) {
					logger.error(
						`resolveAssetSrc failed: ${e instanceof Error ? e.message : e}`,
					);
				}
			}
			return `<img src="${escAttr(resolvedHref)}" alt="${escAttr(text || "")}" title="${escAttr(imgTitle || "")}" loading="lazy" decoding="async">`;
		},
	};
}

function withExtensionParser(
	options: BuildOptions,
	state: ActiveMarkdownRenderState,
	run: (parser: Marked) => string,
): string {
	const registry = options.extensionRegistry;
	if (!registry) {
		throw new Error("Expected extensionRegistry on BuildOptions");
	}
	const parser = registry.getOrCreateMarkdownParser(
		options,
		() => new Marked(),
		(instance) => {
			instance.use(mathMarkedExtension);
			instance.use({
				renderer: makeRendererOverrides(() =>
					currentRenderState(options),
				) as never,
			});
		},
	);
	let stack = activeMarkdownRenderStack.get(options);
	if (!stack) {
		stack = [];
		activeMarkdownRenderStack.set(options, stack);
	}
	stack.push(state);
	try {
		return run(parser);
	} finally {
		stack.pop();
	}
}

export function mdToHtml(
	md: string,
	options?: BuildOptions,
	_callerDir?: string,
	headingIdCounter: { value: number } = { value: 0 },
): {
	html: string;
	title: string;
	headings: { id: string; text: string; level: number }[];
} {
	const state: ActiveMarkdownRenderState = {
		title: "",
		headings: [],
		headingIdCounter,
		options,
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

	const hasMdExts =
		options?.extensionRegistry?.hasMarkdownExtensions() ?? false;
	let html: string;
	if (hasMdExts && options?.extensionRegistry) {
		const registry = options.extensionRegistry;
		registry.beginMarkdownTrustScope(options);
		try {
			const htmlRaw = withExtensionParser(
				options,
				state,
				(parser) => parser.parse(processedMd) as string,
			);
			html = registry.restoreMarkdownTrustedHtml(
				options,
				sanitizeHtml(htmlRaw),
			);
		} finally {
			registry.endMarkdownTrustScope(options);
		}
	} else {
		const renderer = new marked.Renderer();
		Object.assign(
			renderer,
			makeRendererOverrides(() => state),
		);
		const htmlRaw = marked.parse(processedMd, { renderer }) as string;
		html = sanitizeHtml(htmlRaw);
	}

	return { html, title: state.title, headings: state.headings };
}

export function mdInline(text: string, options?: BuildOptions): string {
	const hasMdExts =
		options?.extensionRegistry?.hasMarkdownExtensions() ?? false;
	if (hasMdExts && options?.extensionRegistry) {
		const registry = options.extensionRegistry;
		const state: ActiveMarkdownRenderState = {
			title: "",
			headings: [],
			headingIdCounter: { value: 0 },
			options,
		};
		registry.beginMarkdownTrustScope(options);
		try {
			const htmlRaw = withExtensionParser(
				options,
				state,
				(parser) => parser.parseInline(text) as string,
			);
			return registry.restoreMarkdownTrustedHtml(
				options,
				sanitizeHtml(htmlRaw),
			);
		} finally {
			registry.endMarkdownTrustScope(options);
		}
	}
	const htmlRaw = marked.parseInline(text) as string;
	return sanitizeHtml(htmlRaw);
}
