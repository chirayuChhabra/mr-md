import matter from "@11ty/gray-matter";
import { escapeHtml, highlightCode } from "./highlighter.js";
import type { CodeRunnerSettingsInput } from "./schema.js";

const LANGUAGE_ALIASES: Record<string, string> = {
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
	mjs: "javascript",
	node: "javascript",
	nodejs: "javascript",
	ts: "typescript",
	typescript: "typescript",
	sh: "bash",
	bash: "bash",
	shell: "bash",
	zsh: "bash",
	rb: "ruby",
	ruby: "ruby",
	golang: "go",
	go: "go",
	rs: "rust",
	rust: "rust",
	hs: "haskell",
	haskell: "haskell",
};

const LANG_DISPLAY: Record<string, string> = {
	javascript: "JavaScript",
	typescript: "TypeScript",
	python: "Python",
	cpp: "C++",
	c: "C",
	rust: "Rust",
	go: "Go",
	java: "Java",
	csharp: "C#",
	ruby: "Ruby",
	php: "PHP",
	swift: "Swift",
	zig: "Zig",
	sql: "SQL",
	bash: "Bash",
	lua: "Lua",
	perl: "Perl",
	r: "R",
	haskell: "Haskell",
};

const WEB_LANGUAGES = new Set([
	"javascript",
	"js",
	"mjs",
	"node",
	"typescript",
	"ts",
	"python",
	"py",
	"py3",
	"python3",
]);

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

function escAttr(str: string): string {
	return str
		.replace(/&/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function normalizeLang(lang?: string): string {
	if (!lang) return "text";
	const raw = lang.trim().split(/\s+/)[0].toLowerCase();
	return LANGUAGE_ALIASES[raw] || raw;
}

function getLangDisplay(rawLang: string, normalizedLang: string): string {
	return (
		LANG_DISPLAY[normalizedLang] ||
		LANG_DISPLAY[rawLang.toLowerCase()] ||
		rawLang.toUpperCase()
	);
}

export function renderRunnableCodeBlock(
	text: string,
	lang: string | undefined,
	settings: CodeRunnerSettingsInput & { hasRemote?: boolean } = {},
): string | null {
	const raw = (lang || "").trim();
	const tokens = raw.split(/\s+/);
	const rawLang = tokens[0] || "";
	const flags = tokens.slice(1);

	let studentCode = text;
	let frontmatterData: Record<string, unknown> = {};

	if (text.startsWith("---")) {
		try {
			const parsed = matter(text);
			studentCode = parsed.content.replace(/^\r?\n/, "");
			frontmatterData = parsed.data || {};
		} catch (_e) {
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
		Boolean(frontmatterData.expected) ||
		raw.includes("expected=");

	const isRunnable =
		isChallenge ||
		flags.some((f) => f === "run" || f === "runnable" || f.startsWith("run="));

	if (!isRunnable) return null;

	const safeLang = rawLang || "text";
	const normalizedLang = normalizeLang(rawLang);

	if (settings.languages && settings.languages.length > 0) {
		const allowed = new Set(settings.languages.map((l) => normalizeLang(l)));
		if (!allowed.has(normalizedLang)) return null;
	}

	const isWebLang = WEB_LANGUAGES.has(normalizedLang);
	const webEnabled = settings.web !== false;
	const hasConfiguredRemote = Boolean(settings.remote || settings.hasRemote);
	if (!(isWebLang && webEnabled) && !hasConfiguredRemote) return null;

	const isEditable = !flags.some(
		(f) => f === "readonly" || f === "editable=false",
	);
	const autorun = flags.some((f) => f === "autorun" || f === "autorun=true");

	const defaultTimeout = settings.defaultTimeoutMs ?? 3000;
	const timeoutMatch = raw.match(/\btimeout=(\d+)\b/);
	const timeout =
		(frontmatterData.timeout as number) ||
		(timeoutMatch ? parseInt(timeoutMatch[1], 10) : defaultTimeout);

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
		(frontmatterData.mode as string) || (modeMatch ? modeMatch[2] : defaultMode);

	const lineCount = Math.max(1, studentCode.split("\n").length);
	const linesHtml = Array.from({ length: lineCount }, (_, i) => i + 1).join(
		"\n",
	);
	const highlightedCode = highlightCode(studentCode, normalizedLang);
	const langLabel = getLangDisplay(safeLang, normalizedLang);

	return `<div class="bk-code-runner" data-mrmd-no-code-copy="true" data-mrmd-search-self="true" data-lang="${escAttr(normalizedLang)}" data-initial-code="${escAttr(studentCode)}" data-editable="${isEditable ? "true" : "false"}" data-autorun="${autorun ? "true" : "false"}" data-timeout="${timeout}" data-mode="${escAttr(mode)}" ${isChallenge ? 'data-challenge="true"' : ""} ${expected ? `data-expected="${escAttr(expected)}"` : ""} ${match ? `data-match="${escAttr(match)}"` : ""} ${hint ? `data-hint="${escAttr(hint)}"` : ""} ${title ? `data-title="${escAttr(title)}"` : ""} ${stdin ? `data-stdin="${escAttr(stdin)}"` : ""}>
  <div class="bk-runner-header">
    <div class="bk-runner-header-left">
      ${
				isChallenge
					? `<span class="bk-runner-badge challenge">${escapeHtml(langLabel)} Challenge</span>`
					: `<span class="bk-runner-lang">${escapeHtml(langLabel)}</span>`
			}
      ${displayTitle ? `<span class="bk-runner-title">${escapeHtml(displayTitle)}</span>` : ""}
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
      <div class="bk-hint-text">${escapeHtml(hint)}</div>
    </div>
  </div>`
			: ""
	}
  <div class="bk-runner-editor-wrapper">
    <div class="bk-runner-lines" aria-hidden="true">${linesHtml}</div>
    <div class="bk-runner-code-area">
      <pre class="bk-runner-highlight" aria-hidden="true"><code class="bk-runner-code-layer language-${escAttr(normalizedLang)}">${highlightedCode}</code></pre>
      <textarea class="bk-runner-editor" data-mrmd-search-value="true" spellcheck="false" autocomplete="off" autocapitalize="off" ${!isEditable ? "readonly" : ""}>${escapeHtml(studentCode)}</textarea>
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
