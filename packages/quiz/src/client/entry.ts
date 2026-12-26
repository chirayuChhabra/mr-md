import { bkWireQuizzes } from "./quiz.js";

interface QuizWindow extends Window {
	__bk_quiz_ext_wired?: boolean;
	MrMarkdown?: {
		registerExtension?: (name: string, lifecycle: object) => void;
	};
}

function wireOnce(): void {
	const win = window as QuizWindow;
	if (win.__bk_quiz_ext_wired) return;
	win.__bk_quiz_ext_wired = true;
	bkWireQuizzes();
	win.MrMarkdown?.registerExtension?.("@mr-md/quiz", {});
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", wireOnce);
} else {
	wireOnce();
}
