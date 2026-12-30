import { useMrmd } from "mr-md/kit/client";
import { bkInitCodeRunners, bkWireCodeRunners } from "./runner.js";

interface CodeRunnerWindow extends Window {
	__bk_code_runner_wired?: boolean;
}

function wireOnce(): void {
	const win = window as CodeRunnerWindow;
	if (win.__bk_code_runner_wired) return;
	win.__bk_code_runner_wired = true;
	bkWireCodeRunners();
	useMrmd().on("navigate", () => bkInitCodeRunners());
}

function init(): void {
	wireOnce();
	bkInitCodeRunners();
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", init);
} else {
	init();
}
