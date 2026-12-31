import {
	defineBlock,
	defineExtension,
	type ExtensionBlock,
	type ExtensionBlockRenderResult,
	type ExtensionEmbedInput,
	type ExtensionLessonBadge,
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

type AnyBlock = {
	type: string;
	name?: string;
	columns?: Array<{ blocks?: AnyBlock[] }>;
	blocks?: AnyBlock[];
};

function handleQuizEmbed(embed: ExtensionEmbedInput): ExtensionBlock | null {
	const src = embed.src.trim();
	if (!src || /^(?:https?:|data:|\/\/)/i.test(src)) return null;
	return {
		type: "extension",
		name: "quiz",
		props: {
			src: embed.src,
			...(embed.alt ? { label: embed.alt } : {}),
			...(embed.title ? { caption: embed.title } : {}),
		},
		body: "",
		src: embed.src,
		...(embed.location ? { location: embed.location } : {}),
	};
}

function countQuizBlocks(blocks: readonly AnyBlock[] | undefined): number {
	if (!Array.isArray(blocks)) return 0;
	let count = 0;
	for (const block of blocks) {
		if (
			(block.type === "extension" && block.name === "quiz") ||
			block.type === "quiz"
		) {
			count++;
			continue;
		}
		if (Array.isArray(block.columns)) {
			for (const col of block.columns) {
				count += countQuizBlocks(col.blocks);
			}
		}
		if (Array.isArray(block.blocks)) {
			count += countQuizBlocks(block.blocks);
		}
	}
	return count;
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
	const defaultSettings = quizSettingsSchema.parse(rawSettings ?? {});
	return defineExtension({
		name: "@mr-md/quiz",
		permissions: ["parse", "blocks", "ast", "assets", "scripts", "rawHtml"],
		settings: quizSettingsSchema,
		styles: ["./dist/styles/quiz.css"],
		clientEntry: "./dist/client.bundle.js",
		embeds: {
			".quiz.md": handleQuizEmbed,
			".json": handleQuizEmbed,
		},
		lessonBadges(lesson): ExtensionLessonBadge[] {
			const count = countQuizBlocks(lesson.blocks as unknown as AnyBlock[]);
			if (count <= 0) return [];
			return [
				{
					id: "quiz",
					count,
					label: `${count} Quiz${count > 1 ? "zes" : ""}`,
					summaryLabel: "Quiz",
					pluralLabel: "Quizzes",
					title: `${count} quiz${count > 1 ? "zes" : ""}`,
					minutes: count * 2,
				},
			];
		},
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
