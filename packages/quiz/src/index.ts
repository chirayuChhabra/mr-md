import { parseQuizMarkdown } from "./parser.js";
import {
	type QuizBlockInput,
	type QuizNavItem,
	type QuizRenderContext,
	type QuizRenderOptions,
	renderQuiz,
} from "./render.js";
import {
	type QuizExtensionSettings,
	type QuizFile,
	type QuizQuestion,
	quizSettingsSchema,
} from "./schema.js";

export type {
	QuizBlockInput,
	QuizExtensionSettings,
	QuizFile,
	QuizNavItem,
	QuizQuestion,
	QuizRenderContext,
	QuizRenderOptions,
};
export { parseQuizMarkdown, quizSettingsSchema, renderQuiz };

export interface QuizExtension {
	readonly name: string;
	readonly apiVersion: 1;
	readonly permissions: readonly ("blocks" | "assets" | "scripts" | "rawHtml")[];
	styles: string[];
	clientEntry: string;
	blocks: {
		quiz: {
			render: (
				block: QuizBlockInput,
				ctx: {
					index: number;
					options: QuizRenderOptions;
					renderMarkdown: (markdown: string) => string;
				},
			) => { html: string; navItems?: QuizNavItem[] };
		};
	};
}

/**
 * Create the `@mr-md/quiz` Mr. Markdown extension.
 * Configure in `mrmd.config.json` under `extensions`:
 *   `"extensions": ["@mr-md/quiz"]`
 * or with options:
 *   `"extensions": [["@mr-md/quiz", { "retry": true, "explanations": true }]]`
 */
export function quizExtension(
	rawSettings: QuizExtensionSettings = {},
): QuizExtension {
	const settings = quizSettingsSchema.parse(rawSettings ?? {});
	return {
		name: "@mr-md/quiz",
		apiVersion: 1,
		permissions: ["blocks", "assets", "scripts", "rawHtml"],
		styles: ["./dist/styles/quiz.css"],
		clientEntry: "./dist/client.bundle.js",
		blocks: {
			quiz: {
				render(block, ctx) {
					return renderQuiz(block, ctx.index, ctx.options, {
						renderMarkdown: ctx.renderMarkdown,
						settings,
					});
				},
			},
		},
	};
}

export default quizExtension;
