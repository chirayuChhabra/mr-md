import type { Marked, MarkedExtension } from "marked";
import { logger } from "../cli/logger.js";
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

function wrapExtensionError(
	extensionName: string,
	hook: string,
	error: unknown,
): Error {
	const detail = error instanceof Error ? error.message : String(error);
	return new Error(
		`Extension "${extensionName}" failed in ${hook}: ${detail}`,
		{ cause: error },
	);
}

function wrapMarkedExtensionErrors(
	extName: string,
	ext: MarkedExtension,
): MarkedExtension {
	const wrapFn = <T extends (...args: never[]) => unknown>(fn: T): T =>
		function (this: unknown, ...args: Parameters<T>) {
			try {
				return fn.apply(this, args);
			} catch (error) {
				throw wrapExtensionError(extName, "markdown", error);
			}
		} as T;

	const wrapped: MarkedExtension = { ...ext };
	if (ext.renderer && typeof ext.renderer === "object") {
		const wrappedRenderer: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(ext.renderer)) {
			wrappedRenderer[k] =
				typeof v === "function"
					? wrapFn(v as (...args: never[]) => unknown)
					: v;
		}
		wrapped.renderer = wrappedRenderer as MarkedExtension["renderer"];
	}
	if (ext.tokenizer && typeof ext.tokenizer === "object") {
		const wrappedTokenizer: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(ext.tokenizer)) {
			wrappedTokenizer[k] =
				typeof v === "function"
					? wrapFn(v as (...args: never[]) => unknown)
					: v;
		}
		wrapped.tokenizer = wrappedTokenizer as MarkedExtension["tokenizer"];
	}
	if (typeof ext.walkTokens === "function") {
		wrapped.walkTokens = wrapFn(
			ext.walkTokens as (...args: never[]) => unknown,
		) as typeof ext.walkTokens;
	}
	if (ext.hooks && typeof ext.hooks === "object") {
		const wrappedHooks: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(ext.hooks)) {
			wrappedHooks[k] =
				typeof v === "function"
					? wrapFn(v as (...args: never[]) => unknown)
					: v;
		}
		wrapped.hooks = wrappedHooks as MarkedExtension["hooks"];
	}
	if (Array.isArray(ext.extensions)) {
		wrapped.extensions = ext.extensions.map((item) => {
			if (!item || typeof item !== "object") return item;
			const next: Record<string, unknown> = { ...item };
			for (const key of ["start", "tokenizer", "renderer"] as const) {
				if (typeof next[key] === "function") {
					next[key] = wrapFn(next[key] as (...args: never[]) => unknown);
				}
			}
			return next as unknown as typeof item;
		});
	}
	return wrapped;
}

export class ExtensionRegistry {
	private readonly extensions: LoadedExtension[] = [];
	private readonly extensionNames = new Set<string>();
	private readonly builtinBlockNames = new Set<string>();
	private readonly blockHandlers = new Map<
		string,
		{ owner: string; handler: ExtensionBlockHandler<Block> }
	>();
	private readonly markdownExtCache = new WeakMap<Marked, MarkedExtension[]>();
	private readonly headingCounterByLesson = new WeakMap<
		Lesson,
		{ value: number }
	>();
	private readonly headingCounterByOptions = new WeakMap<
		BuildOptions,
		{ value: number }
	>();
	private markdownParserCache = new WeakMap<BuildOptions, Marked>();

	assertValidExtension(
		extension: MrmdExtension,
		{ builtin = false }: { builtin?: boolean } = {},
	): string {
		const trimmedName = extension.name.trim();
		if (!trimmedName) {
			throw new Error("Extension name must be a non-empty string");
		}
		if (!builtin && trimmedName.startsWith("@mr-md/")) {
			throw new Error(
				`Extension name prefix "@mr-md/" is reserved for built-in extensions: "${trimmedName}"`,
			);
		}
		if (this.extensionNames.has(trimmedName)) {
			throw new Error(`Duplicate extension name: "${trimmedName}"`);
		}
		const version = extension.apiVersion ?? MRMD_EXTENSION_API_VERSION;
		if (version !== MRMD_EXTENSION_API_VERSION) {
			throw new Error(
				`Extension "${trimmedName}" targets API v${version}, expected v${MRMD_EXTENSION_API_VERSION}`,
			);
		}
		return trimmedName;
	}

	register(
		extension: MrmdExtension,
		baseDir?: string,
		options: { builtin?: boolean } = {},
	): void {
		const trimmedName = this.assertValidExtension(extension, options);
		this.extensionNames.add(trimmedName);
		this.extensions.push({
			extension:
				extension.name === trimmedName
					? extension
					: { ...extension, name: trimmedName },
			baseDir,
		});
		this.markdownParserCache = new WeakMap();
		if (extension.blocks) {
			for (const [blockName, handler] of Object.entries(extension.blocks)) {
				if (options.builtin) {
					this.builtinBlockNames.add(blockName);
				}
				const existing = this.blockHandlers.get(blockName);
				if (
					existing &&
					!this.builtinBlockNames.has(blockName) &&
					existing.owner !== trimmedName
				) {
					logger.warn(
						`Block "${blockName}" from extension "${existing.owner}" is overridden by "${trimmedName}"`,
					);
				}
				this.blockHandlers.set(blockName, { owner: trimmedName, handler });
			}
		}
	}

	getHeadingCounter(options: BuildOptions, lesson?: Lesson): { value: number } {
		if (lesson) {
			let counter = this.headingCounterByLesson.get(lesson);
			if (!counter) {
				counter = { value: 0 };
				this.headingCounterByLesson.set(lesson, counter);
			}
			return counter;
		}
		let counter = this.headingCounterByOptions.get(options);
		if (!counter) {
			counter = { value: 0 };
			this.headingCounterByOptions.set(options, counter);
		}
		return counter;
	}

	getLoaded(): readonly LoadedExtension[] {
		return this.extensions;
	}

	getBlockHandler(block: Block): ExtensionBlockHandler<Block> | undefined {
		if (block.type === "extension") {
			if (this.builtinBlockNames.has(block.name)) return undefined;
			return this.blockHandlers.get(block.name)?.handler;
		}
		return this.blockHandlers.get(block.type)?.handler;
	}

	hasBlock(name: string): boolean {
		return this.blockHandlers.has(name);
	}

	/**
	 * Returns true only for blocks registered by user/third-party extensions,
	 * excluding built-in `@mr-md/*` AST renderers so `<section>`, `:::note`, etc.
	 * are never hijacked as raw extension blocks.
	 */
	hasSyntaxBlock(name: string): boolean {
		if (this.builtinBlockNames.has(name)) return false;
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
			if (!extension.beforeParse) continue;
			try {
				const next = await extension.beforeParse(current, ctx);
				if (typeof next === "string") current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "beforeParse", error);
			}
		}
		return current;
	}

	getMarkdownExtensions(
		markedInstance: Marked,
		options: BuildOptions,
	): MarkedExtension[] {
		const cached = this.markdownExtCache.get(markedInstance);
		if (cached) return cached;
		const collected: MarkedExtension[] = [];
		for (const { extension } of this.extensions) {
			if (!extension.markdown) continue;
			try {
				const result = extension.markdown({ marked: markedInstance, options });
				if (!result) continue;
				if (Array.isArray(result)) {
					for (const item of result) {
						collected.push(wrapMarkedExtensionErrors(extension.name, item));
					}
				} else {
					collected.push(wrapMarkedExtensionErrors(extension.name, result));
				}
			} catch (error) {
				throw wrapExtensionError(extension.name, "markdown", error);
			}
		}
		this.markdownExtCache.set(markedInstance, collected);
		return collected;
	}

	getOrCreateMarkdownParser(
		options: BuildOptions,
		createParser: (extensions: MarkedExtension[]) => Marked,
		initParser: (parser: Marked) => void,
	): Marked {
		const cached = this.markdownParserCache.get(options);
		if (cached) return cached;
		const parser = createParser([]);
		initParser(parser);
		const extensions = this.getMarkdownExtensions(parser, options);
		if (extensions.length > 0) {
			parser.use(...extensions);
		}
		this.markdownParserCache.set(options, parser);
		return parser;
	}

	renderBlock(
		block: Block,
		index: number,
		options: BuildOptions,
		lesson?: Lesson,
	): ExtensionBlockRenderResult | undefined {
		const key = block.type === "extension" ? block.name : block.type;
		if (block.type === "extension" && this.builtinBlockNames.has(key)) {
			return undefined;
		}
		const entry = this.blockHandlers.get(key);
		if (!entry) return undefined;
		const nestedNavItems: NavItem[] = [];
		const headingIdCounter = this.getHeadingCounter(options, lesson);
		try {
			const result = entry.handler.render(block, {
				block,
				index,
				options,
				lesson,
				renderMarkdown: (md: string) => {
					const rendered = renderMarkdown(
						{ type: "markdown", src: md },
						index,
						options,
						headingIdCounter,
					);
					if (rendered.navItems?.length) {
						nestedNavItems.push(...rendered.navItems);
					}
					return rendered.html;
				},
			});
			if (nestedNavItems.length > 0) {
				const merged = [...(result.navItems ?? [])];
				const seenIds = new Set(merged.map((item) => item.id));
				for (const item of nestedNavItems) {
					if (!seenIds.has(item.id)) {
						seenIds.add(item.id);
						merged.push(item);
					}
				}
				return { ...result, navItems: merged };
			}
			return result;
		} catch (error) {
			throw wrapExtensionError(entry.owner, `blocks.${key}.render`, error);
		}
	}

	async transformLesson(
		lesson: Lesson,
		options: BuildOptions,
	): Promise<Lesson> {
		let current = lesson;
		for (const { extension } of this.extensions) {
			if (!extension.transformLesson) continue;
			try {
				const next = await extension.transformLesson(current, { options });
				if (next) current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformLesson", error);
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
			if (!extension.transformChapter) continue;
			try {
				const next = await extension.transformChapter(current, { options });
				if (next) current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformChapter", error);
			}
		}
		return current;
	}

	renderSlot(slot: ExtensionSlotName, ctx: ExtensionSlotContext): string {
		const parts: string[] = [];
		for (const { extension } of this.extensions) {
			const fn = extension.slots?.[slot];
			if (!fn) continue;
			try {
				const html = fn(ctx);
				if (html) parts.push(html);
			} catch (error) {
				throw wrapExtensionError(extension.name, `slots.${slot}`, error);
			}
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
			if (!extension.layout) continue;
			const prev = current;
			const layoutFn = extension.layout.bind(extension);
			const extName = extension.name;
			current = () => {
				try {
					return layoutFn({
						lesson,
						navItems,
						bodyHtml,
						options,
						defaultRender: prev,
					});
				} catch (error) {
					throw wrapExtensionError(extName, "layout", error);
				}
			};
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
			if (!extension.chapterLayout) continue;
			const prev = current;
			const layoutFn = extension.chapterLayout.bind(extension);
			const extName = extension.name;
			current = () => {
				try {
					return layoutFn({
						chapter,
						options,
						defaultRender: prev,
					});
				} catch (error) {
					throw wrapExtensionError(extName, "chapterLayout", error);
				}
			};
		}
		return current();
	}

	async transformHtml(
		html: string,
		ctx: ExtensionHtmlContext,
	): Promise<string> {
		let current = html;
		for (const { extension } of this.extensions) {
			if (!extension.transformHtml) continue;
			try {
				current = await extension.transformHtml(current, ctx);
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformHtml", error);
			}
		}
		return current;
	}

	async buildEnd(ctx: ExtensionBuildContext): Promise<void> {
		for (const { extension } of this.extensions) {
			if (!extension.buildEnd) continue;
			try {
				await extension.buildEnd(ctx);
			} catch (error) {
				throw wrapExtensionError(extension.name, "buildEnd", error);
			}
		}
	}

	async configureServer(server: ExtensionDevServer): Promise<void> {
		for (const { extension } of this.extensions) {
			if (!extension.configureServer) continue;
			try {
				const cleanup = await extension.configureServer(server);
				if (typeof cleanup === "function") {
					server.onClose?.(cleanup);
				}
			} catch (error) {
				throw wrapExtensionError(extension.name, "configureServer", error);
			}
		}
	}
}
