import type { Marked, MarkedExtension } from "marked";
import type { NavItem } from "../renderer/utils.js";
import type {
	Block,
	BuildOptions,
	Chapter,
	ExtensionBlock,
	Lesson,
} from "../types.js";

export const MRMD_MIN_EXTENSION_API_VERSION = 1 as const;
export const MRMD_EXTENSION_API_VERSION = 1 as const;

export const EXTENSION_PERMISSIONS = [
	"setup",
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
 * High-impact capabilities gated in `restricted` and `strict` security modes.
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
	 * - "trusted" (default): extensions explicitly listed in `mrmd.config.json`
	 *   may run their declared hooks; HTML output still gets sanitized unless the
	 *   extension opts into `rawHtml` (or `allowRawHtml: false` disables it).
	 * - "restricted": standard hooks run automatically; privileged hooks require
	 *   explicit approval in `allow[name]`.
	 * - "strict": deny-by-default; every capability must appear in `allow[name]`.
	 */
	mode?: ExtensionSecurityMode;
	/** Explicit per-extension capability allow-list keyed by extension name. */
	allow?: Record<string, ExtensionPermission[]>;
	/** Global override for raw HTML output. Set false to force DOMPurify sanitization and block raw layout/html overrides. */
	allowRawHtml?: boolean;
}

/**
 * Minimal schema interface compatible with Zod (v3/v4) and Standard Schema v1
 * (Valibot, ArkType, Zod Mini). Keeps `mr-md/kit` free of runtime validation deps.
 */
export interface SchemaIssue {
	path?: ReadonlyArray<PropertyKey | { key: PropertyKey }>;
	message: string;
}

export type StandardSchemaResult<TOutput> =
	| { readonly value: TOutput; readonly issues?: undefined }
	| { readonly issues: ReadonlyArray<SchemaIssue> };

export type SchemaLike<TOutput = unknown> =
	| {
			safeParse(
				input: unknown,
			):
				| { success: true; data: TOutput }
				| { success: false; error: { issues: ReadonlyArray<SchemaIssue> } };
	  }
	| {
			readonly "~standard": {
				readonly validate: (
					input: unknown,
				) =>
					| StandardSchemaResult<TOutput>
					| Promise<StandardSchemaResult<TOutput>>;
			};
	  };

export type InferSchema<
	TSchema,
	TFallback = Record<string, string | undefined>,
> = TSchema extends SchemaLike<infer TOutput> ? TOutput : TFallback;

export interface SourceLocation {
	file?: string;
	line?: number;
	column?: number;
}

export interface Diagnostic {
	severity: "warning" | "error";
	code: string;
	message: string;
	extension?: string;
	file?: string;
	line?: number;
	column?: number;
}

export type IslandHydrateStrategy = "load" | "idle" | "visible" | "interaction";

export interface ExtensionBlockIsland {
	/** Optional per-block browser entry resolved relative to the extension directory. */
	entry?: string;
	/** When core should mount the island in the browser. Default: `"load"`. */
	hydrate?: IslandHydrateStrategy;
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
	kind: "style" | "script" | "asset";
	/** Relative path from output root (e.g. "assets/ext/my-ext/app.js") or external URL. */
	href: string;
	/** Inlined text content when standalone HTML output is enabled. */
	inlineContent?: string;
	/** Raw binary content when an extension emits a non-text asset. */
	binaryContent?: Uint8Array;
	/** Optional MIME type for emitted assets. */
	mimeType?: string;
	/** Optional island key when this script backs a lazy block island. */
	islandFor?: string;
}

export interface ExtensionBlockRenderContext<
	TProps = Record<string, string | undefined>,
	TBlock extends Block = ExtensionBlock,
> {
	block: TBlock;
	/** Validated/coerced props when a `props` schema is declared, or raw block props. */
	props: TProps;
	/** Validated extension settings from `mrmd.config.json`. */
	settings: Record<string, unknown>;
	/** Project root directory for this build, when available. */
	projectRoot?: string;
	index: number;
	options: BuildOptions;
	lesson?: Lesson;
	/** Source location in the originating Markdown file, when available. */
	location?: SourceLocation;
	/** Render nested Markdown string into sanitized HTML using mr-md's pipeline. */
	renderMarkdown: (markdown: string) => string;
	/** Render inline Markdown (bold, code, links, KaTeX) without block wrappers or heading TOC entries. */
	renderInlineMarkdown: (markdown: string) => string;
	/** Emit a hashed asset into the build output (inlined as data URI in standalone builds). */
	emitAsset: (name: string, content: string | Uint8Array) => string;
	/** Content-hashed build cache for expensive compile-time computations. */
	cache: <T>(key: string, compute: () => T | Promise<T>) => Promise<T>;
	/** Report a structured warning diagnostic with optional source position. */
	warn: (message: string, location?: SourceLocation) => void;
}

export interface ExtensionBlockRenderResult {
	/** Desktop/primary HTML output for this block. */
	html: string;
	navItems?: NavItem[];
	/** Extra head markup needed by this block. */
	head?: string;
	/** Optional mobile-optimized HTML view used by phone-app builds. */
	phone?: string;
	/** Optional plain searchable text extracted for course search indexing. */
	text?: string;
	/** Optional JSON-serializable props override passed to browser `mount(el, props)` instead of `ctx.props`. */
	clientProps?: Record<string, unknown>;
}

export type ExtensionBlockRenderOutput = string | ExtensionBlockRenderResult;

export type ExtensionBlockRenderFn<
	TBlock extends Block = ExtensionBlock,
	TProps = Record<string, string | undefined>,
> = (
	block: TBlock,
	ctx: ExtensionBlockRenderContext<TProps, TBlock>,
) => ExtensionBlockRenderOutput | Promise<ExtensionBlockRenderOutput>;

export interface ExtensionBlockHandler<
	TBlock extends Block = ExtensionBlock,
	TProps = Record<string, string | undefined>,
> {
	/** Optional Zod or Standard Schema used to validate and coerce block props before render. */
	props?: SchemaLike<TProps>;
	/** Optional lazy island hydration config for client-side interactivity. */
	island?: ExtensionBlockIsland;
	/** Render this block to HTML (sync or async) and optional phone/text/nav/head targets. */
	render: ExtensionBlockRenderFn<TBlock, TProps>;
}

export type ExtensionBlockEntry<
	TBlock extends Block = ExtensionBlock,
	TProps = Record<string, string | undefined>,
> =
	| ExtensionBlockHandler<TBlock, TProps>
	| ExtensionBlockRenderFn<TBlock, TProps>;

export interface ExtensionSlotContext {
	lesson?: Lesson;
	chapter?: Chapter;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
}

export interface ExtensionLayoutContext {
	lesson: Lesson;
	navItems: NavItem[];
	bodyHtml: string;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
	defaultRender: () => string;
}

export interface ExtensionChapterLayoutContext {
	chapter: Chapter;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
	defaultRender: () => string;
}

export interface ExtensionHtmlContext {
	lesson?: Lesson;
	chapter?: Chapter;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
}

export interface ExtensionTransformContext {
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
	emitAsset: (name: string, content: string | Uint8Array) => string;
	cache: <T>(key: string, compute: () => T | Promise<T>) => Promise<T>;
	warn: (message: string, location?: SourceLocation) => void;
}

export interface ExtensionBuildContext {
	outDir: string;
	projectRoot: string;
	chapter?: Chapter;
	lesson?: Lesson;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
	/** Emit a hashed asset into the build output. */
	emitAsset: (name: string, content: string | Uint8Array) => string;
}

export interface ExtensionDevHotChannel {
	/** Broadcast a typed JSON event over the dev WebSocket to connected browsers. */
	send(event: string, payload?: unknown): void;
}

export interface ExtensionDevServer {
	/** Register an HTTP handler for a path prefix (e.g. "/_ext/marimo"). */
	use(
		prefix: string,
		handler: (req: Request) => Response | Promise<Response>,
	): void;
	/** Register a cleanup hook run before dev rebuild or server shutdown. */
	onClose?(cleanup: () => void | Promise<void>): void;
	/** Dev WebSocket channel for pushing live updates to browser extensions. */
	hot: ExtensionDevHotChannel;
	projectRoot: string;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
}

export interface ExtensionSetupContext<TSettings = Record<string, unknown>> {
	projectRoot: string;
	settings: TSettings;
}

export interface ExtensionParseContext {
	filePath?: string;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
}

export interface ExtensionMarkdownContext {
	marked: Marked;
	options: BuildOptions;
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
	/**
	 * Mark an HTML fragment produced by a `markdown()` renderer as trusted so
	 * `mdToHtml`'s DOMPurify pass preserves it verbatim (requires `rawHtml` permission).
	 */
	trustHtml: (html: string) => string;
	/** Render inline Markdown (bold, code, links, KaTeX) without block wrappers or heading TOC entries. */
	renderInlineMarkdown: (markdown: string) => string;
}

export interface ExtensionEmbedInput {
	src: string;
	alt?: string;
	title?: string;
	location?: SourceLocation;
}

export interface ExtensionEmbedContext {
	options: BuildOptions;
	settings: Record<string, unknown>;
	projectRoot?: string;
	lesson?: Lesson;
	warn: (message: string, location?: SourceLocation) => void;
}

export type ExtensionEmbedHandler = (
	embed: ExtensionEmbedInput,
	ctx: ExtensionEmbedContext,
) =>
	| ExtensionBlock
	| Block
	| null
	| undefined
	| Promise<ExtensionBlock | Block | null | undefined>;

export interface ExtensionLessonBadge {
	readonly id?: string;
	readonly label: string;
	readonly pluralLabel?: string;
	readonly count?: number;
	readonly title?: string;
	readonly icon?: string;
	readonly minutes?: number;
	readonly summaryLabel?: string;
}

export interface ExtensionLessonBadgeContext {
	options: BuildOptions;
	settings: Record<string, unknown>;
	projectRoot?: string;
}

export interface ExtensionThemeDefinition {
	readonly label?: string;
	readonly css?: string;
	readonly tokens?: Record<string, string>;
	readonly darkTokens?: Record<string, string>;
}

export interface ExtensionCliContext {
	projectRoot: string;
	settings: Record<string, unknown>;
	config: Record<string, unknown>;
}

export interface ExtensionCliCommand {
	readonly name: string;
	readonly description: string;
	readonly usage?: string;
	run(
		args: string[],
		ctx: ExtensionCliContext,
	): void | number | Promise<undefined | number> | Promise<void>;
}

export interface MrmdExtension<TSettings = Record<string, unknown>> {
	readonly name: string;
	readonly apiVersion?: number;
	/** Execution order bucket relative to normal extensions. */
	readonly enforce?: "pre" | "post";
	/** Other extension names that must load and run before this extension. */
	readonly dependsOn?: readonly string[];
	/**
	 * Optional capability list. Standard hook permissions are derived automatically;
	 * list `"rawHtml"` when the extension emits trusted custom markup.
	 */
	readonly permissions?: readonly ExtensionPermission[];
	/** Optional schema validating extension settings passed via `mrmd.config.json`. */
	readonly settings?: SchemaLike<TSettings>;

	/** Optional async initialization called when the extension is loaded (including each dev rebuild). */
	setup?(ctx: ExtensionSetupContext<TSettings>): void | Promise<void>;

	/** Transform raw Markdown source before frontmatter and block parsing. */
	beforeParse?(
		source: string,
		ctx: ExtensionParseContext,
	): string | undefined | Promise<string | undefined>;

	/**
	 * Register native `marked` extensions (tokenizers, renderers, hooks) for every
	 * Markdown render, including blocks nested inside callouts, columns, and lists.
	 */
	markdown?(
		ctx: ExtensionMarkdownContext,
	): MarkedExtension | MarkedExtension[] | undefined;

	/**
	 * Embed handlers keyed by lowercase file suffix (e.g. `".ts"`, `".quiz.md"`, `".cards.json"`).
	 * Longest matching suffix wins.
	 */
	embeds?: Record<string, ExtensionEmbedHandler>;

	/** Block renderers keyed by block type (handler object or function shorthand). */
	// biome-ignore lint/suspicious/noExplicitAny: block handlers accept narrowed block/prop types per key
	blocks?: Record<string, ExtensionBlockEntry<any, any>>;

	/** Transform a parsed lesson AST before rendering. */
	transformLesson?(
		lesson: Lesson,
		ctx: ExtensionTransformContext,
	): Lesson | undefined | Promise<Lesson | undefined>;

	/** Transform a parsed chapter AST before rendering. */
	transformChapter?(
		chapter: Chapter,
		ctx: ExtensionTransformContext,
	): Chapter | undefined | Promise<Chapter | undefined>;

	/** Contribute lesson badges/metadata chips for chapter indices and lesson headers. */
	lessonBadges?(
		lesson: Lesson,
		ctx: ExtensionLessonBadgeContext,
	): readonly ExtensionLessonBadge[] | undefined;

	/** Optional user-activated item(s) displayed in mr-md's right-side extension bar. */
	activityBar?: ExtensionActivityItem | readonly ExtensionActivityItem[];

	/** Inject HTML into named page slots. */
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

	/** When `true`, custom `layout` / `chapterLayout` hooks opt into SPA navigation. */
	readonly spaLayout?: boolean;

	/** Post-process final rendered HTML for a lesson or chapter page. */
	transformHtml?(
		html: string,
		ctx: ExtensionHtmlContext,
	): string | Promise<string>;

	/** Path(s) to CSS files (resolved relative to extension package/file) to copy & link. */
	styles?: string[];

	/** Custom themes/palettes keyed by lowercase theme ID (`/^[a-z0-9][a-z0-9-]*$/`). */
	themes?: Record<string, ExtensionThemeDefinition>;

	/** Path to a browser JS/TS entry file to bundle/copy into out/assets/ext/. */
	clientEntry?: string;

	/** Emit extra files into outDir after build completes. */
	buildEnd?(ctx: ExtensionBuildContext): void | Promise<void>;

	/** Register extension-provided CLI subcommands. */
	commands?: readonly ExtensionCliCommand[];

	/** Attach dev-server HTTP routes and HMR broadcasts during `mr-md dev`. */
	configureServer?(
		server: ExtensionDevServer,
	):
		| undefined
		| void
		| (() => void | Promise<void>)
		| Promise<undefined | void | (() => void | Promise<void>)>;
}
