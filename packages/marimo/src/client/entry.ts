import { registerExtension, useMrmd } from "mr-md/kit/client";
import {
	bkInitMarimoIslands,
	bkPrepareMarimoForSwap,
	bkWireMarimoIslands,
} from "./marimo.js";
import { patchMainPreservingMarimoFrames } from "./patch.js";

interface MarimoWindow extends Window {
	__bk_marimo_ext_wired?: boolean;
}

function wireOnce(): void {
	const win = window as MarimoWindow;
	if (win.__bk_marimo_ext_wired) return;
	win.__bk_marimo_ext_wired = true;
	bkWireMarimoIslands();
	registerExtension("@mr-md/marimo", {
		async beforeSwap(nextDocument, reason) {
			if (reason === "reload" || !nextDocument.querySelector("marimo-island")) {
				await bkPrepareMarimoForSwap();
			}
		},
		patchDocument(targetMain, sourceMain) {
			return patchMainPreservingMarimoFrames(targetMain, sourceMain);
		},
	});
	useMrmd().on("navigate", () => bkInitMarimoIslands());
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
