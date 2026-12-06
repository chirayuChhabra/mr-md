import { createCodeMirrorEditor } from "./cm-editor.js";

declare global {
	interface Window {
		__bkCreateCodeMirrorEditor?: typeof createCodeMirrorEditor;
	}
}

window.__bkCreateCodeMirrorEditor = createCodeMirrorEditor;
