import {
	type BundledLanguage,
	bundledLanguages,
	createHighlighter,
	type Highlighter,
} from "shiki";
import { LANG_DISPLAY, mrMdShikiTheme } from "./syntax-theme.js";

export let shiki: Highlighter | undefined;
let shikiInitPromise: Promise<Highlighter> | undefined;
const loadedLangs = new Set<string>();

// Keep initial startup lean; less common grammars load lazily from fenced blocks.
export const COMMON_LANGUAGES: BundledLanguage[] = [
	"javascript",
	"typescript",
	"python",
	"cpp",
	"c",
	"bash",
	"json",
	"html",
	"css",
	"markdown",
	"rust",
	"go",
];

export const LANGUAGE_ALIASES: Record<string, string> = {
	assembly: "asm",
	x86: "asm",
	nasm: "asm",
	"c++": "cpp",
	cpp: "cpp",
	"c#": "csharp",
	cs: "csharp",
	csharp: "csharp",
	py: "python",
	python: "python",
	py3: "python",
	python3: "python",
	js: "javascript",
	javascript: "javascript",
	node: "javascript",
	nodejs: "javascript",
	ts: "typescript",
	typescript: "typescript",
	jsx: "jsx",
	tsx: "tsx",
	sh: "bash",
	bash: "bash",
	shell: "bash",
	shellscript: "shellscript",
	zsh: "bash",
	console: "bash",
	terminal: "bash",
	cmd: "powershell",
	ps: "powershell",
	ps1: "powershell",
	powershell: "powershell",
	yml: "yaml",
	yaml: "yaml",
	md: "markdown",
	markdown: "markdown",
	mdx: "mdx",
	rb: "ruby",
	ruby: "ruby",
	golang: "go",
	go: "go",
	rs: "rust",
	rust: "rust",
	kt: "kotlin",
	kts: "kotlin",
	kotlin: "kotlin",
	docker: "dockerfile",
	dockerfile: "dockerfile",
	tex: "latex",
	latex: "latex",
	make: "makefile",
	makefile: "makefile",
	htm: "html",
	html: "html",
	svg: "xml",
	xml: "xml",
	json: "json",
	jsonc: "jsonc",
	toml: "toml",
	ini: "ini",
	scss: "scss",
	sass: "sass",
	less: "less",
	css: "css",
	sql: "sql",
	mysql: "sql",
	pgsql: "sql",
	postgres: "sql",
	postgresql: "sql",
	plsql: "sql",
	graphql: "graphql",
	gql: "graphql",
	txt: "text",
	text: "text",
	plain: "text",
	plaintext: "text",
};

export function normalizeLanguage(lang?: string): string {
	if (!lang) return "text";
	const raw = lang.trim().split(/\s+/)[0].toLowerCase();
	return LANGUAGE_ALIASES[raw] || raw;
}

export const SHIKI_THEME_NAME = "mr-md";

const pendingLangLoads = new Map<string, Promise<void>>();

export async function initHighlighter(): Promise<Highlighter> {
	if (shiki) return shiki;
	if (!shikiInitPromise) {
		shikiInitPromise = createHighlighter({
			themes: [mrMdShikiTheme],
			langs: COMMON_LANGUAGES,
		})
			.then((instance) => {
				shiki = instance;
				for (const lang of instance.getLoadedLanguages()) {
					loadedLangs.add(lang);
				}
				return instance;
			})
			.catch((err) => {
				shikiInitPromise = undefined;
				throw err;
			});
	}
	return shikiInitPromise;
}

export async function ensureLanguageLoaded(lang?: string): Promise<void> {
	if (!lang) return;
	const normalized = normalizeLanguage(lang);
	if (normalized === "text") return;

	if (!shiki) {
		await initHighlighter();
	}

	if (
		!shiki ||
		loadedLangs.has(normalized) ||
		!(normalized in bundledLanguages)
	) {
		return;
	}

	const existing = pendingLangLoads.get(normalized);
	if (existing) {
		await existing;
		return;
	}

	const loadPromise = shiki
		.loadLanguage(normalized as BundledLanguage)
		.then(() => {
			loadedLangs.add(normalized);
		})
		.catch(() => {
			loadedLangs.delete(normalized);
		})
		.finally(() => {
			pendingLangLoads.delete(normalized);
		});
	pendingLangLoads.set(normalized, loadPromise);
	await loadPromise;
}

export async function preloadLanguagesFromMarkdown(
	markdown: string,
): Promise<void> {
	const langsToLoad = new Set<string>();
	// Fast regex fence scan avoids running a full marked.lexer pass per block.
	for (const match of markdown.matchAll(
		/^[ \t]*(?:```|~~~)[ \t]*([^\s`~]+)?/gm,
	)) {
		if (match[1]) langsToLoad.add(match[1]);
	}
	for (const match of markdown.matchAll(/^---[ \t]+([^\s]+)/gm)) {
		const candidate = match[1].toLowerCase();
		if (
			candidate in LANG_DISPLAY ||
			candidate === "jsx" ||
			candidate === "tsx"
		) {
			langsToLoad.add(candidate);
		}
	}

	if (langsToLoad.size === 0) return;
	await initHighlighter();
	await Promise.all(
		Array.from(langsToLoad, (lang) => ensureLanguageLoaded(lang)),
	);
}

/** Collect markdown blocks across all lessons in a chapter and preload every referenced language once. */
export async function preloadChapterLanguages(
	lessons: Array<{ blocks: Array<{ type: string; src?: string }> }>,
): Promise<void> {
	const chunks: string[] = [];
	for (const lesson of lessons) {
		for (const block of lesson.blocks) {
			if (block.type === "markdown" && block.src) chunks.push(block.src);
		}
	}
	if (chunks.length > 0) {
		await preloadLanguagesFromMarkdown(chunks.join("\n"));
	}
}
