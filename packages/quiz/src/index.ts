import {
	defineBlock,
	defineExtension,
	type ExtensionBlockRenderResult,
	type MrmdExtension,
} from "mr-md/kit";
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

export type QuizExtension = MrmdExtension<QuizExtensionSettings>;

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
	const defaultSettings = quizSettingsSchema.parse(rawSettings ?? {});
	return defineExtension({
		name: "@mr-md/quiz",
		permissions: ["blocks", "assets", "scripts", "rawHtml"],
		settings: quizSettingsSchema,
		styles: ["./dist/styles/quiz.css"],
		clientEntry: "./dist/client.bundle.js",
		blocks: {
			quiz: defineBlock({
				render(block, ctx) {
					const settings: QuizExtensionSettings = {
						...defaultSettings,
						...(ctx.settings as QuizExtensionSettings | undefined),
					};
					return renderQuiz(block, ctx.index, ctx.options, {
						renderMarkdown: ctx.renderMarkdown,
						settings,
					}) as ExtensionBlockRenderResult;
				},
			}),
		},
	});
}

export default quizExtension;
