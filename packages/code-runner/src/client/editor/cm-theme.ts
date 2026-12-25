import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

export const mrMdHighlightStyle = HighlightStyle.define([
	{
		tag: tags.keyword,
		color: "var(--code-keyword, #c084fc)",
		fontWeight: "600",
	},
	{
		tag: [tags.string, tags.special(tags.string)],
		color: "var(--code-string, #a7f3d0)",
	},
	{
		tag: tags.number,
		color: "var(--code-number, #fde047)",
	},
	{
		tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
		color: "var(--code-function, #60a5fa)",
	},
	{
		tag: [tags.lineComment, tags.blockComment],
		color: "var(--code-secondary, #52525b)",
		fontStyle: "italic",
	},
	{
		tag: tags.operator,
		color: "var(--code-operator, #f472b6)",
	},
	{
		tag: tags.propertyName,
		color: "var(--code-property, #38bdf8)",
	},
	{
		tag: tags.variableName,
		color: "var(--ink, #f0f0f0)",
	},
	{
		tag: tags.typeName,
		color: "var(--code-class, #34d399)",
	},
	{
		tag: tags.definition(tags.variableName),
		color: "var(--ink, #f0f0f0)",
	},
	{
		tag: tags.punctuation,
		color: "var(--code-secondary, #52525b)",
	},
]);

export const mrMdEditorTheme = EditorView.theme({
	"&": {
		backgroundColor: "transparent",
		color: "var(--ink, #f0f0f0)",
		fontFamily: "var(--font-mono, monospace)",
		fontSize: "13.5px",
		lineHeight: "1.6",
		height: "auto",
		maxHeight: "480px",
		width: "100%",
	},
	".cm-scroller": {
		overflow: "auto",
		fontFamily: "inherit",
		lineHeight: "inherit",
		padding: "16px 0",
	},
	".cm-content": {
		caretColor: "var(--ink, #f0f0f0)",
		padding: "0 16px 0 6px",
		fontFamily: "inherit",
		lineHeight: "inherit",
	},
	"&.cm-focused": {
		outline: "none",
	},
	".cm-gutters": {
		backgroundColor: "transparent",
		color: "var(--code-secondary, #52525b)",
		border: "none",
		fontFamily: "inherit",
		fontSize: "13.5px",
		lineHeight: "1.6",
		padding: "0 8px 0 0",
		minWidth: "44px",
		userSelect: "none",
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
			height: "21.6px !important",
			minHeight: "21.6px !important",
			lineHeight: "21.6px !important",
			marginTop: "0 !important",
			boxSizing: "border-box",
			textAlign: "right",
			paddingRight: "8px",
			fontFamily: "inherit",
		},
	".cm-line": {
		lineHeight: "21.6px !important",
		minHeight: "21.6px !important",
		boxSizing: "border-box",
		fontFamily: "inherit",
	},
	".cm-activeLineGutter": {
		color: "var(--ink, #f0f0f0)",
		backgroundColor: "transparent",
		opacity: "1",
	},
	".cm-activeLine": {
		backgroundColor: "transparent",
	},
	".cm-selectionBackground, ::selection": {
		backgroundColor:
			"color-mix(in srgb, var(--accent) 35%, transparent) !important",
	},
	"@media (pointer: coarse)": {
		"&": {
			fontSize: "16px",
			lineHeight: "1.5",
		},
		".cm-content": {
			fontSize: "16px",
			lineHeight: "1.5",
		},
		".cm-gutters": {
			fontSize: "16px",
			lineHeight: "1.5",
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
	"@media (max-width: 767px), ((max-height: 500px) and (pointer: coarse))": {
		"&": {
			maxHeight: "340px",
		},
		".cm-scroller": {
			padding: "10px 0",
		},
	},
});
