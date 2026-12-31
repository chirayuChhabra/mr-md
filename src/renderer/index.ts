import { presentationOptions } from "../config.js";
import type { ExtensionRegistry } from "../extensions/registry.js";
import type { Diagnostic } from "../extensions/types.js";
import type { Block, BuildOptions, Chapter, Lesson } from "../types.js";
import { renderBlock, renderBlockAsync } from "./blocks/index.js";
import { renderChapter as renderChapterHtml } from "./chapter.js";
import { renderPage } from "./templates/page.js";
import type { NavItem } from "./utils.js";

const resolvedEmbedBlocks = new WeakMap<ExtensionRegistry, WeakSet<Block>>();

export async function resolveLessonEmbeds(
	lesson: Lesson,
	options: BuildOptions = {},
): Promise<Lesson> {
	const registry = options.extensionRegistry;
	if (!registry || !lesson.blocks.length) return lesson;

	let seen = resolvedEmbedBlocks.get(registry);
	if (!seen) {
		seen = new WeakSet<Block>();
		resolvedEmbedBlocks.set(registry, seen);
	}

	let changed = false;
	const nextBlocks: Block[] = [];
	const defaultLocation = lesson.sourceFile
		? { file: lesson.sourceFile }
		: undefined;

	for (const block of lesson.blocks) {
		if (
			block.type === "image" &&
			!seen.has(block) &&
			registry.hasEmbedHandler(block.src)
		) {
			seen.add(block);
			const matched = await registry.matchEmbed(
				{
					src: block.src,
					alt: block.caption,
					title: block.label,
					location: defaultLocation,
				},
				options,
				lesson,
			);
			if (matched) {
				seen.add(matched);
				nextBlocks.push(matched);
				changed = true;
				continue;
			}
		}
		nextBlocks.push(block);
	}

	return changed ? { ...lesson, blocks: nextBlocks } : lesson;
}

export interface RenderedLessonResult {
	html: string;
	text: string[];
	diagnostics: Diagnostic[];
}

export function render(lesson: Lesson, opts: BuildOptions = {}): string {
	const buildOptions = presentationOptions(opts, lesson.presentation);
	const navItems: NavItem[] = [];
	const headParts: string[] = [];
	const seenHeads = new Set<string>();
	const body = lesson.blocks.map((block, index) => {
		const result = renderBlock(block, index, buildOptions, undefined, lesson);
		if (result.navItems) navItems.push(...result.navItems);
		if (result.head) {
			const trimmedHead = result.head.trim();
			if (trimmedHead && !seenHeads.has(trimmedHead)) {
				seenHeads.add(trimmedHead);
				headParts.push(trimmedHead);
			}
		}
		return result.html;
	});
	const combinedHead = [buildOptions.head, ...headParts]
		.filter(Boolean)
		.join("\n");
	return renderPage(
		lesson,
		navItems,
		body.join("\n"),
		combinedHead ? { ...buildOptions, head: combinedHead } : buildOptions,
	);
}

export async function renderLessonDetailed(
	lesson: Lesson,
	opts: BuildOptions = {},
): Promise<RenderedLessonResult> {
	const diagnostics: Diagnostic[] = opts.diagnostics ?? [];
	const buildOptions = presentationOptions(
		{ ...opts, diagnostics },
		lesson.presentation,
	);
	const resolvedLesson = await resolveLessonEmbeds(lesson, buildOptions);
	const navItems: NavItem[] = [];
	const headParts: string[] = [];
	const seenHeads = new Set<string>();
	const textParts: string[] = [];
	const body: string[] = [];

	for (let index = 0; index < resolvedLesson.blocks.length; index++) {
		const block = resolvedLesson.blocks[index];
		const result = await renderBlockAsync(
			block,
			index,
			buildOptions,
			resolvedLesson,
		);
		if (result.navItems) navItems.push(...result.navItems);
		if (result.text) textParts.push(result.text);
		if (result.head) {
			const trimmedHead = result.head.trim();
			if (trimmedHead && !seenHeads.has(trimmedHead)) {
				seenHeads.add(trimmedHead);
				headParts.push(trimmedHead);
			}
		}
		body.push(result.html);
	}

	const combinedHead = [buildOptions.head, ...headParts]
		.filter(Boolean)
		.join("\n");
	const html = renderPage(
		resolvedLesson,
		navItems,
		body.join("\n"),
		combinedHead ? { ...buildOptions, head: combinedHead } : buildOptions,
	);
	return { html, text: textParts, diagnostics };
}

export async function renderAsync(
	lesson: Lesson,
	opts: BuildOptions = {},
): Promise<string> {
	return (await renderLessonDetailed(lesson, opts)).html;
}

export function renderChapter(
	chapter: Chapter,
	opts: BuildOptions = {},
): string {
	return renderChapterHtml(
		chapter,
		presentationOptions(opts, chapter.presentation),
	);
}

export async function renderChapterAsync(
	chapter: Chapter,
	opts: BuildOptions = {},
): Promise<string> {
	return renderChapter(chapter, opts);
}
