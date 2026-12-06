import { bkIsPhone } from "../device.js";
import { highlightFallbackCode } from "../shared/fallback-highlight.js";
import { COMMENT_TOKENS, type RunnerEl } from "./config.js";

export function updateLineNumbers(runner: RunnerEl, code: string): void {
	const linesEl = runner.querySelector<HTMLElement>(".bk-runner-lines");
	if (!linesEl) return;
	const count = Math.max(1, code.split("\n").length);
	if (runner.__bk_last_line_count === count && linesEl.textContent) return;
	runner.__bk_last_line_count = count;
	linesEl.textContent = Array.from({ length: count }, (_, i) => i + 1).join(
		"\n",
	);
}

export function updateHighlight(runner: HTMLElement, code: string): void {
	const codeLayer = runner.querySelector<HTMLElement>(".bk-runner-code-layer");
	if (!codeLayer) return;
	const lang = runner.getAttribute("data-lang") || "javascript";
	const highlighted = highlightFallbackCode(code, lang);
	codeLayer.innerHTML = code.endsWith("\n") ? `${highlighted}\n ` : highlighted;
}

export function autoSizeEditor(
	runner: HTMLElement,
	textarea: HTMLTextAreaElement,
): void {
	const codeArea = runner.querySelector<HTMLElement>(".bk-runner-code-area");
	if (!codeArea) return;
	textarea.style.height = "auto";
	const maxHeight = bkIsPhone() ? 340 : 480;
	const targetHeight = Math.min(
		Math.max(textarea.scrollHeight, 100),
		maxHeight,
	);
	codeArea.style.height = `${targetHeight}px`;
	textarea.style.height = `${targetHeight}px`;
}

export function syncScroll(
	textarea: HTMLTextAreaElement,
	highlightPre: HTMLElement | null,
	linesEl: HTMLElement | null,
): void {
	if (highlightPre) {
		highlightPre.scrollTop = textarea.scrollTop;
		highlightPre.scrollLeft = textarea.scrollLeft;
	}
	if (linesEl) linesEl.scrollTop = textarea.scrollTop;
}

const PLAY_TRIANGLE_SVG =
	'<polygon points="5 3 19 12 5 21 5 3" fill="currentColor"></polygon>';
const COMPILE_LAYERS_SVG =
	'<polygon points="12 2 2 7 12 12 22 7 12 2" fill="none" stroke="currentColor" stroke-width="2"></polygon><polyline points="2 17 12 22 22 17" fill="none" stroke="currentColor" stroke-width="2"></polyline><polyline points="2 12 12 17 22 12" fill="none" stroke="currentColor" stroke-width="2"></polyline>';

export function resetRunButtonLabel(
	runBtn: HTMLButtonElement,
	runner: RunnerEl,
): void {
	const runText = runBtn.querySelector(".bk-run-text");
	const iconSvg = runBtn.querySelector(".bk-run-icon");
	const isTwoStep = runner.getAttribute("data-mode") === "two-step";
	const isChallenge = runner.getAttribute("data-challenge") === "true";

	runBtn.classList.remove("running");

	if (isTwoStep && runner.__bk_binary_ready) {
		runBtn.classList.add("binary-ready");
		runBtn.title = "Run compiled binary (Ctrl+Enter)";
		if (runText) runText.textContent = "Run Binary";
		if (iconSvg) iconSvg.innerHTML = PLAY_TRIANGLE_SVG;
	} else if (isTwoStep) {
		runBtn.classList.remove("binary-ready");
		runBtn.title = "Compile code (Ctrl+Enter)";
		if (runText) runText.textContent = "Compile";
		if (iconSvg) iconSvg.innerHTML = COMPILE_LAYERS_SVG;
	} else if (isChallenge) {
		runBtn.classList.remove("binary-ready");
		runBtn.title = "Run code and check answer (Ctrl+Enter)";
		if (runText) runText.textContent = "Check Answer";
		if (iconSvg) iconSvg.innerHTML = PLAY_TRIANGLE_SVG;
	} else {
		runBtn.classList.remove("binary-ready");
		runBtn.title = "Run code (Ctrl+Enter)";
		if (runText) runText.textContent = "Run";
		if (iconSvg) iconSvg.innerHTML = PLAY_TRIANGLE_SVG;
	}
}

export function setRunButtonState(
	runBtn: HTMLButtonElement,
	running: boolean,
	runner: RunnerEl,
): void {
	if (!running) {
		resetRunButtonLabel(runBtn, runner);
		return;
	}
	const runText = runBtn.querySelector(".bk-run-text");
	const iconSvg = runBtn.querySelector(".bk-run-icon");
	const isTwoStep = runner.getAttribute("data-mode") === "two-step";

	runBtn.classList.add("running");
	const isCompiling = isTwoStep && !runner.__bk_binary_ready;
	runBtn.title = isCompiling ? "Compiling source code..." : "Stop execution";
	if (runText) runText.textContent = isCompiling ? "Compiling..." : "Stop";
	if (iconSvg) {
		iconSvg.innerHTML = isCompiling
			? '<svg class="bk-spinner" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>'
			: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"></rect>';
	}
}

export function toggleLineComments(
	textarea: HTMLTextAreaElement,
	runner: HTMLElement,
): void {
	const lang = (runner.getAttribute("data-lang") || "javascript").toLowerCase();
	const commentToken = COMMENT_TOKENS[lang] || "//";
	const start = textarea.selectionStart;
	const end = textarea.selectionEnd;
	const val = textarea.value;

	const lineStart = val.lastIndexOf("\n", start - 1) + 1;
	let lineEnd = val.indexOf("\n", end);
	if (lineEnd === -1) lineEnd = val.length;
	const lines = val.slice(lineStart, lineEnd).split("\n");

	const allCommented = lines.every((l) => {
		const trimmed = l.trimStart();
		return trimmed.length === 0 || trimmed.startsWith(commentToken);
	});

	let modified: string[];
	if (allCommented) {
		modified = lines.map((line) => {
			const idx = line.indexOf(commentToken);
			if (idx === -1) return line;
			const after = line.slice(idx + commentToken.length);
			return (
				line.slice(0, idx) + (after.startsWith(" ") ? after.slice(1) : after)
			);
		});
	} else {
		let minIndent = Infinity;
		for (const line of lines) {
			if (line.trim().length > 0) {
				const indentLen = line.match(/^\s*/)?.[0].length || 0;
				if (indentLen < minIndent) minIndent = indentLen;
			}
		}
		if (minIndent === Infinity) minIndent = 0;

		modified = lines.map((line) => {
			if (line.trim().length === 0) return line;
			return `${line.slice(0, minIndent)}${commentToken} ${line.slice(minIndent)}`;
		});
	}

	const replacement = modified.join("\n");
	textarea.setRangeText(replacement, lineStart, lineEnd, "select");
	textarea.setSelectionRange(lineStart, lineStart + replacement.length);
}
