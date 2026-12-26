import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { parseQuizMarkdown } from "./parser.js";
import type {
	QuizExtensionSettings,
	QuizFile,
	QuizQuestion,
} from "./schema.js";

export interface QuizNavItem {
	id: string;
	label: string;
	kind: "quiz";
}

export interface QuizBlockInput {
	type: string;
	src?: string;
	label?: string;
	caption?: string;
	body?: string;
	props?: Record<string, string>;
}

export interface QuizRenderOptions {
	contentBase?: string;
	contentRoot?: string;
	strict?: boolean;
	presentation?: {
		learning?: {
			retry?: boolean;
			explanations?: boolean;
		};
	};
}

export interface QuizRenderContext {
	renderMarkdown?: (markdown: string) => string;
	settings?: QuizExtensionSettings;
}

function escHtml(str: string): string {
	return str
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function unwrapMarkdownDiv(html: string): string {
	const match = html.match(/^<div class="bk-markdown">([\s\S]*)<\/div>$/);
	return match ? match[1].trim() : html;
}

function unwrapSingleParagraph(html: string): string {
	const inner = unwrapMarkdownDiv(html);
	const match = inner.match(/^<p>([\s\S]*)<\/p>$/);
	if (match && !match[1].includes("<p>") && !match[1].includes("</p>")) {
		return match[1];
	}
	return inner;
}

function isPathAllowed(
	candidatePath: string,
	rootBoundary: string | undefined,
): boolean {
	if (!rootBoundary) return true;
	try {
		const realRoot = realpathSync(path.resolve(rootBoundary));
		const realCandidate = realpathSync(candidatePath);
		const rel = path.relative(realRoot, realCandidate);
		return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
	} catch {
		return false;
	}
}

function resolveQuizSource(
	src: string,
	options: QuizRenderOptions,
	expectedType: "text" | "json",
): string {
	if (src.includes("\n")) return src;
	if (/^https?:\/\//.test(src)) {
		if (options.strict !== false) {
			throw new Error(
				`Remote URLs are not yet supported for content files: ${src}`,
			);
		}
		return src;
	}

	const isLikelyFilePath =
		(expectedType === "json" && src.endsWith(".json")) ||
		src.endsWith(".quiz.md") ||
		src.startsWith("/") ||
		src.startsWith("./") ||
		src.startsWith("../");
	const rootBoundary = options.contentRoot ?? options.contentBase;
	const baseDir = options.contentBase ?? ".";

	let filePath = path.isAbsolute(src) ? src : path.resolve(baseDir, src);
	if (
		src.startsWith("/") &&
		(!existsSync(filePath) || !isPathAllowed(filePath, rootBoundary))
	) {
		const fallbackPath = path.resolve(baseDir, src.slice(1));
		if (existsSync(fallbackPath)) {
			filePath = fallbackPath;
		}
	}

	if (
		rootBoundary &&
		isLikelyFilePath &&
		existsSync(filePath) &&
		!isPathAllowed(filePath, rootBoundary)
	) {
		if (options.strict !== false) {
			throw new Error(`Path resolves outside content directory: ${src}`);
		}
		return src;
	}

	if (existsSync(filePath) && isPathAllowed(filePath, rootBoundary)) {
		if (statSync(filePath).isFile()) {
			return readFileSync(filePath, "utf-8");
		}
	}

	if (isLikelyFilePath && options.strict !== false) {
		throw new Error(
			`Missing ${expectedType.toUpperCase()} content: ${filePath}`,
		);
	}

	return src;
}

function renderQuestion(
	q: QuizQuestion,
	quizId: string,
	qi: number,
	allowRetry: boolean,
	renderBlockMd: (md: string) => string,
	renderInlineMd: (md: string) => string,
): string {
	const qid = `${quizId}-q${qi}`;
	const optStrings = q.options
		.map(
			(opt, oi) => `
    <button class="bk-opt" data-opt-idx="${oi}">
      <span class="bk-opt-dot"></span><span class="bk-opt-text">${renderInlineMd(opt)}</span>
    </button>`,
		)
		.join("");

	const expHtml = q.explanation
		? `<div class="bk-explanation" id="${qid}-exp" hidden>${renderBlockMd(q.explanation)}</div>`
		: "";

	return `
    <div class="bk-question" id="${qid}">
      <div class="bk-q-num">Question ${qi + 1}</div>
      <div class="bk-q-text">${renderBlockMd(q.q)}</div>
      <div class="bk-opts">${optStrings}</div>
      ${expHtml}
      ${allowRetry ? '<button type="button" class="bk-quiz-retry" hidden>Try again</button>' : ""}
    </div>`;
}

function validateQuizFile(quiz: unknown): QuizFile {
	if (!quiz || typeof quiz !== "object" || !Array.isArray((quiz as QuizFile).questions)) {
		throw new Error("Quiz must contain a 'questions' array");
	}
	const typed = quiz as QuizFile;
	for (let i = 0; i < typed.questions.length; i++) {
		const q = typed.questions[i];
		if (!q?.q || typeof q.q !== "string") {
			throw new Error(`Question ${i + 1} is missing a valid 'q' string`);
		}
		if (!Array.isArray(q.options) || q.options.length < 2) {
			throw new Error(`Question ${i + 1} must have at least 2 options`);
		}
		if (
			typeof q.answer !== "number" ||
			q.answer < 0 ||
			q.answer >= q.options.length
		) {
			throw new Error(`Question ${i + 1} has an invalid answer index`);
		}
	}
	return typed;
}

export function renderQuiz(
	block: QuizBlockInput,
	idx: number,
	options: QuizRenderOptions,
	ctx: QuizRenderContext = {},
): { html: string; navItems?: QuizNavItem[] } {
	const src = block.src ?? block.props?.src;
	const label = block.label ?? block.props?.label;
	const caption = block.caption ?? block.props?.caption;
	const inlineBody = block.type === "extension" ? block.body?.trim() : undefined;

	const renderBlockMd = (md: string) =>
		ctx.renderMarkdown ? unwrapMarkdownDiv(ctx.renderMarkdown(md)) : escHtml(md);
	const renderInlineMd = (md: string) =>
		ctx.renderMarkdown ? unwrapSingleParagraph(ctx.renderMarkdown(md)) : escHtml(md);

	const allowRetry =
		ctx.settings?.retry ?? options.presentation?.learning?.retry ?? false;
	const showExplanations =
		(ctx.settings?.explanations ??
			options.presentation?.learning?.explanations) !== false;

	let quiz: QuizFile;
	try {
		if (src) {
			const isMd = src.endsWith(".quiz.md");
			const rawContent = resolveQuizSource(
				src,
				options,
				isMd ? "text" : "json",
			);
			const trimmed = rawContent.trim();
			if (isMd) {
				quiz = parseQuizMarkdown(trimmed);
			} else {
				if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
					throw new Error("Quiz file not found or invalid JSON format");
				}
				quiz = JSON.parse(trimmed);
			}
		} else if (inlineBody) {
			if (inlineBody.startsWith("{") || inlineBody.startsWith("[")) {
				quiz = JSON.parse(inlineBody);
			} else {
				quiz = parseQuizMarkdown(inlineBody);
			}
		} else {
			throw new Error("Quiz block requires a src path or inline quiz content");
		}
		quiz = validateQuizFile(quiz);
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		if (options.strict !== false) {
			throw new Error(`Invalid Quiz for block ${idx + 1}: ${msg}`);
		}
		console.warn(`  ⚠ Invalid Quiz for block ${idx + 1}: ${msg}`);
		return {
			html: `<div class="bk-callout bk-callout--warning"><div class="bk-callout-icon"></div><div class="bk-callout-content"><div class="bk-callout-label">Quiz Error</div><div class="bk-callout-body"><p>${escHtml(msg)}</p></div></div></div>`,
		};
	}

	return {
		html: `<div class="bk-quiz" id="quiz-${idx}" data-bk-explanations="${showExplanations}">
          <div class="bk-quiz-head">
            <span>${escHtml(label ?? "Check your understanding")}</span>
            ${caption ? `<small>${renderInlineMd(caption)}</small>` : ""}
          </div>
          <div class="bk-quiz-body">
            ${quiz.questions.map((q, qi) => renderQuestion(q, `quiz-${idx}`, qi, allowRetry, renderBlockMd, renderInlineMd)).join("\n")}
          </div>
          <script type="application/json" class="bk-quiz-data">"${Buffer.from(JSON.stringify(quiz.questions.map((q) => q.answer))).toString("base64")}"</script>
        </div>`,
		navItems: [
			{
				id: `quiz-${idx}`,
				label: label ?? "Questions",
				kind: "quiz",
			},
		],
	};
}
