import {
	autocompletion,
	closeBrackets,
	closeBracketsKeymap,
} from "@codemirror/autocomplete";
import {
	defaultKeymap,
	history,
	historyKeymap,
	indentWithTab,
	toggleComment,
} from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
	EditorView,
	highlightActiveLineGutter,
	keymap,
	lineNumbers,
} from "@codemirror/view";
import { bkIsPhone } from "../device.js";
import { createMrMdCompleter } from "./cm-completer.js";
import { mrMdEditorTheme, mrMdHighlightStyle } from "./cm-theme.js";
import { resolveEditorLangGroup } from "./language-dicts.js";

export const isPhoneDevice = bkIsPhone;

export function isTouchDevice(): boolean {
	if (typeof window === "undefined" || !window.matchMedia) return false;
	return window.matchMedia("(pointer: coarse), (hover: none)").matches;
}

export function createCodeMirrorEditor(
	runner: HTMLElement,
	textarea: HTMLTextAreaElement,
	onCodeChange: () => void,
	onRunShortcut: () => void,
): EditorView {
	const initialCode = textarea.value;
	const lang = (runner.getAttribute("data-lang") || "javascript").toLowerCase();
	const isEditable = runner.getAttribute("data-editable") !== "false";

	const extensions = [
		...(isPhoneDevice() ? [EditorView.lineWrapping] : []),
		mrMdEditorTheme,
		syntaxHighlighting(mrMdHighlightStyle),
		...(isPhoneDevice() ? [] : [lineNumbers(), highlightActiveLineGutter()]),
		history(),
		closeBrackets(),
		autocompletion({
			override: [createMrMdCompleter(lang)],
			defaultKeymap: true,
		}),
		EditorView.updateListener.of((update) => {
			if (update.docChanged) {
				textarea.value = update.state.doc.toString();
				onCodeChange();
			}
		}),
		keymap.of([
			{
				key: "Mod-Enter",
				run: () => {
					onRunShortcut();
					return true;
				},
			},
			{ key: "Mod-/", run: toggleComment },
			...closeBracketsKeymap,
			...defaultKeymap,
			...historyKeymap,
			indentWithTab,
		]),
	];

	if (!isEditable) {
		extensions.push(EditorState.readOnly.of(true));
		extensions.push(EditorView.editable.of(false));
	}

	const group = resolveEditorLangGroup(lang);
	if (group === "javascript") {
		extensions.push(javascript({ typescript: lang.includes("ts") }));
	} else if (group === "python") {
		extensions.push(python());
	} else if (group === "cpp") {
		extensions.push(cpp());
	} else if (group === "rust") {
		extensions.push(rust());
	}

	const state = EditorState.create({ doc: initialCode, extensions });
	const wrapper =
		runner.querySelector(".bk-runner-editor-wrapper") ||
		textarea.parentElement ||
		runner;

	const view = new EditorView({ state, parent: wrapper });

	textarea.style.position = "absolute";
	textarea.style.top = "0";
	textarea.style.left = "0";
	textarea.style.width = "1px";
	textarea.style.height = "1px";
	textarea.style.opacity = "0";
	textarea.style.pointerEvents = "none";
	textarea.style.zIndex = "-1";

	const highlightPre = runner.querySelector<HTMLElement>(
		".bk-runner-highlight",
	);
	if (highlightPre) highlightPre.style.display = "none";
	const linesEl = runner.querySelector<HTMLElement>(".bk-runner-lines");
	if (linesEl) linesEl.style.display = "none";

	textarea.addEventListener("input", () => {
		const docText = view.state.doc.toString();
		if (docText !== textarea.value) {
			view.dispatch({
				changes: { from: 0, to: docText.length, insert: textarea.value },
			});
		}
	});

	if (typeof IntersectionObserver !== "undefined") {
		const observer = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				if (entry.isIntersecting) view.requestMeasure();
			}
		});
		observer.observe(runner);
		const origDestroy = view.destroy.bind(view);
		view.destroy = () => {
			observer.disconnect();
			origDestroy();
		};
	}

	return view;
}
