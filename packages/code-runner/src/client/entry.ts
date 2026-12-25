// @ts-nocheck
import { bkInitCodeRunners, bkWireCodeRunners } from "./runner.js";

function wireOnce() {
	if (window.__bk_code_runner_wired) return;
	window.__bk_code_runner_wired = true;
	bkWireCodeRunners();
}

function init() {
	wireOnce();
	bkInitCodeRunners();
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", init);
} else {
	init();
}

window.addEventListener("bk-page-loaded", () => {
	bkInitCodeRunners();
});
