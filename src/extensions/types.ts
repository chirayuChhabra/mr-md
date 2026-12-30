import type { Marked, MarkedExtension } from "marked";
import type { NavItem } from "../renderer/utils.js";
import type { Block, BuildOptions, Chapter, Lesson } from "../types.js";

export const MRMD_EXTENSION_API_VERSION = 1 as const;

export const EXTENSION_PERMISSIONS = [
	"parse",
	"blocks",
	"ast",
	"slots",
	"layout",
	"html",
	"assets",
	"scripts",
	"build",
	"server",
	"rawHtml",
] as const;

export type ExtensionPermission = (typeof EXTENSION_PERMISSIONS)[number];

/**
 * High-impact capabilities that cannot be self-granted by an extension in
 * "restricted" mode. They require explicit user approval in
 * `extensionSecurity.allow[name]` (or `extensionSecurity.mode: "trusted"`).
 */
export const PRIVILEGED_EXTENSION_PERMISSIONS = [
	"rawHtml",
	"scripts",
	"server",
	"build",
	"html",
	"layout",
] as const;

export type ExtensionSecurityMode = "trusted" | "restricted" | "strict";

export interface ExtensionSecurityPolicy {
	/**
	 * - "restricted" (default): extensions must declare standard permissions
	 *   (`parse`, `blocks`, `ast`, `slots`, `assets`); privileged permissions
	 *   (`rawHtml`, `server`, `build`, `html`, `layout`) require explicit user
	 *   approval in `allow[name]`. HTML is sanitized unless `rawHtml` is granted.
	 * - "strict": deny-by-default; every permission must be listed in `allow[name]`.
	 * - "trusted": explicit opt-in granting full privileges and raw HTML.
	 */
	mode?: ExtensionSecurityMode;
	/** Explicit per-extension capability allow-list keyed by extension name. */
	allow?: Record<string, ExtensionPermission[]>;
	/** Global override for raw HTML output. Set false to force DOMPurify sanitization across non-builtin extensions. */
	allowRawHtml?: boolean;
}

export type ExtensionSlotName =
	| "head"
	| "topBar"
	| "sidebarTop"
	| "sidebarBottom"
	| "lessonHeader"
	| "lessonFooter"
	| "bodyEnd";

export interface ExtensionActivityItem {
	/** Unique identifier within the extension (used in DOM data attributes and activation dispatch). */
	readonly id: string;
	/** Accessible label shown as tooltip (`title`) and `aria-label`. */
	readonly label: string;
	/** Icon markup: plain text/emoji or inline SVG (always sanitized with DOMPurify). */
	readonly icon: string;
	/** Optional sort order in the right-side extension bar (lower comes first; default 100). */
	readonly order?: number;
}

export interface ExtensionAsset {
	kind: "style" | "script";
	/** Relative path from output root (e.g. "assets/ext/my-ext.css") or external URL. */
	href: string;
	/** Inlined asset source used when standalone HTML output is enabled. */
	inlineContent?: string;
}

export interface ExtensionBlockRenderContext {
	block: Block;
	index: number;
	options: BuildOptions;
	lesson?: Lesson;
	/** Render nested Markdown string into sanitized HTML using mr-md's pipeline. */
	renderMarkdown: (markdown: string) => string;
	/** Render inline Markdown (bold, code, links, KaTeX) without block wrappers or heading TOC entries. */
	renderInlineMarkdown?: (markdown: string) => string;
}

export interface ExtensionBlockRenderResult {
	html: string;
	navItems?: NavItem[];
	/** Extra head markup (e.g. inline styles or meta tags) needed by this block. */
	head?: string;
}

export interface ExtensionBlockHandler<TBlock extends Block = Block> {
	/** Render this block to HTML and optional navigation/head metadata. */
	render(
		block: TBlock,
		ctx: ExtensionBlockRenderContext,
	): ExtensionBlockRenderResult;
}

export interface ExtensionSlotContext {
	lesson?: Lesson;
	chapter?: Chapter;
	options: BuildOptions;
}

export interface ExtensionLayoutContext {
	lesson: Lesson;
	navItems: NavItem[];
	bodyHtml: string;
	options: BuildOptions;
	defaultRender: () => string;
}

export interface ExtensionChapterLayoutContext {
	chapter: Chapter;
	options: BuildOptions;
	defaultRender: () => string;
}

export interface ExtensionHtmlContext {
	lesson?: Lesson;
	chapter?: Chapter;
	options: BuildOptions;
}

export interface ExtensionBuildContext {
	outDir: string;
	projectRoot: string;
	chapter?: Chapter;
	lesson?: Lesson;
	options: BuildOptions;
}

export interface ExtensionDevServer {
	/** Register an HTTP handler for a path prefix (e.g. "/_ext/marimo"). */
	use(
		prefix: string,
		handler: (req: Request) => Response | Promise<Response>,
	): void;
	/** Register a cleanup hook run before dev rebuild or server shutdown. */
	onClose?(cleanup: () => void | Promise<void>): void;
	projectRoot: string;
}

export interface ExtensionSetupContext {
	projectRoot: string;
	settings: Record<string, unknown>;
}

export interface ExtensionParseContext {
	filePath?: string;
	options: BuildOptions;
}

export interface ExtensionMarkdownContext {
	marked: Marked;
	options: BuildOptions;
	/**
	 * Mark an HTML fragment produced by a `markdown()` renderer as trusted so
	 * `mdToHtml`'s DOMPurify pass preserves it verbatim (requires `rawHtml` permission).
	 */
	trustHtml: (html: string) => string;
	/** Render inline Markdown (bold, code, links, KaTeX) without block wrappers or heading TOC entries. */
	renderInlineMarkdown?: (markdown: string) => string;
}

export interface MrmdExtension {
	readonly name: string;
	readonly apiVersion?: typeof MRMD_EXTENSION_API_VERSION;
	/** Optional declared capabilities enforced when `extensionSecurity.mode` is "restricted". */
	readonly permissions?: readonly ExtensionPermission[];

	/** Optional async initialization called when the extension is loaded (including each dev rebuild). */
	setup?(ctx: ExtensionSetupContext): void | Promise<void>;

	/** Transform raw Markdown source before frontmatter and block parsing. */
	beforeParse?(
		source: string,
		ctx: ExtensionParseContext,
	): string | undefined | Promise<string | undefined>;

	/**
	 * Register native `marked` extensions (tokenizers, renderers, hooks) for every
	 * Markdown render, including blocks nested inside callouts, columns, and lists.
	 * Returning `false` from a renderer delegates to the next extension or default renderer.
	 */
	markdown?(
		ctx: ExtensionMarkdownContext,
	): MarkedExtension | MarkedExtension[] | undefined;

	/** Block renderers keyed by block type (e.g. "marimo", "callout", "markdown"). */
	blocks?: Record<string, ExtensionBlockHandler<Block>>;

	/** Transform a parsed lesson AST before rendering. */
	transformLesson?(
		lesson: Lesson,
		ctx: { options: BuildOptions },
	): Lesson | undefined | Promise<Lesson | undefined>;

	/** Transform a parsed chapter AST before rendering. */
	transformChapter?(
		chapter: Chapter,
		ctx: { options: BuildOptions },
	): Chapter | undefined | Promise<Chapter | undefined>;

	/**
	 * Optional user-activated item(s) displayed in mr-md's built-in right-side
	 * extension bar. Structural, parser, theme, and built-in `@mr-md/*` extensions
	 * do not appear unless they explicitly opt in here.
	 */
	activityBar?: ExtensionActivityItem | readonly ExtensionActivityItem[];

	/**
	 * Inject HTML into named page slots.
	 * During SPA navigation, `topBar`, `lessonHeader`, and `lessonFooter` are
	 * replaced per lesson; `head`, `sidebarTop`, `sidebarBottom`, and `bodyEnd`
	 * persist until a full page reload.
	 */
	slots?: Partial<
		Record<
			ExtensionSlotName,
			(ctx: ExtensionSlotContext) => string | undefined | null
		>
	>;

	/** Override the full lesson page HTML shell. */
	layout?(ctx: ExtensionLayoutContext): string;

	/** Override the full chapter index HTML shell. */
	chapterLayout?(ctx: ExtensionChapterLayoutContext): string;

	/** Post-process final rendered HTML for a lesson or chapter page. */
	transformHtml?(
		html: string,
		ctx: ExtensionHtmlContext,
	): string | Promise<string>;

	/** Path(s) to CSS files (resolved relative to extension package/file) to copy & link. */
	styles?: string[];

	/** Path to a browser JS/TS entry file to bundle/copy into out/assets/ext/. */
	clientEntry?: string;

	/** Emit extra files into outDir after build completes. */
	buildEnd?(ctx: ExtensionBuildContext): void | Promise<void>;

	/** Attach dev-server HTTP routes during `mr-md dev`, optionally returning a cleanup callback. */
	configureServer?(
		server: ExtensionDevServer,
	):
		| undefined
		| void
		| (() => void | Promise<void>)
		| Promise<undefined | void | (() => void | Promise<void>)>;
}

export interface ClientExtensionActionContext {
	id: string;
	button: HTMLButtonElement;
	active: boolean;
	setActive: (active: boolean) => void;
}

export interface ClientExtensionLifecycle {
	mount?: (
		el: HTMLElement,
		props: Record<string, unknown>,
	) => undefined | (() => void);
	unmount?: (el: HTMLElement) => void;
	onActivate?: (ctx: ClientExtensionActionContext) => void;
	/** Called before SPA navigation or dev hot-reload swaps `.bk-main`. */
	beforeSwap?: (
		nextDocument: Document,
		reason: "navigation" | "reload",
	) => void | Promise<void>;
	/**
	 * Optional live-node patcher called during dev hot-reload before replacing `.bk-main`.
	 * Return `true` if the extension handled patching `targetMain` from `sourceMain`.
	 */
	patchDocument?: (
		targetMain: HTMLElement,
		sourceMain: HTMLElement,
		nextDocument: Document,
	) => boolean;
}

export interface MrMarkdownHistoryApi {
	openTransient: (view: {
		kind: string;
		close: (reason: "back" | "navigation") => void;
	}) => void;
	dismissTransient: (kind: string) => void;
	forgetTransient: (kind: string) => void;
}

export interface MrMarkdownClientApi {
	registerExtension: (
		name: string,
		lifecycle: ClientExtensionLifecycle,
	) => void;
	mountExtensions: (root?: ParentNode) => void;
	unmountExtensions: (root?: ParentNode) => void;
	setActivityActive: (
		extensionName: string,
		id: string,
		active: boolean,
	) => boolean;
	history?: MrMarkdownHistoryApi;
}

declare global {
	interface Window {
		MrMarkdown?: MrMarkdownClientApi;
	}
}

/**
 * Identity helper for authoring Mr. Markdown extensions with full TypeScript types.
 */
export function defineExtension(extension: MrmdExtension): MrmdExtension {
	return {
		apiVersion: MRMD_EXTENSION_API_VERSION,
		...extension,
	};
}
