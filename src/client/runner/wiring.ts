import { bkIsPhone } from "../device.js";
import { BkAutocomplete } from "../editor/autocomplete-popup.js";
import { isInsideStringOrComment } from "../editor/completion-engine.js";
import { resolveClientAssetHref } from "../shared/contracts.js";
import { executeRunnerBlock } from "./challenge.js";
import type { RunnerEl, RunnerTextAreaEl } from "./config.js";
import {
	autoSizeEditor,
	resetRunButtonLabel,
	syncScroll,
	toggleLineComments,
	updateHighlight,
	updateLineNumbers,
} from "./editor-dom.js";

type CodeMirrorFactory = (
	runner: HTMLElement,
	textarea: HTMLTextAreaElement,
	onCodeChange: () => void,
	onRunShortcut: () => void,
) => RunnerEl["__bk_cm_view"];

interface RunnerWindow extends Window {
	__bk_runners_resize_wired?: boolean;
}

let cmLoaderPromise: Promise<CodeMirrorFactory | null> | null = null;

const mountedRunners = new Set<RunnerEl>();
const activeAutocompletes = new Set<{
	textarea: RunnerTextAreaEl;
	autocomplete: BkAutocomplete;
}>();

function cleanupDetachedRunners(): void {
	for (const runner of mountedRunners) {
		if (!runner.isConnected) {
			runner.__bk_cm_view?.destroy?.();
			runner.__bk_cm_view = undefined;
			mountedRunners.delete(runner);
		}
	}
	for (const entry of activeAutocompletes) {
		if (!entry.textarea.isConnected) {
			entry.autocomplete.destroy();
			if (entry.textarea.__bk_autocomplete === entry.autocomplete) {
				entry.textarea.__bk_autocomplete = undefined;
			}
			activeAutocompletes.delete(entry);
		}
	}
}

function loadCodeMirrorEditor(): Promise<CodeMirrorFactory | null> {
	const win = window as RunnerWindow & {
		__bkCreateCodeMirrorEditor?: CodeMirrorFactory;
	};
	if (typeof win.__bkCreateCodeMirrorEditor === "function") {
		return Promise.resolve(win.__bkCreateCodeMirrorEditor);
	}
	if (cmLoaderPromise) return cmLoaderPromise;
	cmLoaderPromise = new Promise((resolve) => {
		if (typeof document === "undefined") {
			cmLoaderPromise = null;
			resolve(null);
			return;
		}
		let settled = false;
		const finish = (factory: CodeMirrorFactory | null) => {
			if (settled) return;
			settled = true;
			clearTimeout(timeoutId);
			if (!factory) cmLoaderPromise = null;
			resolve(factory);
		};
		const timeoutId = setTimeout(() => finish(null), 10000);
		const resolveLoaded = () => {
			finish(
				typeof win.__bkCreateCodeMirrorEditor === "function"
					? win.__bkCreateCodeMirrorEditor
					: null,
			);
		};
		const existing = document.querySelector<HTMLScriptElement>(
			'script[src*="cm-editor.bundle.js"]',
		);
		if (existing && existing.dataset.bkLoadState !== "error") {
			existing.addEventListener("load", resolveLoaded, { once: true });
			existing.addEventListener(
				"error",
				() => {
					existing.dataset.bkLoadState = "error";
					finish(null);
				},
				{ once: true },
			);
			return;
		}
		const script = document.createElement("script");
		script.src = resolveClientAssetHref("cm-editor.bundle.js");
		script.async = true;
		script.dataset.bkLoadState = "loading";
		script.onload = () => {
			script.dataset.bkLoadState = "loaded";
			resolveLoaded();
		};
		script.onerror = () => {
			script.dataset.bkLoadState = "error";
			finish(null);
		};
		document.head.appendChild(script);
	});
	return cmLoaderPromise;
}

function insertTextPreservingUndo(
	textarea: HTMLTextAreaElement,
	text: string,
	start: number,
	end: number,
	mode: SelectionMode = "end",
): void {
	if (document.queryCommandSupported?.("insertText")) {
		document.execCommand("insertText", false, text);
	} else {
		textarea.setRangeText(text, start, end, mode);
	}
}

function handleFallbackKeydown(
	e: KeyboardEvent,
	textarea: RunnerTextAreaEl,
	runner: RunnerEl,
	autocomplete: BkAutocomplete | undefined,
	onCodeChange: () => void,
): void {
	if (autocomplete?.handleKeyDown(e)) return;
	if (textarea.readOnly || textarea.disabled) return;

	const lang = (runner.getAttribute("data-lang") || "javascript").toLowerCase();
	const start = textarea.selectionStart;
	const end = textarea.selectionEnd;
	const val = textarea.value;

	const closingChars = new Set([")", "]", "}", '"', "'", "`"]);
	if (start === end && closingChars.has(e.key) && val[start] === e.key) {
		const isEscapedQuote =
			(e.key === '"' || e.key === "'" || e.key === "`") &&
			start > 0 &&
			val[start - 1] === "\\";
		if (!isEscapedQuote) {
			e.preventDefault();
			textarea.setSelectionRange(start + 1, start + 1);
			return;
		}
	}

	if ((e.metaKey || e.ctrlKey) && e.key === "/") {
		e.preventDefault();
		toggleLineComments(textarea, runner);
		onCodeChange();
		return;
	}

	if (e.key === "Tab") {
		e.preventDefault();
		if (start !== end && val.slice(start, end).includes("\n")) {
			const lineStart = val.lastIndexOf("\n", start - 1) + 1;
			let lineEnd = val.indexOf("\n", end);
			if (lineEnd === -1) lineEnd = val.length;
			const lines = val.slice(lineStart, lineEnd).split("\n");
			let newStart = start;
			let newEnd = end;
			let modified: string[];

			if (e.shiftKey) {
				let removedFirst = 0;
				let totalRemoved = 0;
				modified = lines.map((l, i) => {
					const count = l.match(/^ {1,2}/)?.[0].length ?? 0;
					if (i === 0) removedFirst = count;
					totalRemoved += count;
					return l.slice(count);
				});
				newStart = Math.max(lineStart, start - removedFirst);
				newEnd = Math.max(newStart, end - totalRemoved);
			} else {
				modified = lines.map((l) => `  ${l}`);
				newStart = start + 2;
				newEnd = end + lines.length * 2;
			}
			textarea.setRangeText(modified.join("\n"), lineStart, lineEnd, "select");
			textarea.setSelectionRange(newStart, newEnd);
			onCodeChange();
		} else if (e.shiftKey) {
			const lineStart = val.lastIndexOf("\n", start - 1) + 1;
			const count =
				val.slice(lineStart, start).match(/^ {1,2}/)?.[0].length ?? 0;
			if (count) {
				textarea.setRangeText("", lineStart, lineStart + count, "end");
				textarea.setSelectionRange(
					Math.max(lineStart, start - count),
					Math.max(lineStart, start - count),
				);
				onCodeChange();
			}
		} else {
			insertTextPreservingUndo(textarea, "  ", start, end);
			if (!document.queryCommandSupported?.("insertText")) onCodeChange();
		}
		return;
	}

	if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
		e.preventDefault();
		void executeRunnerBlock(runner);
		return;
	}

	if (e.key === "Enter") {
		const extraIndent =
			lang.includes("python") || lang.includes("py") ? "    " : "  ";
		if (
			start === end &&
			start > 0 &&
			((val[start - 1] === "{" && val[start] === "}") ||
				(val[start - 1] === "[" && val[start] === "]") ||
				(val[start - 1] === "(" && val[start] === ")"))
		) {
			e.preventDefault();
			const lineStart = val.lastIndexOf("\n", start - 1) + 1;
			const baseIndent =
				val.slice(lineStart, start).match(/^[ \t]*/)?.[0] ?? "";
			const innerIndent = baseIndent + extraIndent;
			const replacement = `\n${innerIndent}\n${baseIndent}`;
			insertTextPreservingUndo(textarea, replacement, start, end);
			const targetPos = start + 1 + innerIndent.length;
			textarea.setSelectionRange(targetPos, targetPos);
			onCodeChange();
			return;
		}

		const lineStart = val.lastIndexOf("\n", start - 1) + 1;
		const currentLine = val.slice(lineStart, start);
		let indent = currentLine.match(/^[ \t]*/)?.[0] ?? "";
		const trimmed = currentLine.trimEnd();
		if (
			trimmed.endsWith("{") ||
			trimmed.endsWith(":") ||
			trimmed.endsWith("[") ||
			trimmed.endsWith("(")
		) {
			indent += extraIndent;
		}
		if (indent.length > 0) {
			e.preventDefault();
			insertTextPreservingUndo(textarea, `\n${indent}`, start, end);
			onCodeChange();
			return;
		}
	}

	const pairs: Record<string, string> = {
		"(": ")",
		"[": "]",
		"{": "}",
		'"': '"',
		"'": "'",
		"`": "`",
	};
	const closingToOpening: Record<string, string> = {
		")": "(",
		"]": "[",
		"}": "{",
	};

	if ((pairs[e.key] || closingToOpening[e.key]) && start !== end) {
		e.preventDefault();
		const openChar = closingToOpening[e.key] || e.key;
		const closeChar = pairs[openChar];
		const wrapped = `${openChar}${val.slice(start, end)}${closeChar}`;
		insertTextPreservingUndo(textarea, wrapped, start, end, "select");
		textarea.setSelectionRange(start + 1, end + 1);
		onCodeChange();
		return;
	}

	if ((e.key === "(" || e.key === "[" || e.key === "{") && start === end) {
		e.preventDefault();
		insertTextPreservingUndo(textarea, e.key + pairs[e.key], start, end);
		textarea.setSelectionRange(start + 1, start + 1);
		onCodeChange();
		return;
	}

	if ((e.key === '"' || e.key === "'" || e.key === "`") && start === end) {
		const prevChar = start > 0 ? val[start - 1] : "";
		const nextChar = start < val.length ? val[start] : "";
		if (
			!isInsideStringOrComment(val, start, lang) &&
			!/\w/.test(prevChar) &&
			!/\w/.test(nextChar)
		) {
			e.preventDefault();
			insertTextPreservingUndo(textarea, e.key + e.key, start, end);
			textarea.setSelectionRange(start + 1, start + 1);
			onCodeChange();
			return;
		}
	}

	if (e.key === "Backspace" && start === end && start > 0) {
		const prev = val[start - 1];
		const next = val[start];
		if (pairs[prev] === next) {
			e.preventDefault();
			textarea.setRangeText("", start - 1, start + 1, "end");
			textarea.setSelectionRange(start - 1, start - 1);
			onCodeChange();
		}
	}
}

export function bkInitCodeRunners(): void {
	cleanupDetachedRunners();
	const runners = document.querySelectorAll<RunnerEl>(".bk-code-runner");

	runners.forEach((runner) => {
		const textarea =
			runner.querySelector<RunnerTextAreaEl>(".bk-runner-editor");
		const highlightPre = runner.querySelector<HTMLElement>(
			".bk-runner-highlight",
		);
		const linesEl = runner.querySelector<HTMLElement>(".bk-runner-lines");
		const runBtn = runner.querySelector<HTMLButtonElement>(".bk-run-btn");
		const statusEl = runner.querySelector<HTMLElement>(".bk-runner-status");

		if (!textarea) return;

		updateLineNumbers(runner, textarea.value);
		autoSizeEditor(runner, textarea);
		syncScroll(textarea, highlightPre, linesEl);

		const invalidateCompiled = () => {
			if (runner.__bk_binary_ready && runBtn) {
				delete runner.__bk_binary_ready;
				delete runner.__bk_compiled_cache;
				resetRunButtonLabel(runBtn, runner);
				if (statusEl) {
					statusEl.textContent = "Source modified";
					statusEl.className = "bk-runner-status";
				}
			}
		};

		if (!runner.__bk_cm_view && typeof window !== "undefined") {
			const win = window as RunnerWindow;
			const mountCodeMirror = (factory: CodeMirrorFactory | null) => {
				if (!factory || runner.__bk_cm_view || !runner.isConnected) return;
				try {
					runner.__bk_cm_view = factory(
						runner,
						textarea,
						invalidateCompiled,
						() => void executeRunnerBlock(runner),
					);
					mountedRunners.add(runner);
				} catch (err) {
					console.warn(
						"[mr-md] CodeMirror initialization failed, fallback to native editor:",
						err,
					);
				}
			};
			if (typeof win.__bkCreateCodeMirrorEditor === "function") {
				mountCodeMirror(win.__bkCreateCodeMirrorEditor);
			} else {
				void loadCodeMirrorEditor().then(mountCodeMirror);
			}
		}

		if (!textarea.__bk_runner_wired) {
			textarea.__bk_runner_wired = true;
			let rafId: number | null = null;

			const onCodeChange = () => {
				invalidateCompiled();
				if (rafId !== null) return;
				rafId = requestAnimationFrame(() => {
					rafId = null;
					updateLineNumbers(runner, textarea.value);
					updateHighlight(runner, textarea.value);
					autoSizeEditor(runner, textarea);
					syncScroll(textarea, highlightPre, linesEl);
				});
			};

			if (!textarea.__bk_autocomplete) {
				const autocomplete = new BkAutocomplete(textarea, runner, onCodeChange);
				textarea.__bk_autocomplete = autocomplete;
				activeAutocompletes.add({ textarea, autocomplete });
			}

			textarea.addEventListener("input", () => {
				onCodeChange();
				textarea.__bk_autocomplete?.handleInput();
			});
			textarea.addEventListener(
				"scroll",
				() => {
					syncScroll(textarea, highlightPre, linesEl);
					if (textarea.__bk_autocomplete?.isOpen) {
						textarea.__bk_autocomplete.handleInput();
					}
				},
				{ passive: true },
			);
			textarea.addEventListener("click", () => {
				if (textarea.__bk_autocomplete?.isOpen)
					textarea.__bk_autocomplete.close();
			});
			textarea.addEventListener("blur", () => {
				setTimeout(() => {
					if (textarea.__bk_autocomplete?.isOpen)
						textarea.__bk_autocomplete.close();
				}, 150);
			});
			textarea.addEventListener("keydown", (e: KeyboardEvent) => {
				const ac = textarea.__bk_autocomplete;
				handleFallbackKeydown(
					e,
					textarea,
					runner,
					ac instanceof BkAutocomplete ? ac : undefined,
					onCodeChange,
				);
			});
		}

		if (
			runner.getAttribute("data-autorun") === "true" &&
			!runner.__bk_autorun_done
		) {
			runner.__bk_autorun_done = true;
			void executeRunnerBlock(runner);
		}
	});

	const win = typeof window !== "undefined" ? (window as RunnerWindow) : null;
	if (win && !win.__bk_runners_resize_wired) {
		win.__bk_runners_resize_wired = true;
		const onViewportChange = () => {
			document
				.querySelectorAll<RunnerEl>(".bk-code-runner")
				.forEach((runner) => {
					const textarea =
						runner.querySelector<HTMLTextAreaElement>(".bk-runner-editor");
					if (textarea) autoSizeEditor(runner, textarea);
					runner.__bk_cm_view?.requestMeasure();
				});
		};
		window.addEventListener("resize", onViewportChange, { passive: true });
		window.visualViewport?.addEventListener("resize", onViewportChange, {
			passive: true,
		});
	}
}

export function bkWireCodeRunners(): void {
	document.addEventListener("click", async (e: MouseEvent) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;

		if (bkIsPhone() && target.closest(".bk-code-runner")) {
			const figure = target.closest(".bk-object");
			if (figure?.classList.contains("bk-object--maximized")) {
				figure.classList.remove("bk-object--maximized", "bk-object--expanded");
			}
		}

		const runBtn = target.closest<HTMLButtonElement>(".bk-run-btn");
		if (runBtn) {
			const runner = runBtn.closest<RunnerEl>(".bk-code-runner");
			if (runner) {
				e.stopPropagation();
				void executeRunnerBlock(runner);
				return;
			}
		}

		const hintBtn = target.closest<HTMLButtonElement>(".bk-hint-btn");
		if (hintBtn) {
			const runner = hintBtn.closest<HTMLElement>(".bk-code-runner");
			if (runner) {
				e.stopPropagation();
				const hintEl = runner.querySelector<HTMLElement>(".bk-runner-hint");
				if (hintEl) {
					const isHidden = hintEl.style.display === "none";
					hintEl.style.display = isHidden ? "block" : "none";
					hintBtn.classList.toggle("active", isHidden);
				}
				return;
			}
		}

		const resetBtn = target.closest<HTMLButtonElement>(".bk-reset-btn");
		if (resetBtn) {
			const runner = resetBtn.closest<RunnerEl>(".bk-code-runner");
			if (runner) {
				e.stopPropagation();
				const textarea =
					runner.querySelector<RunnerTextAreaEl>(".bk-runner-editor");
				const highlightPre = runner.querySelector<HTMLElement>(
					".bk-runner-highlight",
				);
				const linesEl = runner.querySelector<HTMLElement>(".bk-runner-lines");
				const initialCode = runner.getAttribute("data-initial-code") || "";
				if (runner.__bk_cm_view) {
					runner.__bk_cm_view.dispatch({
						changes: {
							from: 0,
							to: runner.__bk_cm_view.state.doc.length,
							insert: initialCode,
						},
					});
				}
				if (textarea) {
					textarea.value = initialCode;
					textarea.__bk_autocomplete?.close?.();
					delete runner.__bk_binary_ready;
					delete runner.__bk_compiled_cache;
					const currentRunBtn =
						runner.querySelector<HTMLButtonElement>(".bk-run-btn");
					if (currentRunBtn) resetRunButtonLabel(currentRunBtn, runner);
					updateLineNumbers(runner, initialCode);
					updateHighlight(runner, initialCode);
					autoSizeEditor(runner, textarea);
					syncScroll(textarea, highlightPre, linesEl);
				}
				return;
			}
		}

		const clearBtn = target.closest<HTMLButtonElement>(".bk-clear-btn");
		if (clearBtn) {
			const runner = clearBtn.closest<HTMLElement>(".bk-code-runner");
			if (runner) {
				e.stopPropagation();
				const logsEl = runner.querySelector(".bk-runner-logs");
				if (logsEl) logsEl.innerHTML = "";
				const statusEl = runner.querySelector(".bk-runner-status");
				if (statusEl) statusEl.textContent = "";
				const durationEl = runner.querySelector(".bk-runner-duration");
				if (durationEl) durationEl.textContent = "";
				const outputEl = runner.querySelector<HTMLElement>(".bk-runner-output");
				if (outputEl) outputEl.style.display = "none";
				return;
			}
		}

		const copyBtn = target.closest<HTMLButtonElement>(
			".bk-runner-header .bk-copy-btn",
		);
		if (copyBtn) {
			const runner = copyBtn.closest<RunnerEl>(".bk-code-runner");
			if (runner) {
				e.stopPropagation();
				const textarea =
					runner.querySelector<HTMLTextAreaElement>(".bk-runner-editor");
				const codeToCopy = runner.__bk_cm_view
					? runner.__bk_cm_view.state.doc.toString()
					: textarea?.value || "";
				if (codeToCopy) {
					try {
						await navigator.clipboard.writeText(codeToCopy);
						copyBtn.classList.add("copied");
						setTimeout(() => copyBtn.classList.remove("copied"), 1500);
					} catch {}
				}
			}
		}
	});
}
