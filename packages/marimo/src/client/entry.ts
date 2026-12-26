import {
	bkInitMarimoIslands,
	bkPrepareMarimoForSwap,
	bkWireMarimoIslands,
} from "./marimo.js";
import { patchMainPreservingMarimoFrames } from "./patch.js";

interface MarimoWindow extends Window {
	__bk_marimo_ext_wired?: boolean;
	MrMarkdown?: {
		registerExtension?: (
			name: string,
			lifecycle: {
				beforeSwap?: (
					nextDocument: Document,
					reason: "navigation" | "reload",
				) => void | Promise<void>;
				patchDocument?: (
					targetMain: HTMLElement,
					sourceMain: HTMLElement,
					nextDocument: Document,
				) => boolean;
			},
		) => void;
	};
}

function wireOnce(): void {
	const win = window as MarimoWindow;
	if (win.__bk_marimo_ext_wired) return;
	win.__bk_marimo_ext_wired = true;
	bkWireMarimoIslands();
	win.MrMarkdown?.registerExtension?.("@mr-md/marimo", {
		async beforeSwap(nextDocument, reason) {
			if (reason === "reload" || !nextDocument.querySelector("marimo-island")) {
				await bkPrepareMarimoForSwap();
			}
		},
		patchDocument(targetMain, sourceMain) {
			return patchMainPreservingMarimoFrames(targetMain, sourceMain);
		},
	});
}

function init(): void {
	wireOnce();
	bkInitMarimoIslands();
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", init);
} else {
	init();
}

window.addEventListener("bk-page-loaded", () => {
	wireOnce();
	bkInitMarimoIslands();
});
