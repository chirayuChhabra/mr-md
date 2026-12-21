import type { Marked, MarkedExtension } from "marked";
import { renderMarkdown } from "../renderer/blocks/markdown.js";
import type { NavItem } from "../renderer/utils.js";
import type { Block, BuildOptions, Chapter, Lesson } from "../types.js";
import {
	type ExtensionBlockHandler,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionDevServer,
	type ExtensionHtmlContext,
	type ExtensionParseContext,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
} from "./types.js";

export interface LoadedExtension {
	extension: MrmdExtension;
	/** Base directory on disk where this extension lives (for resolving styles/clientEntry). */
	baseDir?: string;
}

export class ExtensionRegistry {
	private readonly extensions: LoadedExtension[] = [];
	private readonly blockHandlers = new Map<
		string,
		ExtensionBlockHandler<Block>
	>();
	private readonly markdownExtCache = new WeakMap<
		BuildOptions,
		MarkedExtension[]
	>();

	register(extension: MrmdExtension, baseDir?: string): void {
		const version = extension.apiVersion ?? MRMD_EXTENSION_API_VERSION;
		if (version !== MRMD_EXTENSION_API_VERSION) {
			throw new Error(
				`Extension "${extension.name}" targets API v${version}, expected v${MRMD_EXTENSION_API_VERSION}`,
			);
		}
		this.extensions.push({ extension, baseDir });
		if (extension.blocks) {
			for (const [blockName, handler] of Object.entries(extension.blocks)) {
				this.blockHandlers.set(blockName, handler);
			}
		}
	}

	getLoaded(): readonly LoadedExtension[] {
		return this.extensions;
	}

	getBlockHandler(block: Block): ExtensionBlockHandler<Block> | undefined {
		if (block.type === "extension") {
			return this.blockHandlers.get(block.name);
		}
		return this.blockHandlers.get(block.type);
	}

	hasBlock(name: string): boolean {
		return this.blockHandlers.has(name);
	}

	hasMarkdownExtensions(): boolean {
		return this.extensions.some(
			({ extension }) => typeof extension.markdown === "function",
		);
	}

	async beforeParse(
		source: string,
		ctx: ExtensionParseContext,
	): Promise<string> {
		let current = source;
		for (const { extension } of this.extensions) {
			if (extension.beforeParse) {
				const next = await extension.beforeParse(current, ctx);
				if (typeof next === "string") current = next;
			}
		}
		return current;
	}

	getMarkdownExtensions(
		markedInstance: Marked,
		options: BuildOptions,
	): MarkedExtension[] {
		const cached = this.markdownExtCache.get(options);
		if (cached) return cached;
		const collected: MarkedExtension[] = [];
		for (const { extension } of this.extensions) {
			if (!extension.markdown) continue;
			const result = extension.markdown({ marked: markedInstance, options });
			if (!result) continue;
			if (Array.isArray(result)) {
				collected.push(...result);
			} else {
				collected.push(result);
			}
		}
		this.markdownExtCache.set(options, collected);
		return collected;
	}

	renderBlock(
		block: Block,
		index: number,
		options: BuildOptions,
		lesson?: Lesson,
	): ExtensionBlockRenderResult | undefined {
		const handler = this.getBlockHandler(block);
		if (!handler) return undefined;
		return handler.render(block, {
			block,
			index,
			options,
			lesson,
			renderMarkdown: (md: string) =>
				renderMarkdown({ type: "markdown", src: md }, index, options).html,
		});
	}

	async transformLesson(
		lesson: Lesson,
		options: BuildOptions,
	): Promise<Lesson> {
		let current = lesson;
		for (const { extension } of this.extensions) {
			if (extension.transformLesson) {
				const next = await extension.transformLesson(current, { options });
				if (next) current = next;
			}
		}
		return current;
	}

	async transformChapter(
		chapter: Chapter,
		options: BuildOptions,
	): Promise<Chapter> {
		let current = chapter;
		for (const { extension } of this.extensions) {
			if (extension.transformChapter) {
				const next = await extension.transformChapter(current, { options });
				if (next) current = next;
			}
		}
		return current;
	}

	renderSlot(slot: ExtensionSlotName, ctx: ExtensionSlotContext): string {
		const parts: string[] = [];
		for (const { extension } of this.extensions) {
			const fn = extension.slots?.[slot];
			if (!fn) continue;
			const html = fn(ctx);
			if (html) parts.push(html);
		}
		return parts.join("\n");
	}

	renderLayout(
		lesson: Lesson,
		navItems: NavItem[],
		bodyHtml: string,
		options: BuildOptions,
		defaultRender: () => string,
	): string {
		let current = defaultRender;
		for (const { extension } of this.extensions) {
			if (extension.layout) {
				const prev = current;
				const layoutFn = extension.layout.bind(extension);
				current = () =>
					layoutFn({
						lesson,
						navItems,
						bodyHtml,
						options,
						defaultRender: prev,
					});
			}
		}
		return current();
	}

	renderChapterLayout(
		chapter: Chapter,
		options: BuildOptions,
		defaultRender: () => string,
	): string {
		let current = defaultRender;
		for (const { extension } of this.extensions) {
			if (extension.chapterLayout) {
				const prev = current;
				const layoutFn = extension.chapterLayout.bind(extension);
				current = () =>
					layoutFn({
						chapter,
						options,
						defaultRender: prev,
					});
			}
		}
		return current();
	}

	async transformHtml(
		html: string,
		ctx: ExtensionHtmlContext,
	): Promise<string> {
		let current = html;
		for (const { extension } of this.extensions) {
			if (extension.transformHtml) {
				current = await extension.transformHtml(current, ctx);
			}
		}
		return current;
	}

	async buildEnd(ctx: ExtensionBuildContext): Promise<void> {
		for (const { extension } of this.extensions) {
			if (extension.buildEnd) {
				await extension.buildEnd(ctx);
			}
		}
	}

	async configureServer(server: ExtensionDevServer): Promise<void> {
		for (const { extension } of this.extensions) {
			if (extension.configureServer) {
				const cleanup = await extension.configureServer(server);
				if (typeof cleanup === "function") {
					server.onClose?.(cleanup);
				}
			}
		}
	}
}
