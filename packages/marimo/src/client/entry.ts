import { setupExtension } from "mr-md/kit/client";
import {
	bkInitMarimoIslands,
	bkPrepareMarimoForSwap,
	bkWireMarimoIslands,
} from "./marimo.js";
import { patchMainPreservingMarimoFrames } from "./patch.js";

setupExtension("@mr-md/marimo", {
	boot: () => bkWireMarimoIslands(),
	lifecycle: {
		async beforeSwap(nextDocument, reason) {
			if (reason === "reload" || !nextDocument.querySelector("marimo-island")) {
				await bkPrepareMarimoForSwap();
			}
		},
		patchDocument(targetMain, sourceMain) {
			return patchMainPreservingMarimoFrames(targetMain, sourceMain);
		},
	},
	init: () => bkInitMarimoIslands(),
});
