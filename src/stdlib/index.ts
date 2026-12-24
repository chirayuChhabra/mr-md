import { defineExtension, type MrmdExtension } from "../extensions/types.js";
import { renderAnimation } from "../renderer/blocks/animation.js";
import { renderCallout } from "../renderer/blocks/callout.js";
import { renderColumns } from "../renderer/blocks/columns.js";
import { renderHeading } from "../renderer/blocks/heading.js";
import { renderImage } from "../renderer/blocks/image.js";
import { renderMarkdown } from "../renderer/blocks/markdown.js";
import { renderMedia } from "../renderer/blocks/media.js";
import { renderQuiz } from "../renderer/blocks/quiz.js";
import { renderSection } from "../renderer/blocks/section.js";
import { renderSimulation } from "../renderer/blocks/simulation.js";
import { renderSteps } from "../renderer/blocks/steps.js";
import { renderWorld } from "../renderer/blocks/world.js";
import { renderYouTube } from "../renderer/blocks/youtube.js";
import type { Block } from "../types.js";

/**
 * Core standard library blocks shipped with every Mr. Markdown build:
 * markdown, headings, sections, callouts, images, media, YouTube, and columns.
 */
export const stdlibExtension: MrmdExtension = defineExtension({
	name: "@mr-md/stdlib",
	blocks: {
		heading: {
			render: (block, ctx) =>
				renderHeading(
					block as Extract<Block, { type: "heading" }>,
					ctx.index,
					ctx.options,
				),
		},
		markdown: {
			render: (block, ctx) =>
				renderMarkdown(
					block as Extract<Block, { type: "markdown" }>,
					ctx.index,
					ctx.options,
					undefined,
					ctx.lesson,
				),
		},
		section: {
			render: (block, ctx) =>
				renderSection(
					block as Extract<Block, { type: "section" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
		important: {
			render: (block, ctx) =>
				renderCallout(
					block as Extract<Block, { type: "important" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
		warning: {
			render: (block, ctx) =>
				renderCallout(
					block as Extract<Block, { type: "warning" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
		tip: {
			render: (block, ctx) =>
				renderCallout(
					block as Extract<Block, { type: "tip" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
		note: {
			render: (block, ctx) =>
				renderCallout(
					block as Extract<Block, { type: "note" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
		caution: {
			render: (block, ctx) =>
				renderCallout(
					block as Extract<Block, { type: "caution" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
		image: {
			render: (block, ctx) =>
				renderImage(
					block as Extract<Block, { type: "image" }>,
					ctx.index,
					ctx.options,
				),
		},
		media: {
			render: (block, ctx) =>
				renderMedia(
					block as Extract<Block, { type: "media" }>,
					ctx.index,
					ctx.options,
				),
		},
		youtube: {
			render: (block, ctx) =>
				renderYouTube(
					block as Extract<Block, { type: "youtube" }>,
					ctx.index,
					ctx.options,
				),
		},
		columns: {
			render: (block, ctx) =>
				renderColumns(
					block as Extract<Block, { type: "columns" }>,
					ctx.index,
					ctx.options,
					ctx.lesson,
				),
		},
	},
});

/**
 * Built-in interactive extensions (quiz, steps, simulation, world, animation).
 * Implemented on top of the public extension contract.
 */
export const quizExtension: MrmdExtension = defineExtension({
	name: "@mr-md/ext-quiz",
	blocks: {
		quiz: {
			render: (block, ctx) =>
				renderQuiz(
					block as Extract<Block, { type: "quiz" }>,
					ctx.index,
					ctx.options,
				),
		},
	},
});

export const simulationExtension: MrmdExtension = defineExtension({
	name: "@mr-md/ext-simulation",
	blocks: {
		simulation: {
			render: (block, ctx) =>
				renderSimulation(
					block as Extract<Block, { type: "simulation" }>,
					ctx.index,
					ctx.options,
				),
		},
		world: {
			render: (block, ctx) =>
				renderWorld(
					block as Extract<Block, { type: "world" }>,
					ctx.index,
					ctx.options,
				),
		},
		animation: {
			render: (block, ctx) =>
				renderAnimation(
					block as Extract<Block, { type: "animation" }>,
					ctx.index,
					ctx.options,
				),
		},
		steps: {
			render: (block, ctx) =>
				renderSteps(
					block as Extract<Block, { type: "steps" }>,
					ctx.index,
					ctx.options,
				),
		},
	},
});

export const defaultExtensions: MrmdExtension[] = [
	stdlibExtension,
	quizExtension,
	simulationExtension,
];
