import { randomUUID } from "node:crypto";
import type { Marked, MarkedExtension } from "marked";
import { logger } from "../cli/logger.js";
import { renderMarkdown } from "../renderer/blocks/markdown.js";
import { mdInline } from "../renderer/markdown/sanitize.js";
import type { NavItem } from "../renderer/utils.js";
import type { Block, BuildOptions, Chapter, Lesson } from "../types.js";
import {
	assertPermission,
	OFFICIAL_EXTENSION_NAMES,
	sanitizeExtensionHeadHtml,
	sanitizeExtensionHtml,
	shouldSanitizeExtensionHtml,
	validateDeclaredPermissions,
} from "./security.js";
import {
	type ExtensionBlockHandler,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionDevServer,
	type ExtensionHtmlContext,
	type ExtensionParseContext,
	type ExtensionSecurityPolicy,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
} from "./types.js";

export interface LoadedExtension {
	extension: MrmdExtension;
	/** Base directory on disk where this extension lives (for resolving styles/clientEntry). */
	baseDir?: string;
	builtin?: boolean;
	/** Verified first-party `@mr-md/*` package loaded by non-local package specifier. */
	official?: boolean;
}

export interface ResolvedExtensionActivityItem {
	readonly extensionName: string;
	readonly id: string;
	readonly label: string;
	readonly icon: string;
	readonly order: number;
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
	private readonly trustedMarkdownStack = new WeakMap<
		BuildOptions,
		Map<string, string>[]
	>();
	private readonly securityPolicy: ExtensionSecurityPolicy | undefined;

	constructor(securityPolicy?: ExtensionSecurityPolicy) {
		this.securityPolicy = securityPolicy;
	}

	getSecurityPolicy(): ExtensionSecurityPolicy | undefined {
		return this.securityPolicy;
	}

	assertValidExtension(
		extension: MrmdExtension,
		{
			builtin = false,
			official = false,
		}: { builtin?: boolean; official?: boolean } = {},
	): string {
		if (typeof extension.name !== "string") {
			throw new Error("Extension name must be a non-empty string");
		}
		const trimmedName = extension.name.trim();
		if (!trimmedName) {
			throw new Error("Extension name must be a non-empty string");
		}
		if (
			!builtin &&
			trimmedName.startsWith("@mr-md/") &&
			!(official && OFFICIAL_EXTENSION_NAMES.has(trimmedName))
		) {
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
		validateDeclaredPermissions(extension);
		return trimmedName;
	}

	register(
		extension: MrmdExtension,
		baseDir?: string,
		options: { builtin?: boolean; official?: boolean } = {},
	): void {
		const isOfficial =
			options.official === true &&
			OFFICIAL_EXTENSION_NAMES.has(extension.name.trim());
		const trimmedName = this.assertValidExtension(extension, {
			builtin: options.builtin,
			official: isOfficial,
		});
		const normalizedExt =
			extension.name === trimmedName
				? extension
				: { ...extension, name: trimmedName };
		this.extensionNames.add(trimmedName);
		this.extensions.push({
			extension: normalizedExt,
			baseDir,
			builtin: options.builtin === true,
			official: isOfficial,
		});
		this.markdownParserCache = new WeakMap();
		if (normalizedExt.blocks) {
			for (const [blockName, handler] of Object.entries(normalizedExt.blocks)) {
				if (!options.builtin) {
					assertPermission(
						normalizedExt,
						"blocks",
						`blocks.${blockName}`,
						this.securityPolicy,
						false,
						isOfficial,
					);
				}
				if (options.builtin) {
					this.builtinBlockNames.add(blockName);
				}
				const existing = this.blockHandlers.get(blockName);
				if (
					!options.builtin &&
					this.builtinBlockNames.has(blockName) &&
					this.securityPolicy?.mode !== "trusted"
				) {
					const allowed =
						this.securityPolicy?.allow &&
						Object.hasOwn(this.securityPolicy.allow, trimmedName)
							? this.securityPolicy.allow[trimmedName]
							: [];
					if (!allowed.includes("blocks")) {
						throw new Error(
							`Extension "${trimmedName}" cannot override built-in block "${blockName}" without explicit approval in extensionSecurity.allow["${trimmedName}"] (or mode: "trusted")`,
						);
					}
				}
				if (existing && existing.owner !== trimmedName) {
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.beforeParse) continue;
			try {
				assertPermission(
					extension,
					"parse",
					"beforeParse",
					this.securityPolicy,
					builtin,
					official,
				);
				const next = await extension.beforeParse(current, ctx);
				if (typeof next === "string") current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "beforeParse", error);
			}
		}
		return current;
	}

	beginMarkdownTrustScope(options: BuildOptions): void {
		let stack = this.trustedMarkdownStack.get(options);
		if (!stack) {
			stack = [];
			this.trustedMarkdownStack.set(options, stack);
		}
		stack.push(new Map());
	}

	restoreMarkdownTrustedHtml(options: BuildOptions, html: string): string {
		const stack = this.trustedMarkdownStack.get(options);
		const store = stack?.[stack.length - 1];
		if (!store || store.size === 0) return html;
		let output = html;
		for (const [token, rawHtml] of store.entries()) {
			output = output.replace(token, () => rawHtml);
		}
		return output;
	}

	endMarkdownTrustScope(options: BuildOptions): void {
		const stack = this.trustedMarkdownStack.get(options);
		stack?.pop();
	}

	getMarkdownExtensions(
		markedInstance: Marked,
		options: BuildOptions,
	): MarkedExtension[] {
		const cached = this.markdownExtCache.get(markedInstance);
		if (cached) return cached;
		const collected: MarkedExtension[] = [];
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.markdown) continue;
			try {
				assertPermission(
					extension,
					"parse",
					"markdown",
					this.securityPolicy,
					builtin,
					official,
				);
				const trustHtml = (rawHtml: string): string => {
					assertPermission(
						extension,
						"rawHtml",
						"markdown.trustHtml",
						this.securityPolicy,
						builtin,
						official,
					);
					const stack = this.trustedMarkdownStack.get(options);
					const store = stack?.[stack.length - 1];
					if (!store) return rawHtml;
					const id = `${store.size}-${randomUUID()}`;
					const placeholder = `<span data-mrmd-trusted="${id}"></span>`;
					store.set(placeholder, rawHtml);
					return placeholder;
				};
				const result = extension.markdown({
					marked: markedInstance,
					options,
					trustHtml,
					renderInlineMarkdown: (md: string) => mdInline(md, options),
				});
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
		const ownerLoaded = this.extensions.find(
			(loaded) => loaded.extension.name === entry.owner,
		);
		const nestedNavItems: NavItem[] = [];
		const headingIdCounter = this.getHeadingCounter(options, lesson);
		try {
			const rawResult = entry.handler.render(block, {
				block,
				index,
				options,
				lesson,
				renderInlineMarkdown: (md: string) => mdInline(md, options),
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
			const sanitize =
				ownerLoaded &&
				shouldSanitizeExtensionHtml(
					ownerLoaded.extension,
					this.securityPolicy,
					ownerLoaded.builtin,
					ownerLoaded.official,
				);
			const result = sanitize
				? {
						...rawResult,
						html: sanitizeExtensionHtml(rawResult.html),
						...(rawResult.head
							? { head: sanitizeExtensionHeadHtml(rawResult.head) }
							: {}),
					}
				: rawResult;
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.transformLesson) continue;
			try {
				assertPermission(
					extension,
					"ast",
					"transformLesson",
					this.securityPolicy,
					builtin,
					official,
				);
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.transformChapter) continue;
			try {
				assertPermission(
					extension,
					"ast",
					"transformChapter",
					this.securityPolicy,
					builtin,
					official,
				);
				const next = await extension.transformChapter(current, { options });
				if (next) current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformChapter", error);
			}
		}
		return current;
	}

	getActivityBarItems(): ResolvedExtensionActivityItem[] {
		const resolved: ResolvedExtensionActivityItem[] = [];
		const seen = new Set<string>();
		for (const { extension, builtin, official } of this.extensions) {
			// Built-in @mr-md/* extensions never appear in the user extension bar.
			if (builtin || extension.name.startsWith("@mr-md/")) continue;
			if (!extension.activityBar) continue;
			try {
				assertPermission(
					extension,
					"slots",
					"activityBar",
					this.securityPolicy,
					builtin,
					official,
				);
			} catch (error) {
				throw wrapExtensionError(extension.name, "activityBar", error);
			}
			const rawItems = Array.isArray(extension.activityBar)
				? extension.activityBar
				: [extension.activityBar];
			for (const item of rawItems) {
				if (
					!item ||
					typeof item.id !== "string" ||
					!item.id.trim() ||
					typeof item.label !== "string" ||
					!item.label.trim()
				) {
					logger.warn(
						`Ignoring invalid activityBar item from extension "${extension.name}" (non-empty "id" and "label" are required)`,
					);
					continue;
				}
				const id = item.id.trim();
				const label = item.label.trim();
				const key = `${extension.name}\0${id}`;
				if (seen.has(key)) {
					logger.warn(
						`Duplicate activityBar item id "${id}" in extension "${extension.name}" ignored`,
					);
					continue;
				}
				seen.add(key);
				resolved.push({
					extensionName: extension.name,
					id,
					label,
					icon: typeof item.icon === "string" ? item.icon : "",
					order:
						typeof item.order === "number" && Number.isFinite(item.order)
							? item.order
							: 100,
				});
			}
		}
		resolved.sort((a, b) => a.order - b.order);
		return resolved;
	}

	renderSlot(slot: ExtensionSlotName, ctx: ExtensionSlotContext): string {
		const parts: string[] = [];
		for (const { extension, builtin, official } of this.extensions) {
			const fn = extension.slots?.[slot];
			if (!fn) continue;
			try {
				assertPermission(
					extension,
					"slots",
					`slots.${slot}`,
					this.securityPolicy,
					builtin,
					official,
				);
				const html = fn(ctx);
				if (html) {
					const sanitize = shouldSanitizeExtensionHtml(
						extension,
						this.securityPolicy,
						builtin,
						official,
					);
					parts.push(
						sanitize
							? slot === "head"
								? sanitizeExtensionHeadHtml(html)
								: sanitizeExtensionHtml(html)
							: html,
					);
				}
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.layout) continue;
			const prev = current;
			const layoutFn = extension.layout.bind(extension);
			const extName = extension.name;
			current = () => {
				try {
					assertPermission(
						extension,
						"layout",
						"layout",
						this.securityPolicy,
						builtin,
						official,
					);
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.chapterLayout) continue;
			const prev = current;
			const layoutFn = extension.chapterLayout.bind(extension);
			const extName = extension.name;
			current = () => {
				try {
					assertPermission(
						extension,
						"layout",
						"chapterLayout",
						this.securityPolicy,
						builtin,
						official,
					);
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.transformHtml) continue;
			try {
				assertPermission(
					extension,
					"html",
					"transformHtml",
					this.securityPolicy,
					builtin,
					official,
				);
				current = await extension.transformHtml(current, ctx);
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformHtml", error);
			}
		}
		return current;
	}

	async buildEnd(ctx: ExtensionBuildContext): Promise<void> {
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.buildEnd) continue;
			try {
				assertPermission(
					extension,
					"build",
					"buildEnd",
					this.securityPolicy,
					builtin,
					official,
				);
				await extension.buildEnd(ctx);
			} catch (error) {
				throw wrapExtensionError(extension.name, "buildEnd", error);
			}
		}
	}

	async configureServer(server: ExtensionDevServer): Promise<void> {
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.configureServer) continue;
			try {
				assertPermission(
					extension,
					"server",
					"configureServer",
					this.securityPolicy,
					builtin,
					official,
				);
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
