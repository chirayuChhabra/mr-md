import matter from "@11ty/gray-matter";
import DOMPurify from "isomorphic-dompurify";
import { Marked } from "marked";
import { logger } from "../../cli/logger.js";
import { escAttr, escHtml } from "../blocks.js";
import { resolveAssetSrc } from "../utils.js";
import { normalizeLanguage, shiki } from "./highlighter.js";
import { marked, mathMarkedExtension } from "./math.js";
import { highlightCode } from "./runner-highlighter.js";
import { getLanguageDisplay, LANG_DISPLAY } from "./syntax-theme.js";

const COMPILED_LANGUAGES = new Set([
	"cpp",
	"c++",
	"c",
	"rust",
	"rs",
	"go",
	"golang",
	"java",
	"csharp",
	"cs",
	"c#",
	"zig",
	"swift",
	"haskell",
	"hs",
]);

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
		"data-variant-count",
		"data-variant-sync",
		"data-variant-index",
		"data-variant-label",
		"data-variant-lang",
		"data-variant-lang-display",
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
	isChallenge: boolean;
	isRunnable: boolean;
	studentCode: string;
	frontmatterData: Record<string, unknown>;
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

function parseCodeBlockMeta(text: string, lang?: string): ParsedCodeBlockMeta {
	const raw = (lang || "").trim();
	const tokens = raw.split(/\s+/);
	const rawLang = tokens[0] || "";
	const flags = tokens.slice(1);

	let studentCode = text;
	let frontmatterData: Record<string, unknown> = {};

	if (text.startsWith("---")) {
		try {
			const parsed = matter(text, {});
			studentCode = parsed.content.replace(/^\r?\n/, "");
			frontmatterData = parsed.data || {};
		} catch (_e) {
			// Forgiving fallback for unquoted YAML special characters (e.g., regex brackets [1-6])
			const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
			if (fmMatch) {
				studentCode = text.slice(fmMatch[0].length).replace(/^\r?\n/, "");
				for (const line of fmMatch[1].split("\n")) {
					const colonIdx = line.indexOf(":");
					if (colonIdx !== -1) {
						const k = line.slice(0, colonIdx).trim().toLowerCase();
						const v = line
							.slice(colonIdx + 1)
							.trim()
							.replace(/^["'](.*)["']$/, "$1");
						frontmatterData[k] = v;
					}
				}
			}
		}
	}

	const isChallengeFlag = flags.some(
		(f) => f === "challenge" || f === "quiz" || f === "test",
	);
	const isChallenge =
		isChallengeFlag ||
		frontmatterData.expected != null ||
		raw.includes("expected=");

	const isRunnable =
		isChallenge ||
		flags.some((f) => f === "run" || f === "runnable" || f.startsWith("run="));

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
		isChallenge,
		isRunnable,
		studentCode,
		frontmatterData,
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
	const {
		raw,
		flags,
		isChallenge,
		isRunnable,
		studentCode,
		frontmatterData,
		normalizedLang,
		langLabel,
		title,
	} = meta;

	if (isRunnable) {
		const isEditable = !flags.some(
			(f) => f === "readonly" || f === "editable=false",
		);
		const autorun = flags.some((f) => f === "autorun" || f === "autorun=true");

		const timeoutMatch = raw.match(/\btimeout=(\d+)\b/);
		const timeout =
			(frontmatterData.timeout as number) ||
			(timeoutMatch ? parseInt(timeoutMatch[1], 10) : 3000);

		const titleMatch = raw.match(/\btitle=(["'])(.*?)\1/);
		const title =
			(frontmatterData.title as string) || (titleMatch ? titleMatch[2] : "");

		let displayTitle = title;
		if (isChallenge && displayTitle) {
			displayTitle = displayTitle.replace(/^(quiz|challenge)\s*:\s*/i, "");
		}

		const stdinMatch = raw.match(/\bstdin=(["'])(.*?)\1/);
		const stdin =
			(frontmatterData.stdin as string) || (stdinMatch ? stdinMatch[2] : "");

		const expectedMatch = raw.match(/\bexpected=(["'])(.*?)\1/);
		const expected =
			frontmatterData.expected != null
				? String(frontmatterData.expected).trimEnd()
				: expectedMatch
					? expectedMatch[2]
					: "";

		const matchMatch = raw.match(/\bmatch=(["'])(.*?)\1/);
		const match =
			(frontmatterData.match as string) ||
			(matchMatch ? matchMatch[2] : "exact");

		const hintMatch = raw.match(/\bhint=(["'])(.*?)\1/);
		const hint =
			(frontmatterData.hint as string) || (hintMatch ? hintMatch[2] : "");

		const modeMatch = raw.match(/\bmode=(["'])(compile|run|two-step)\1/);
		const defaultMode = isChallenge
			? "run"
			: COMPILED_LANGUAGES.has(normalizedLang)
				? "two-step"
				: "run";
		const mode =
			(frontmatterData.mode as string) ||
			(modeMatch ? modeMatch[2] : defaultMode);

		const lineCount = Math.max(1, studentCode.split("\n").length);
		const linesHtml = Array.from({ length: lineCount }, (_, i) => i + 1).join(
			"\n",
		);
		const highlightedCode = highlightCode(studentCode, normalizedLang);

		return `<div class="bk-code-runner" data-lang="${escAttr(normalizedLang)}" data-initial-code="${escAttr(studentCode)}" data-editable="${isEditable ? "true" : "false"}" data-autorun="${autorun ? "true" : "false"}" data-timeout="${timeout}" data-mode="${escAttr(mode)}" ${isChallenge ? 'data-challenge="true"' : ""} ${expected ? `data-expected="${escAttr(expected)}"` : ""} ${match ? `data-match="${escAttr(match)}"` : ""} ${hint ? `data-hint="${escAttr(hint)}"` : ""} ${title ? `data-title="${escAttr(title)}"` : ""} ${stdin ? `data-stdin="${escAttr(stdin)}"` : ""}>
  <div class="bk-runner-header">
    <div class="bk-runner-header-left">
      ${
				isChallenge
					? `<span class="bk-runner-badge challenge">${escHtml(langLabel)} Challenge</span>`
					: `<span class="bk-runner-lang">${escHtml(langLabel)}</span>`
			}
      ${displayTitle ? `<span class="bk-runner-title">${escHtml(displayTitle)}</span>` : ""}
    </div>
    <div class="bk-runner-header-actions">
      ${
				hint
					? `<button type="button" class="bk-hint-btn" title="Toggle Hint">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <span>Hint</span>
      </button>`
					: ""
			}
      ${
				mode === "two-step"
					? `<button type="button" class="bk-run-btn bk-compile-btn" title="Compile code (Ctrl+Enter)">
        <svg class="bk-run-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
          <polyline points="2 17 12 22 22 17"></polyline>
          <polyline points="2 12 12 17 22 12"></polyline>
        </svg>
        <span class="bk-run-text">Compile</span>
      </button>`
					: isChallenge
						? `<button type="button" class="bk-run-btn bk-check-btn" title="Check answer (Ctrl+Enter)">
        <svg class="bk-run-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
        <span class="bk-run-text">Check Answer</span>
      </button>`
						: `<button type="button" class="bk-run-btn" title="Run code (Ctrl+Enter)">
        <svg class="bk-run-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
        <span class="bk-run-text">Run</span>
      </button>`
			}
      ${
				isEditable
					? `<button type="button" class="bk-reset-btn" title="Reset code to original" aria-label="Reset code">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="1 4 1 10 7 10"></polyline>
          <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
        </svg>
      </button>`
					: ""
			}
      <button type="button" class="bk-copy-btn" title="Copy code" aria-label="Copy code">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
        </svg>
      </button>
    </div>
  </div>
  ${
		hint
			? `<div class="bk-runner-hint" style="display: none;">
    <div class="bk-hint-inner">
      <span class="bk-hint-icon">💡</span>
      <div class="bk-hint-text">${escHtml(hint)}</div>
    </div>
  </div>`
			: ""
	}
  <div class="bk-runner-editor-wrapper">
    <div class="bk-runner-lines" aria-hidden="true">${linesHtml}</div>
    <div class="bk-runner-code-area">
      <pre class="bk-runner-highlight" aria-hidden="true"><code class="bk-runner-code-layer language-${escAttr(normalizedLang)}">${highlightedCode}</code></pre>
      <textarea class="bk-runner-editor" spellcheck="false" autocomplete="off" autocapitalize="off" ${!isEditable ? "readonly" : ""}>${escHtml(studentCode)}</textarea>
    </div>
  </div>
  <div class="bk-runner-output" style="display: none;">
    <div class="bk-runner-output-header">
      <div class="bk-runner-output-title">
        <span>Output</span>
        <span class="bk-runner-status"></span>
        <span class="bk-runner-duration"></span>
      </div>
      <button type="button" class="bk-clear-btn" title="Clear output">Clear</button>
    </div>
    <div class="bk-runner-logs"></div>
  </div>
</div>`;
	}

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
			const opts = getState()?.options;
			return opts?.codeRenderer
				? opts.codeRenderer({ code: text, language: lang ?? "", options: opts })
				: renderCodeBlock(text, lang);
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
	let htmlRaw: string;
	if (hasMdExts && options) {
		htmlRaw = withExtensionParser(
			options,
			state,
			(parser) => parser.parse(processedMd) as string,
		);
	} else {
		const renderer = new marked.Renderer();
		Object.assign(
			renderer,
			makeRendererOverrides(() => state),
		);
		htmlRaw = marked.parse(processedMd, { renderer }) as string;
	}
	const html = sanitizeHtml(htmlRaw);

	return { html, title: state.title, headings: state.headings };
}

export function mdInline(text: string, options?: BuildOptions): string {
	const hasMdExts =
		options?.extensionRegistry?.hasMarkdownExtensions() ?? false;
	if (hasMdExts && options) {
		const state: ActiveMarkdownRenderState = {
			title: "",
			headings: [],
			headingIdCounter: { value: 0 },
			options,
		};
		const htmlRaw = withExtensionParser(
			options,
			state,
			(parser) => parser.parseInline(text) as string,
		);
		return sanitizeHtml(htmlRaw);
	}
	const htmlRaw = marked.parseInline(text) as string;
	return sanitizeHtml(htmlRaw);
}
