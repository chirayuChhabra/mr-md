import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
	defaultKeymap,
	history,
	historyKeymap,
	indentWithTab,
	toggleComment,
} from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
	EditorView,
	highlightActiveLineGutter,
	keymap,
	lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";

function isPhoneDevice(): boolean {
	if (typeof window === "undefined") return false;
	return window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
}

const mrMdHighlightStyle = HighlightStyle.define([
	{ tag: tags.keyword, color: "var(--syn-keyword, #c678dd)" },
	{ tag: tags.operator, color: "var(--syn-operator, #56b6c2)" },
	{ tag: tags.string, color: "var(--syn-string, #98c379)" },
	{ tag: tags.number, color: "var(--syn-number, #d19a66)" },
	{ tag: tags.comment, color: "var(--syn-comment, #7f848e)", fontStyle: "italic" },
	{ tag: tags.function(tags.variableName), color: "var(--syn-function, #61afef)" },
	{ tag: tags.className, color: "var(--syn-type, #e5c07b)" },
	{ tag: tags.bool, color: "var(--syn-number, #d19a66)" },
]);

const mrMdMarimoEditorTheme = EditorView.theme({
	"&": {
		backgroundColor: "transparent",
		color: "var(--text-code, var(--ink, #f0f0f0))",
		fontFamily: "var(--font-mono, monospace)",
		fontSize: "13px",
		lineHeight: "21px",
		height: "auto",
		width: "100%",
	},
	".cm-scroller": {
		overflow: "auto",
		fontFamily: "inherit",
		lineHeight: "inherit",
		padding: "10px 0",
	},
	".cm-content": {
		caretColor: "var(--ink, #f0f0f0)",
		padding: "0 16px 0 4px",
		fontFamily: "inherit",
		lineHeight: "inherit",
		minHeight: "21px",
	},
	"&.cm-focused": {
		outline: "none",
	},
	".cm-gutters": {
		backgroundColor: "transparent",
		color: "var(--muted, #71717a)",
		border: "none",
		fontFamily: "inherit",
		fontSize: "13px",
		lineHeight: "21px",
		padding: "0 0.75em 0 0",
		minWidth: "3.25em",
		userSelect: "none",
		opacity: "0.65",
	},
	".cm-gutterElement[style*='hidden'], .cm-gutterElement[style*='visibility: hidden']":
		{
			height: "0 !important",
			minHeight: "0 !important",
			lineHeight: "0 !important",
			overflow: "hidden !important",
			margin: "0 !important",
			padding: "0 !important",
		},
	".cm-gutterElement:not([style*='hidden']):not([style*='visibility: hidden'])":
		{
			height: "21px !important",
			minHeight: "21px !important",
			lineHeight: "21px !important",
			marginTop: "0 !important",
			boxSizing: "border-box",
			textAlign: "right",
			paddingRight: "0.25em",
			fontFamily: "inherit",
			fontVariantNumeric: "tabular-nums",
		},
	".cm-line": {
		lineHeight: "21px !important",
		minHeight: "21px !important",
		boxSizing: "border-box",
		fontFamily: "inherit",
	},
	".cm-activeLineGutter": {
		color: "var(--ink, #f0f0f0)",
		backgroundColor: "transparent",
		opacity: "1",
	},
	".cm-activeLine": {
		backgroundColor: "color-mix(in srgb, var(--ink) 3%, transparent)",
	},
	".cm-selectionBackground, ::selection": {
		backgroundColor:
			"color-mix(in srgb, var(--accent) 35%, transparent) !important",
	},
	"@media (pointer: coarse)": {
		"&": {
			fontSize: "16px",
			lineHeight: "24px",
		},
		".cm-content": {
			fontSize: "16px",
			lineHeight: "24px",
		},
		".cm-gutters": {
			fontSize: "16px",
			lineHeight: "24px",
		},
		".cm-gutterElement:not([style*='hidden']):not([style*='visibility: hidden'])":
			{
				height: "24px !important",
				minHeight: "24px !important",
				lineHeight: "24px !important",
			},
		".cm-line": {
			lineHeight: "24px !important",
			minHeight: "24px !important",
		},
	},
});

export interface MarimoCellEditorOptions {
	parent: HTMLElement;
	initialCode: string;
	readOnly?: boolean;
	onChange: (code: string) => void;
	onRun: (advance: boolean) => void;
	onFocus?: () => void;
}

export function createMarimoCellEditor(
	options: MarimoCellEditorOptions,
): EditorView {
	const extensions = [
		...(isPhoneDevice() ? [EditorView.lineWrapping] : []),
		mrMdMarimoEditorTheme,
		syntaxHighlighting(mrMdHighlightStyle),
		lineNumbers(),
		highlightActiveLineGutter(),
		history(),
		closeBrackets(),
		python(),
		EditorView.updateListener.of((update) => {
			if (update.docChanged) {
				options.onChange(update.state.doc.toString());
			}
			if (update.focusChanged && update.view.hasFocus) {
				options.onFocus?.();
			}
		}),
		keymap.of([
			{
				key: "Mod-Enter",
				run: () => {
					options.onRun(false);
					return true;
				},
			},
			{
				key: "Shift-Enter",
				run: () => {
					options.onRun(true);
					return true;
				},
			},
			{
				key: "Mod-/",
				run: toggleComment,
			},
			...closeBracketsKeymap,
			...defaultKeymap,
			...historyKeymap,
			indentWithTab,
		]),
	];

	if (options.readOnly) {
		extensions.push(EditorState.readOnly.of(true));
		extensions.push(EditorView.editable.of(false));
	}

	return new EditorView({
		state: EditorState.create({
			doc: options.initialCode,
			extensions,
		}),
		parent: options.parent,
	});
}
