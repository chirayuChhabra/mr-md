import { createHash, randomUUID } from "node:crypto";
import {
	lstatSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import type { Marked, MarkedExtension } from "marked";
import { logger } from "../cli/logger.js";
import { renderMarkdown } from "../renderer/blocks/markdown.js";
import { escAttr, escHtml } from "../renderer/blocks/utils.js";
import { mdInline } from "../renderer/markdown/sanitize.js";
import type { NavItem } from "../renderer/utils.js";
import type {
	Block,
	BuildOptions,
	Chapter,
	ExtensionBlock,
	Lesson,
} from "../types.js";
import { ExtensionBuildCache } from "./cache.js";
import { orderExtensions } from "./order.js";
import { formatSchemaIssues, validateSchema } from "./schema.js";
import {
	assertPermission,
	deriveExtensionPermissions,
	sanitizeExtensionHeadHtml,
	sanitizeExtensionHtml,
	sanitizeOptionalExtensionIcon,
	shouldSanitizeExtensionHtml,
	validateDeclaredPermissions,
} from "./security.js";
import {
	type Diagnostic,
	type ExtensionAsset,
	type ExtensionBlockEntry,
	type ExtensionBlockHandler,
	type ExtensionBlockRenderOutput,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionCliContext,
	type ExtensionDevServer,
	type ExtensionEmbedHandler,
	type ExtensionEmbedInput,
	type ExtensionHtmlContext,
	type ExtensionLessonBadge,
	type ExtensionParseContext,
	type ExtensionPermission,
	type ExtensionSecurityPolicy,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	type ExtensionThemeDefinition,
	MRMD_EXTENSION_API_VERSION,
	MRMD_MIN_EXTENSION_API_VERSION,
	type MrmdExtension,
	type SourceLocation,
} from "./types.js";

export interface LoadedExtension {
	extension: MrmdExtension;
	/** Base directory on disk where this extension lives (for resolving styles/clientEntry). */
	baseDir?: string;
	builtin?: boolean;
	/** Capabilities derived from hooks + declared permissions. */
	derivedPermissions?: ExtensionPermission[];
	/** Validated extension settings from `mrmd.config.json`. */
	settings?: Record<string, unknown>;
	/** Project root where this extension was loaded. */
	projectRoot?: string;
}

export interface ResolvedExtensionActivityItem {
	readonly extensionName: string;
	readonly id: string;
	readonly label: string;
	readonly icon: string;
	readonly order: number;
}

export interface ResolvedExtensionLessonBadge extends ExtensionLessonBadge {
	readonly extensionName: string;
}

export interface ResolvedExtensionTheme {
	readonly id: string;
	readonly extensionName: string;
	readonly label: string;
	readonly css?: string;
	readonly tokens?: Record<string, string>;
	readonly darkTokens?: Record<string, string>;
}

export interface ResolvedExtensionCliCommand {
	readonly extensionName: string;
	readonly name: string;
	readonly description: string;
	readonly usage?: string;
	readonly settings: Record<string, unknown>;
	readonly projectRoot?: string;
	run(args: string[], ctx: ExtensionCliContext): Promise<undefined | number>;
}

const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const CSS_VAR_KEY_PATTERN = /^--[a-zA-Z0-9_-]+$/;
const UNSAFE_CSS_VALUE_PATTERN =
	/[;{}<>\r\n\0]|expression\s*\(|javascript\s*:|@import/i;

function validateThemeTokens(
	extName: string,
	themeId: string,
	tokens: Record<string, string>,
): Record<string, string> {
	const validated: Record<string, string> = {};
	for (const [key, value] of Object.entries(tokens)) {
		if (!CSS_VAR_KEY_PATTERN.test(key)) {
			throw new Error(
				`Extension "${extName}" theme "${themeId}" defines invalid CSS variable key "${key}" (must match /^--[a-zA-Z0-9_-]+$/)`,
			);
		}
		if (
			typeof value !== "string" ||
			!value.trim() ||
			UNSAFE_CSS_VALUE_PATTERN.test(value)
		) {
			throw new Error(
				`Extension "${extName}" theme "${themeId}" defines unsafe CSS value for "${key}"`,
			);
		}
		validated[key] = value.trim();
	}
	return validated;
}

function validateThemeDefinition(
	extName: string,
	themeId: string,
	def: ExtensionThemeDefinition,
): {
	tokens?: Record<string, string>;
	darkTokens?: Record<string, string>;
	css?: string;
} {
	if (!THEME_ID_PATTERN.test(themeId)) {
		throw new Error(
			`Extension "${extName}" defines invalid theme ID "${themeId}" (must match /^[a-z0-9][a-z0-9-]*$/)`,
		);
	}
	if (!def || typeof def !== "object") {
		throw new Error(
			`Extension "${extName}" theme "${themeId}" must be an object`,
		);
	}
	const tokens = def.tokens
		? validateThemeTokens(extName, themeId, def.tokens)
		: undefined;
	const darkTokens = def.darkTokens
		? validateThemeTokens(extName, themeId, def.darkTokens)
		: undefined;
	const css =
		typeof def.css === "string"
			? def.css.replace(/<\/style/gi, "<\\/style")
			: undefined;
	return { tokens, darkTokens, css };
}

function normalizeEmbedSrc(src: string): string {
	return src.split(/[?#]/, 1)[0].trim().toLowerCase();
}

const MIME_BY_EXT: Record<string, string> = {
	".wasm": "application/wasm",
	".json": "application/json",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
	".css": "text/css",
	".js": "application/javascript",
	".mjs": "application/javascript",
	".txt": "text/plain",
	".woff2": "font/woff2",
	".woff": "font/woff",
};

const EXECUTABLE_ASSET_EXTS = new Set([
	".html",
	".htm",
	".xhtml",
	".shtml",
	".mhtml",
	".mht",
	".svg",
	".svgz",
	".xml",
	".xsl",
	".xslt",
	".js",
	".mjs",
	".cjs",
]);

const RESERVED_EXTENSION_NAMES = new Set([
	"__proto__",
	"constructor",
	"prototype",
	"toString",
	"valueOf",
]);

function guessMimeType(fileName: string): string {
	const ext = path.extname(fileName).toLowerCase();
	return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function sanitizeAssetSegment(raw: string): string {
	const replaced = raw.replace(/[^a-zA-Z0-9._-]+/g, "-");
	let start = 0;
	let end = replaced.length;
	while (start < end && replaced.charCodeAt(start) === 45) start += 1;
	while (end > start && replaced.charCodeAt(end - 1) === 45) end -= 1;
	const cleaned = replaced.slice(start, end);
	return !cleaned || cleaned === "." || cleaned === ".." ? "ext" : cleaned;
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

function formatLocation(loc?: SourceLocation): string {
	if (!loc) return "";
	const parts: string[] = [];
	if (loc.file) parts.push(loc.file);
	if (typeof loc.line === "number") {
		parts.push(
			typeof loc.column === "number"
				? `${loc.line}:${loc.column}`
				: String(loc.line),
		);
	}
	return parts.join(":");
}

function normalizeBlockHandler(
	entry: ExtensionBlockEntry<Block, unknown>,
): ExtensionBlockHandler<Block, unknown> {
	if (typeof entry === "function") {
		return { render: entry };
	}
	return entry;
}

function normalizeBlockOutput(
	output: ExtensionBlockRenderOutput,
): ExtensionBlockRenderResult {
	if (typeof output === "string") {
		return { html: output };
	}
	return output;
}

function findOpeningTagEnd(html: string, startIndex: number): number {
	let quote: '"' | "'" | null = null;
	for (let i = startIndex; i < html.length; i++) {
		const ch = html[i];
		if (quote) {
			if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}
		if (ch === ">") return i;
	}
	return -1;
}

const VOID_HTML_TAGS = new Set([
	"area",
	"base",
	"br",
	"col",
	"embed",
	"hr",
	"img",
	"input",
	"link",
	"meta",
	"param",
	"source",
	"track",
	"wbr",
]);

const NON_TEMPLATE_HOST_TAGS = new Set([
	...VOID_HTML_TAGS,
	"svg",
	"math",
	"textarea",
	"title",
	"script",
	"style",
	"iframe",
	"xmp",
]);

interface ParsedAttr {
	name: string;
	raw: string;
}

function parseOpeningTagAttrs(header: string): {
	attrs: ParsedAttr[];
	selfClosing: boolean;
} {
	const attrs: ParsedAttr[] = [];
	let i = 0;
	const len = header.length;
	let selfClosing = false;

	while (i < len) {
		while (i < len && /\s/.test(header[i])) i++;
		if (i >= len) break;
		if (header[i] === "/") {
			const rest = header.slice(i + 1).trim();
			if (rest === "") {
				selfClosing = true;
				break;
			}
			i++;
			continue;
		}
		const start = i;
		while (i < len && !/[\s=/>]/.test(header[i])) i++;
		const name = header.slice(start, i);
		if (!name) {
			i++;
			continue;
		}
		let j = i;
		while (j < len && /\s/.test(header[j])) j++;
		if (j < len && header[j] === "=") {
			j++;
			while (j < len && /\s/.test(header[j])) j++;
			if (j < len && (header[j] === '"' || header[j] === "'")) {
				const quote = header[j++];
				while (j < len && header[j] !== quote) j++;
				if (j < len) j++;
			} else {
				while (j < len && !/[\s>]/.test(header[j])) j++;
			}
			attrs.push({ name, raw: header.slice(start, j) });
			i = j;
		} else {
			attrs.push({ name, raw: name });
			i = j;
		}
	}
	return { attrs, selfClosing };
}

function isSingleRootElement(html: string): boolean {
	const trimmed = html.trim();
	const openMatch = trimmed.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
	if (!openMatch) return false;
	const rootTag = openMatch[1].toLowerCase();
	const openEnd = findOpeningTagEnd(trimmed, openMatch[0].length);
	if (openEnd === -1) return false;
	const { selfClosing } = parseOpeningTagAttrs(
		trimmed.slice(openMatch[0].length, openEnd),
	);
	if (selfClosing || VOID_HTML_TAGS.has(rootTag)) {
		return openEnd === trimmed.length - 1;
	}

	let depth = 1;
	let pos = openEnd + 1;
	while (pos < trimmed.length) {
		if (trimmed.startsWith("<!--", pos)) {
			const endComment = trimmed.indexOf("-->", pos + 4);
			pos = endComment === -1 ? trimmed.length : endComment + 3;
			continue;
		}
		const lt = trimmed.indexOf("<", pos);
		if (lt === -1) break;
		if (trimmed.startsWith("<!--", lt)) {
			const endComment = trimmed.indexOf("-->", lt + 4);
			pos = endComment === -1 ? trimmed.length : endComment + 3;
			continue;
		}
		const closeMatch = trimmed.slice(lt).match(/^<\/([a-z][a-z0-9-]*)\s*>/i);
		if (closeMatch) {
			const tagName = closeMatch[1].toLowerCase();
			const endPos = lt + closeMatch[0].length;
			if (tagName === rootTag) {
				depth--;
				if (depth === 0) {
					return endPos === trimmed.length;
				}
			}
			pos = endPos;
			continue;
		}
		const nestedOpen = trimmed
			.slice(lt)
			.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
		if (nestedOpen) {
			const tagName = nestedOpen[1].toLowerCase();
			const endIdx = findOpeningTagEnd(trimmed, lt + nestedOpen[0].length);
			if (endIdx === -1) return false;
			if (tagName === rootTag) {
				const parsed = parseOpeningTagAttrs(
					trimmed.slice(lt + nestedOpen[0].length, endIdx),
				);
				if (!parsed.selfClosing && !VOID_HTML_TAGS.has(tagName)) {
					depth++;
				}
			}
			pos = endIdx + 1;
			continue;
		}
		pos = lt + 1;
	}
	return false;
}

function injectRootAttributes(
	html: string,
	attrs: Record<string, string>,
	forceKeys: ReadonlySet<string> = new Set(),
): string {
	const entries = Object.entries(attrs).filter(([, v]) => v !== "");
	if (entries.length === 0) return html;
	const trimmed = html.trimStart();
	const leadingWs = html.slice(0, html.length - trimmed.length);
	const tagMatch = trimmed.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
	if (!tagMatch || !isSingleRootElement(trimmed)) {
		const attrStr = entries.map(([k, v]) => `${k}="${escAttr(v)}"`).join(" ");
		return `<div ${attrStr}>${html}</div>`;
	}
	const tagEnd = findOpeningTagEnd(trimmed, tagMatch[0].length);
	if (tagEnd === -1) return html;
	const parsed = parseOpeningTagAttrs(
		trimmed.slice(tagMatch[0].length, tagEnd),
	);
	const lowerForce = new Set(Array.from(forceKeys, (k) => k.toLowerCase()));
	const keptAttrs = parsed.attrs.filter(
		(a) => !lowerForce.has(a.name.toLowerCase()),
	);
	const existingNames = new Set(keptAttrs.map((a) => a.name.toLowerCase()));
	let changed = keptAttrs.length !== parsed.attrs.length;
	for (const [k, v] of entries) {
		const lower = k.toLowerCase();
		if (!existingNames.has(lower)) {
			keptAttrs.push({ name: k, raw: `${k}="${escAttr(v)}"` });
			existingNames.add(lower);
			changed = true;
		}
	}
	if (!changed) return html;
	const attrStr = keptAttrs.map((a) => a.raw).join(" ");
	const suffix = parsed.selfClosing ? " /" : "";
	return `${leadingWs}${tagMatch[0]}${attrStr ? ` ${attrStr}` : ""}${suffix}${trimmed.slice(tagEnd)}`;
}

function embedPhoneViewTemplate(html: string, phoneHtml: string): string {
	const safePhone = phoneHtml.replace(/<\/template/gi, "<\\/template");
	const templateTag = `<template data-mrmd-phone-view="true">${safePhone}</template>`;
	const trimmed = html.trim();
	const rootMatch = trimmed.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
	const rootTag = rootMatch?.[1].toLowerCase();
	if (
		rootTag &&
		!NON_TEMPLATE_HOST_TAGS.has(rootTag) &&
		isSingleRootElement(trimmed)
	) {
		const closeMatch = trimmed.match(/<\/([a-z][a-z0-9-]*)\s*>$/i);
		if (closeMatch && closeMatch.index !== undefined) {
			return (
				trimmed.slice(0, closeMatch.index) +
				templateTag +
				trimmed.slice(closeMatch.index)
			);
		}
	}
	return `<div data-mrmd-phone-host="true">${html}${templateTag}</div>`;
}

function safeJsonPropsAttr(props: unknown): string | undefined {
	if (!props || typeof props !== "object" || Array.isArray(props)) {
		return undefined;
	}
	const keys = Object.keys(props as Record<string, unknown>);
	if (keys.length === 0) return undefined;
	try {
		return JSON.stringify(props);
	} catch {
		return undefined;
	}
}

function sanitizeNavId(raw: string): string {
	const cleaned = String(raw ?? "")
		.trim()
		.replace(/[^a-zA-Z0-9_:-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned || "section";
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
	private extensions: LoadedExtension[] = [];
	private readonly extensionNames = new Set<string>();
	private readonly builtinBlockNames = new Set<string>();
	private readonly blockHandlers = new Map<
		string,
		{ owner: string; handler: ExtensionBlockHandler<Block, unknown> }
	>();
	private readonly islandEntryHrefs = new Map<string, string>();
	private readonly emittedAssets = new Map<string, ExtensionAsset>();
	private readonly diagnostics: Diagnostic[] = [];
	private readonly hookTimings = new Map<string, Record<string, number>>();
	private readonly buildCache: ExtensionBuildCache;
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

	constructor(
		securityPolicy?: ExtensionSecurityPolicy,
		buildCache: ExtensionBuildCache = new ExtensionBuildCache(),
	) {
		this.securityPolicy = securityPolicy;
		this.buildCache = buildCache;
	}

	private recordTiming(extName: string, hook: string, startMs: number): void {
		const elapsed = Math.max(0, performance.now() - startMs);
		let rec = this.hookTimings.get(extName);
		if (!rec) {
			rec = Object.create(null) as Record<string, number>;
			this.hookTimings.set(extName, rec);
		}
		rec[hook] = (rec[hook] ?? 0) + elapsed;
	}

	getHookTimings(): Record<string, Record<string, number>> {
		const out = Object.create(null) as Record<string, Record<string, number>>;
		for (const [extName, timings] of this.hookTimings.entries()) {
			out[extName] = { ...timings };
		}
		return out;
	}

	getDiagnostics(): readonly Diagnostic[] {
		return this.diagnostics;
	}

	clearDiagnostics(): void {
		this.diagnostics.length = 0;
	}

	recordDiagnostic(diagnostic: Diagnostic, options?: BuildOptions): void {
		this.diagnostics.push(diagnostic);
		options?.diagnostics?.push(diagnostic);
	}

	setIslandEntryHref(
		extensionName: string,
		blockName: string,
		href: string,
	): void {
		this.islandEntryHrefs.set(`${extensionName}\0${blockName}`, href);
	}

	getIslandEntryHref(
		extensionName: string,
		blockName: string,
	): string | undefined {
		return this.islandEntryHrefs.get(`${extensionName}\0${blockName}`);
	}

	emitDynamicAsset(
		ownerName: string,
		name: string,
		content: string | Uint8Array,
		standalone = false,
	): string {
		const ownerLoaded = this.extensions.find(
			(loaded) => loaded.extension.name === ownerName,
		);
		if (!ownerLoaded) {
			throw new Error(
				`Cannot emit asset "${name}": unknown extension "${ownerName}"`,
			);
		}
		if (!ownerLoaded.builtin) {
			assertPermission(
				ownerLoaded.extension,
				"assets",
				"emitAsset",
				this.securityPolicy,
				false,
			);
		}
		if (!name || typeof name !== "string") {
			throw new Error("emitAsset name must be a non-empty string");
		}
		const trimmed = name.trim().replace(/^(?:\.\/)+/, "");
		if (
			!trimmed ||
			trimmed.includes("\0") ||
			trimmed.includes("\\") ||
			path.isAbsolute(trimmed) ||
			trimmed
				.split("/")
				.some((seg) => seg === ".." || seg === "." || seg === "")
		) {
			throw new Error(`Invalid asset name "${name}": path escapes output`);
		}
		const ext = path.extname(trimmed);
		if (ext && !/^\.[a-z0-9]+$/i.test(ext)) {
			throw new Error(
				`Invalid asset extension "${ext}" in "${name}": only alphanumeric extensions are allowed`,
			);
		}
		if (
			ext &&
			EXECUTABLE_ASSET_EXTS.has(ext.toLowerCase()) &&
			!ownerLoaded.builtin
		) {
			assertPermission(
				ownerLoaded.extension,
				"scripts",
				`emitAsset(${ext})`,
				this.securityPolicy,
				false,
			);
		}
		const bytes =
			typeof content === "string"
				? Buffer.from(content, "utf8")
				: Buffer.from(content);
		const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
		const stem = path.basename(trimmed, ext);
		const rawDir = path.dirname(trimmed);
		const safeDir =
			rawDir && rawDir !== "."
				? rawDir
						.split("/")
						.filter(Boolean)
						.map((seg) => sanitizeAssetSegment(seg))
						.join("/")
				: "";
		const hashedBase = `${sanitizeAssetSegment(stem)}-${hash}${ext.toLowerCase()}`;
		const relSubPath = safeDir ? `${safeDir}/${hashedBase}` : hashedBase;
		const extId = sanitizeAssetSegment(ownerName);
		const href = `assets/ext/${extId}/${relSubPath}`;
		const mimeType = guessMimeType(hashedBase);

		const asset: ExtensionAsset = {
			kind: "asset",
			href,
			mimeType,
			...(typeof content === "string"
				? { inlineContent: content }
				: { binaryContent: new Uint8Array(bytes) }),
		};
		this.emittedAssets.set(href, asset);

		if (standalone) {
			return `data:${mimeType};base64,${bytes.toString("base64")}`;
		}
		return href;
	}

	getEmittedAssets(): ExtensionAsset[] {
		return Array.from(this.emittedAssets.values());
	}

	flushEmittedAssets(outDir: string): void {
		if (this.emittedAssets.size === 0) return;
		mkdirSync(outDir, { recursive: true });
		const realOutDir = realpathSync(outDir);
		for (const asset of this.emittedAssets.values()) {
			const dest = path.resolve(realOutDir, asset.href);
			const rel = path.relative(realOutDir, dest);
			if (
				rel === ".." ||
				rel.startsWith(`..${path.sep}`) ||
				path.isAbsolute(rel)
			) {
				throw new Error(
					`Emitted asset escapes output directory: ${asset.href}`,
				);
			}
			const data =
				asset.binaryContent !== undefined
					? Buffer.from(asset.binaryContent)
					: Buffer.from(asset.inlineContent ?? "", "utf8");
			const destParent = path.dirname(dest);
			mkdirSync(destParent, { recursive: true });
			const realParent = realpathSync(destParent);
			const parentRel = path.relative(realOutDir, realParent);
			if (
				parentRel === ".." ||
				parentRel.startsWith(`..${path.sep}`) ||
				path.isAbsolute(parentRel)
			) {
				throw new Error(
					`Emitted asset symlink escapes output directory: ${asset.href}`,
				);
			}
			// Guard against pre-existing symlinks (including dangling symlinks) at dest.
			let destExists = false;
			try {
				const st = lstatSync(dest);
				if (st.isSymbolicLink()) {
					throw new Error(
						`Emitted asset target cannot be a symlink: ${asset.href}`,
					);
				}
				destExists = true;
			} catch (err) {
				if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
					throw err;
				}
			}
			if (destExists && readFileSync(dest).equals(data)) {
				continue;
			}
			writeFileSync(dest, data);
		}
	}

	getSecurityPolicy(): ExtensionSecurityPolicy | undefined {
		return this.securityPolicy;
	}

	assertValidExtension(
		extension: MrmdExtension,
		{ builtin = false }: { builtin?: boolean } = {},
	): string {
		if (typeof extension.name !== "string") {
			throw new Error("Extension name must be a non-empty string");
		}
		const trimmedName = extension.name.trim();
		if (!trimmedName) {
			throw new Error("Extension name must be a non-empty string");
		}
		if (RESERVED_EXTENSION_NAMES.has(trimmedName)) {
			throw new Error(
				`Reserved extension name is not allowed: "${trimmedName}"`,
			);
		}
		if (!builtin && trimmedName === "@mr-md/stdlib") {
			throw new Error(
				`Extension name "${trimmedName}" is reserved for built-in extensions`,
			);
		}
		if (this.extensionNames.has(trimmedName)) {
			throw new Error(`Duplicate extension name: "${trimmedName}"`);
		}
		const version = extension.apiVersion ?? MRMD_EXTENSION_API_VERSION;
		if (
			typeof version !== "number" ||
			!Number.isInteger(version) ||
			version < MRMD_MIN_EXTENSION_API_VERSION ||
			version > MRMD_EXTENSION_API_VERSION
		) {
			throw new Error(
				`Extension "${trimmedName}" targets API v${String(version)}, supported range is v${MRMD_MIN_EXTENSION_API_VERSION}..v${MRMD_EXTENSION_API_VERSION}`,
			);
		}
		validateDeclaredPermissions(extension);
		if (extension.themes) {
			for (const [themeId, def] of Object.entries(extension.themes)) {
				validateThemeDefinition(trimmedName, themeId, def);
			}
		}
		return trimmedName;
	}

	private rebuildBlockHandlerIndex(): void {
		this.blockHandlers.clear();
		this.builtinBlockNames.clear();
		for (const loaded of this.extensions) {
			const { extension, builtin } = loaded;
			const trimmedName = extension.name;
			if (!extension.blocks) continue;
			for (const [blockName, rawHandler] of Object.entries(extension.blocks)) {
				if (!builtin) {
					assertPermission(
						extension,
						"blocks",
						`blocks.${blockName}`,
						this.securityPolicy,
						false,
					);
				}
				if (builtin) {
					this.builtinBlockNames.add(blockName);
				}
				const existing = this.blockHandlers.get(blockName);
				if (
					!builtin &&
					this.builtinBlockNames.has(blockName) &&
					this.securityPolicy?.mode &&
					this.securityPolicy.mode !== "trusted"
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
				this.blockHandlers.set(blockName, {
					owner: trimmedName,
					handler: normalizeBlockHandler(rawHandler),
				});
			}
		}
	}

	register(
		extension: MrmdExtension,
		baseDir?: string,
		options: {
			builtin?: boolean;
			settings?: Record<string, unknown>;
			projectRoot?: string;
		} = {},
	): void {
		const trimmedName = this.assertValidExtension(extension, {
			builtin: options.builtin,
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
			derivedPermissions: deriveExtensionPermissions(normalizedExt),
			settings: options.settings ?? {},
			projectRoot: options.projectRoot,
		});
		this.markdownParserCache = new WeakMap();
		try {
			this.rebuildBlockHandlerIndex();
		} catch (error) {
			this.extensions.pop();
			this.extensionNames.delete(trimmedName);
			this.rebuildBlockHandlerIndex();
			throw error;
		}
	}

	/**
	 * Re-sort all registered extensions by `enforce` and `dependsOn`.
	 * Validates missing and circular dependencies.
	 */
	sortExtensions(): void {
		this.extensions = orderExtensions(this.extensions);
		this.markdownParserCache = new WeakMap();
		this.rebuildBlockHandlerIndex();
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

	getBlockHandler(
		block: Block,
	): ExtensionBlockHandler<Block, unknown> | undefined {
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

	hasNonSpaCustomLayout(): boolean {
		return this.extensions.some(
			({ extension }) =>
				(typeof extension.layout === "function" ||
					typeof extension.chapterLayout === "function") &&
				extension.spaLayout !== true,
		);
	}

	private getMatchingEmbedEntries(src: string): Array<{
		loaded: LoadedExtension;
		suffix: string;
		handler: ExtensionEmbedHandler;
		order: number;
	}> {
		const normalizedSrc = normalizeEmbedSrc(src);
		if (!normalizedSrc) return [];
		const matches: Array<{
			loaded: LoadedExtension;
			suffix: string;
			handler: ExtensionEmbedHandler;
			order: number;
		}> = [];
		let order = 0;
		for (const loaded of this.extensions) {
			const embeds = loaded.extension.embeds;
			if (!embeds) continue;
			for (const [rawSuffix, handler] of Object.entries(embeds)) {
				const suffix = rawSuffix.trim().toLowerCase();
				if (!suffix || typeof handler !== "function") continue;
				if (normalizedSrc.endsWith(suffix)) {
					matches.push({ loaded, suffix, handler, order: order++ });
				}
			}
		}
		// Longest suffix wins (e.g. `.quiz.md` beats `.md`); ties preserve registration order.
		matches.sort(
			(a, b) => b.suffix.length - a.suffix.length || a.order - b.order,
		);
		return matches;
	}

	hasEmbedHandler(src: string): boolean {
		return this.getMatchingEmbedEntries(src).length > 0;
	}

	async matchEmbed(
		embed: ExtensionEmbedInput,
		options: BuildOptions,
		lesson?: Lesson,
	): Promise<ExtensionBlock | Block | undefined> {
		const matches = this.getMatchingEmbedEntries(embed.src);
		if (matches.length === 0) return undefined;
		const defaultLoc: SourceLocation | undefined =
			embed.location ??
			(lesson?.sourceFile ? { file: lesson.sourceFile } : undefined);

		for (const { loaded, suffix, handler } of matches) {
			const { extension, builtin, settings, projectRoot } = loaded;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"parse",
					`embeds["${suffix}"]`,
					this.securityPolicy,
					builtin,
				);
				const result = await handler(embed, {
					options,
					settings: settings ?? {},
					projectRoot,
					lesson,
					warn: (message, warnLoc) => {
						const loc = warnLoc ?? defaultLoc;
						this.recordDiagnostic(
							{
								severity: "warning",
								code: "EXTENSION_WARNING",
								message,
								extension: extension.name,
								...loc,
							},
							options,
						);
						const locStr = formatLocation(loc);
						logger.warn(
							`  ⚠ [${extension.name}]${locStr ? ` ${locStr}:` : ""} ${message}`,
						);
					},
				});
				if (result !== null && result !== undefined) {
					return result;
				}
			} catch (error) {
				throw wrapExtensionError(extension.name, `embeds["${suffix}"]`, error);
			} finally {
				this.recordTiming(extension.name, "embeds", start);
			}
		}
		return undefined;
	}

	collectLessonBadges(
		lesson: Lesson,
		options: BuildOptions,
	): ResolvedExtensionLessonBadge[] {
		const collected: ResolvedExtensionLessonBadge[] = [];
		for (const { extension, builtin, settings, projectRoot } of this
			.extensions) {
			if (!extension.lessonBadges) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"ast",
					"lessonBadges",
					this.securityPolicy,
					builtin,
				);
				const items = extension.lessonBadges(lesson, {
					options,
					settings: settings ?? {},
					projectRoot,
				});
				if (!items || !Array.isArray(items)) continue;
				for (const item of items) {
					if (!item || typeof item.label !== "string" || !item.label.trim()) {
						continue;
					}
					const sanitizedIcon =
						typeof item.icon === "string"
							? sanitizeOptionalExtensionIcon(item.icon)
							: undefined;
					collected.push({
						extensionName: extension.name,
						...(typeof item.id === "string" && item.id.trim()
							? { id: item.id.trim() }
							: {}),
						label: item.label.trim(),
						...(typeof item.pluralLabel === "string" && item.pluralLabel.trim()
							? { pluralLabel: item.pluralLabel.trim() }
							: {}),
						...(typeof item.count === "number" && Number.isFinite(item.count)
							? { count: item.count }
							: {}),
						...(typeof item.title === "string" && item.title.trim()
							? { title: item.title.trim() }
							: {}),
						...(sanitizedIcon ? { icon: sanitizedIcon } : {}),
						...(typeof item.minutes === "number" &&
						Number.isFinite(item.minutes)
							? { minutes: item.minutes }
							: {}),
						...(typeof item.summaryLabel === "string" &&
						item.summaryLabel.trim()
							? { summaryLabel: item.summaryLabel.trim() }
							: {}),
					});
				}
			} catch (error) {
				throw wrapExtensionError(extension.name, "lessonBadges", error);
			} finally {
				this.recordTiming(extension.name, "lessonBadges", start);
			}
		}
		return collected;
	}

	getThemes(): ResolvedExtensionTheme[] {
		const byId = new Map<string, ResolvedExtensionTheme>();
		for (const { extension, builtin } of this.extensions) {
			if (!extension.themes) continue;
			for (const [themeId, def] of Object.entries(extension.themes)) {
				try {
					assertPermission(
						extension,
						"assets",
						`themes["${themeId}"]`,
						this.securityPolicy,
						builtin,
					);
					const validated = validateThemeDefinition(
						extension.name,
						themeId,
						def,
					);
					const existing = byId.get(themeId);
					if (existing && existing.extensionName !== extension.name) {
						logger.warn(
							`Theme "${themeId}" from extension "${existing.extensionName}" is overridden by "${extension.name}"`,
						);
					}
					byId.set(themeId, {
						id: themeId,
						extensionName: extension.name,
						label:
							typeof def.label === "string" && def.label.trim()
								? def.label.trim()
								: themeId,
						...(validated.css !== undefined ? { css: validated.css } : {}),
						...(validated.tokens ? { tokens: validated.tokens } : {}),
						...(validated.darkTokens
							? { darkTokens: validated.darkTokens }
							: {}),
					});
				} catch (error) {
					throw wrapExtensionError(
						extension.name,
						`themes["${themeId}"]`,
						error,
					);
				}
			}
		}
		return Array.from(byId.values());
	}

	renderThemeCss(themeId?: string): string {
		const themes = this.getThemes();
		const selected =
			themeId !== undefined
				? themes.filter((theme) => theme.id === themeId)
				: themes;
		if (selected.length === 0) return "";
		const chunks: string[] = [];
		for (const theme of selected) {
			if (theme.tokens && Object.keys(theme.tokens).length > 0) {
				const decls = Object.entries(theme.tokens)
					.map(([k, v]) => `  ${k}: ${v};`)
					.join("\n");
				chunks.push(
					`html[data-palette="${theme.id}"], .bk-shell[data-palette="${theme.id}"] {\n${decls}\n}`,
				);
			}
			if (theme.darkTokens && Object.keys(theme.darkTokens).length > 0) {
				const decls = Object.entries(theme.darkTokens)
					.map(([k, v]) => `  ${k}: ${v};`)
					.join("\n");
				chunks.push(
					`html[data-palette="${theme.id}"][data-theme="dark"], .bk-shell[data-palette="${theme.id}"][data-theme="dark"] {\n${decls}\n}`,
				);
				chunks.push(
					`@media (prefers-color-scheme: dark) {\n  html[data-palette="${theme.id}"]:not([data-theme="light"]), .bk-shell[data-palette="${theme.id}"]:not([data-theme="light"]) {\n${decls}\n  }\n}`,
				);
			}
			if (theme.css) {
				chunks.push(theme.css.replace(/<\/style/gi, "<\\/style"));
			}
		}
		return chunks.join("\n\n");
	}

	getCommands(): ResolvedExtensionCliCommand[] {
		const byName = new Map<string, ResolvedExtensionCliCommand>();
		for (const { extension, builtin, settings, projectRoot } of this
			.extensions) {
			if (!extension.commands || extension.commands.length === 0) continue;
			try {
				assertPermission(
					extension,
					"build",
					"commands",
					this.securityPolicy,
					builtin,
				);
			} catch (error) {
				throw wrapExtensionError(extension.name, "commands", error);
			}
			for (const cmd of extension.commands) {
				if (
					!cmd ||
					typeof cmd.name !== "string" ||
					!cmd.name.trim() ||
					typeof cmd.run !== "function"
				) {
					logger.warn(
						`Ignoring invalid CLI command from extension "${extension.name}" (non-empty "name" and "run" function are required)`,
					);
					continue;
				}
				const name = cmd.name.trim();
				const existing = byName.get(name);
				if (existing && existing.extensionName !== extension.name) {
					logger.warn(
						`CLI command "${name}" from extension "${existing.extensionName}" is overridden by "${extension.name}"`,
					);
				}
				const extName = extension.name;
				const runFn = cmd.run.bind(cmd);
				byName.set(name, {
					extensionName: extName,
					name,
					description:
						typeof cmd.description === "string" ? cmd.description.trim() : "",
					...(typeof cmd.usage === "string" && cmd.usage.trim()
						? { usage: cmd.usage.trim() }
						: {}),
					settings: settings ?? {},
					projectRoot,
					run: async (args, ctx) => {
						const start = performance.now();
						try {
							const result = await runFn(args, ctx);
							return typeof result === "number" ? result : undefined;
						} catch (error) {
							throw wrapExtensionError(extName, `commands.${name}`, error);
						} finally {
							this.recordTiming(extName, `commands.${name}`, start);
						}
					},
				});
			}
		}
		return Array.from(byName.values());
	}

	findCommand(name: string): ResolvedExtensionCliCommand | undefined {
		const trimmed = name.trim();
		if (!trimmed) return undefined;
		return this.getCommands().find((cmd) => cmd.name === trimmed);
	}

	async beforeParse(
		source: string,
		ctx: ExtensionParseContext,
	): Promise<string> {
		let current = source;
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.beforeParse) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"parse",
					"beforeParse",
					this.securityPolicy,
					builtin,
				);
				const next = await extension.beforeParse(current, {
					...ctx,
					settings: settings ?? {},
				});
				if (typeof next === "string") current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "beforeParse", error);
			} finally {
				this.recordTiming(extension.name, "beforeParse", start);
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
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.markdown) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"parse",
					"markdown",
					this.securityPolicy,
					builtin,
				);
				const trustHtml = (rawHtml: string): string => {
					assertPermission(
						extension,
						"rawHtml",
						"markdown.trustHtml",
						this.securityPolicy,
						builtin,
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
					settings: settings ?? {},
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
			} finally {
				this.recordTiming(extension.name, "markdown", start);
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

	private finalizeBlockResult(
		entry: { owner: string; handler: ExtensionBlockHandler<Block, unknown> },
		key: string,
		index: number,
		validatedProps: Record<string, unknown>,
		rawOutput: ExtensionBlockRenderOutput,
		ownerLoaded: LoadedExtension | undefined,
		nestedNavItems: NavItem[],
	): ExtensionBlockRenderResult {
		const normalized = normalizeBlockOutput(rawOutput);
		const sanitize = Boolean(
			ownerLoaded &&
				shouldSanitizeExtensionHtml(
					ownerLoaded.extension,
					this.securityPolicy,
					ownerLoaded.builtin,
				),
		);
		let html = sanitize
			? sanitizeExtensionHtml(normalized.html)
			: normalized.html;
		const head =
			normalized.head !== undefined
				? sanitize
					? sanitizeExtensionHeadHtml(normalized.head)
					: normalized.head
				: undefined;
		let phone =
			normalized.phone !== undefined
				? sanitize
					? sanitizeExtensionHtml(normalized.phone)
					: normalized.phone
				: undefined;

		// Island Bridge: automatically wire hydration, stable block ID, and validated
		// props whenever the block opts into `island`.
		const rootAttrs: Record<string, string> = {};
		const forcedAttrs = new Set<string>();
		if (entry.handler.island && !ownerLoaded?.builtin) {
			rootAttrs["data-mrmd-ext"] = entry.owner;
			rootAttrs["data-mrmd-island"] = key;
			rootAttrs["data-mrmd-hydrate"] = entry.handler.island.hydrate ?? "load";
			const blockId =
				typeof validatedProps.id === "string" && validatedProps.id.trim()
					? validatedProps.id.trim()
					: `${key}-${index}`;
			rootAttrs["data-mrmd-block-id"] = blockId;
			forcedAttrs.add("data-mrmd-ext");
			forcedAttrs.add("data-mrmd-island");
			forcedAttrs.add("data-mrmd-hydrate");
			const entryHref = this.getIslandEntryHref(entry.owner, key);
			if (entryHref) {
				rootAttrs["data-mrmd-island-entry"] = entryHref;
				forcedAttrs.add("data-mrmd-island-entry");
			}
			const serializedProps = safeJsonPropsAttr(
				normalized.clientProps ?? validatedProps,
			);
			if (serializedProps) {
				rootAttrs["data-mrmd-props"] = serializedProps;
			}
		}
		if (normalized.text) {
			rootAttrs["data-mrmd-search-text"] = normalized.text;
		}
		if (Object.keys(rootAttrs).length > 0 && html.trim()) {
			html = injectRootAttributes(html, rootAttrs, forcedAttrs);
		}
		if (phone !== undefined) {
			if (Object.keys(rootAttrs).length > 0 && phone.trim()) {
				phone = injectRootAttributes(phone, rootAttrs, forcedAttrs);
			}
			html = embedPhoneViewTemplate(html, phone);
		}

		let navItems = normalized.navItems?.map((item) => ({
			...item,
			id: sanitizeNavId(item.id),
		}));
		if (nestedNavItems.length > 0) {
			const merged = [...(navItems ?? [])];
			const seenIds = new Set(merged.map((item) => item.id));
			for (const item of nestedNavItems) {
				const safeId = sanitizeNavId(item.id);
				if (!seenIds.has(safeId)) {
					seenIds.add(safeId);
					merged.push({ ...item, id: safeId });
				}
			}
			navItems = merged;
		}

		return {
			html,
			...(navItems ? { navItems } : {}),
			...(head !== undefined ? { head } : {}),
			...(phone !== undefined ? { phone } : {}),
			...(normalized.text !== undefined ? { text: normalized.text } : {}),
		};
	}

	private prepareBlockRender(
		block: Block,
		index: number,
		options: BuildOptions,
		lesson?: Lesson,
	):
		| {
				earlyResult: ExtensionBlockRenderResult;
		  }
		| {
				entry: {
					owner: string;
					handler: ExtensionBlockHandler<Block, unknown>;
				};
				key: string;
				ownerLoaded: LoadedExtension | undefined;
				nestedNavItems: NavItem[];
				validatedProps: Record<string, unknown>;
				location: SourceLocation | undefined;
				ctx: Parameters<ExtensionBlockHandler<Block, unknown>["render"]>[1];
		  }
		| undefined {
		const key = block.type === "extension" ? block.name : block.type;
		if (block.type === "extension" && this.builtinBlockNames.has(key)) {
			return undefined;
		}
		const entry = this.blockHandlers.get(key);
		if (!entry) return undefined;
		const ownerLoaded = this.extensions.find(
			(loaded) => loaded.extension.name === entry.owner,
		);
		const location: SourceLocation | undefined =
			block.type === "extension"
				? block.location
				: lesson?.sourceFile
					? { file: lesson.sourceFile }
					: undefined;
		const rawProps: Record<string, unknown> =
			block.type === "extension" ? { ...block.props } : {};

		let validatedProps: unknown = rawProps;
		if (entry.handler.props) {
			const parsed = validateSchema(entry.handler.props, rawProps);
			if (!parsed.success) {
				const locStr = formatLocation(location);
				const summary = formatSchemaIssues(parsed.issues);
				const needsBoolHint = /expected boolean, received string/i.test(
					summary,
				);
				const needsNumHint = /expected number, received string/i.test(summary);
				const hint = needsBoolHint
					? ' (Markdown props arrive as strings; transform "true"/"false" explicitly — avoid z.coerce.boolean() which turns "false" into true.)'
					: needsNumHint
						? " (Markdown props arrive as strings; use z.coerce.number() in your props schema.)"
						: "";
				const msg = locStr
					? `Invalid props for "${key}" at ${locStr}: ${summary}${hint}`
					: `Invalid props for "${key}": ${summary}${hint}`;
				const isSoft = options.isDev === true || options.strict === false;
				this.recordDiagnostic(
					{
						severity: isSoft ? "warning" : "error",
						code: "INVALID_BLOCK_PROPS",
						message: msg,
						extension: entry.owner,
						...location,
					},
					options,
				);
				if (!isSoft) {
					throw new Error(msg);
				}
				logger.warn(`  ⚠ ${msg}`);
				return {
					earlyResult: {
						html: `<div class="bk-callout bk-callout--warning" data-mrmd-diagnostic="INVALID_BLOCK_PROPS"><div class="bk-callout-icon"></div><div class="bk-callout-content"><div class="bk-callout-label">Block Props Warning (${escHtml(key)})</div><div class="bk-callout-body"><p>${escHtml(msg)}</p></div></div></div>`,
					},
				};
			}
			validatedProps = parsed.data;
		}

		const nestedNavItems: NavItem[] = [];
		const headingIdCounter = this.getHeadingCounter(options, lesson);
		const standalone = options.standalone !== false;
		const ctx: Parameters<ExtensionBlockHandler<Block, unknown>["render"]>[1] =
			{
				block,
				props: validatedProps as Record<string, unknown>,
				settings: ownerLoaded?.settings ?? {},
				projectRoot: ownerLoaded?.projectRoot,
				index,
				options,
				lesson,
				location,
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
				emitAsset: (name, content) =>
					this.emitDynamicAsset(entry.owner, name, content, standalone),
				cache: <T>(cacheKey: string, compute: () => T | Promise<T>) =>
					this.buildCache.getOrCompute(entry.owner, cacheKey, compute),
				warn: (message, warnLoc) => {
					const loc = warnLoc ?? location;
					this.recordDiagnostic(
						{
							severity: "warning",
							code: "EXTENSION_WARNING",
							message,
							extension: entry.owner,
							...loc,
						},
						options,
					);
					const locStr = formatLocation(loc);
					logger.warn(
						`  ⚠ [${entry.owner}]${locStr ? ` ${locStr}:` : ""} ${message}`,
					);
				},
			};

		return {
			entry,
			key,
			ownerLoaded,
			nestedNavItems,
			validatedProps: validatedProps as Record<string, unknown>,
			location,
			ctx,
		};
	}

	renderBlock(
		block: Block,
		index: number,
		options: BuildOptions,
		lesson?: Lesson,
	): ExtensionBlockRenderResult | undefined {
		const prepared = this.prepareBlockRender(block, index, options, lesson);
		if (!prepared) return undefined;
		if ("earlyResult" in prepared) return prepared.earlyResult;

		const { entry, key, ownerLoaded, nestedNavItems, validatedProps, ctx } =
			prepared;
		const start = performance.now();
		try {
			const rawOutput = entry.handler.render(block, ctx);
			if (
				rawOutput &&
				typeof rawOutput === "object" &&
				"then" in rawOutput &&
				typeof (rawOutput as PromiseLike<unknown>).then === "function"
			) {
				throw new Error(
					`Block "${key}" has an async render() handler. Use renderAsync() / buildProjectAsync() / buildFileAsync().`,
				);
			}
			return this.finalizeBlockResult(
				entry,
				key,
				index,
				validatedProps,
				rawOutput as ExtensionBlockRenderOutput,
				ownerLoaded,
				nestedNavItems,
			);
		} catch (error) {
			throw wrapExtensionError(entry.owner, `blocks.${key}.render`, error);
		} finally {
			this.recordTiming(entry.owner, `blocks.${key}`, start);
		}
	}

	async renderBlockAsync(
		block: Block,
		index: number,
		options: BuildOptions,
		lesson?: Lesson,
	): Promise<ExtensionBlockRenderResult | undefined> {
		const prepared = this.prepareBlockRender(block, index, options, lesson);
		if (!prepared) return undefined;
		if ("earlyResult" in prepared) return prepared.earlyResult;

		const { entry, key, ownerLoaded, nestedNavItems, validatedProps, ctx } =
			prepared;
		const start = performance.now();
		try {
			const rawOutput = await entry.handler.render(block, ctx);
			return this.finalizeBlockResult(
				entry,
				key,
				index,
				validatedProps,
				rawOutput,
				ownerLoaded,
				nestedNavItems,
			);
		} catch (error) {
			throw wrapExtensionError(entry.owner, `blocks.${key}.render`, error);
		} finally {
			this.recordTiming(entry.owner, `blocks.${key}`, start);
		}
	}

	async transformLesson(
		lesson: Lesson,
		options: BuildOptions,
	): Promise<Lesson> {
		let current = lesson;
		const standalone = options.standalone !== false;
		const defaultLoc: SourceLocation | undefined = lesson.sourceFile
			? { file: lesson.sourceFile }
			: undefined;
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.transformLesson) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"ast",
					"transformLesson",
					this.securityPolicy,
					builtin,
				);
				const next = await extension.transformLesson(current, {
					options,
					settings: settings ?? {},
					emitAsset: (name, content) =>
						this.emitDynamicAsset(extension.name, name, content, standalone),
					cache: <T>(key: string, compute: () => T | Promise<T>) =>
						this.buildCache.getOrCompute(extension.name, key, compute),
					warn: (message, loc) => {
						const resolvedLoc = loc ?? defaultLoc;
						this.recordDiagnostic(
							{
								severity: "warning",
								code: "EXTENSION_WARNING",
								message,
								extension: extension.name,
								...resolvedLoc,
							},
							options,
						);
						const locStr = formatLocation(resolvedLoc);
						logger.warn(
							`  ⚠ [${extension.name}]${locStr ? ` ${locStr}:` : ""} ${message}`,
						);
					},
				});
				if (next) current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformLesson", error);
			} finally {
				this.recordTiming(extension.name, "transformLesson", start);
			}
		}
		return current;
	}

	async transformChapter(
		chapter: Chapter,
		options: BuildOptions,
	): Promise<Chapter> {
		let current = chapter;
		const standalone = options.standalone !== false;
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.transformChapter) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"ast",
					"transformChapter",
					this.securityPolicy,
					builtin,
				);
				const next = await extension.transformChapter(current, {
					options,
					settings: settings ?? {},
					emitAsset: (name, content) =>
						this.emitDynamicAsset(extension.name, name, content, standalone),
					cache: <T>(key: string, compute: () => T | Promise<T>) =>
						this.buildCache.getOrCompute(extension.name, key, compute),
					warn: (message, loc) => {
						this.recordDiagnostic(
							{
								severity: "warning",
								code: "EXTENSION_WARNING",
								message,
								extension: extension.name,
								...loc,
							},
							options,
						);
						const locStr = formatLocation(loc);
						logger.warn(
							`  ⚠ [${extension.name}]${locStr ? ` ${locStr}:` : ""} ${message}`,
						);
					},
				});
				if (next) current = next;
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformChapter", error);
			} finally {
				this.recordTiming(extension.name, "transformChapter", start);
			}
		}
		return current;
	}

	getActivityBarItems(): ResolvedExtensionActivityItem[] {
		const resolved: ResolvedExtensionActivityItem[] = [];
		const seen = new Set<string>();
		for (const { extension, builtin } of this.extensions) {
			// Built-in stdlib extensions never appear in the user extension bar.
			if (builtin) continue;
			if (!extension.activityBar) continue;
			try {
				assertPermission(
					extension,
					"slots",
					"activityBar",
					this.securityPolicy,
					builtin,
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
		for (const { extension, builtin, settings } of this.extensions) {
			const fn = extension.slots?.[slot];
			if (!fn) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"slots",
					`slots.${slot}`,
					this.securityPolicy,
					builtin,
				);
				const html = fn({ ...ctx, settings: settings ?? {} });
				if (html) {
					const sanitize = shouldSanitizeExtensionHtml(
						extension,
						this.securityPolicy,
						builtin,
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
			} finally {
				this.recordTiming(extension.name, `slots.${slot}`, start);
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
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.layout) continue;
			const prev = current;
			const layoutFn = extension.layout.bind(extension);
			const extName = extension.name;
			const resolvedSettings = settings ?? {};
			current = () => {
				const start = performance.now();
				try {
					assertPermission(
						extension,
						"layout",
						"layout",
						this.securityPolicy,
						builtin,
					);
					return layoutFn({
						lesson,
						navItems,
						bodyHtml,
						options,
						settings: resolvedSettings,
						defaultRender: prev,
					});
				} catch (error) {
					throw wrapExtensionError(extName, "layout", error);
				} finally {
					this.recordTiming(extName, "layout", start);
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
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.chapterLayout) continue;
			const prev = current;
			const layoutFn = extension.chapterLayout.bind(extension);
			const extName = extension.name;
			const resolvedSettings = settings ?? {};
			current = () => {
				const start = performance.now();
				try {
					assertPermission(
						extension,
						"layout",
						"chapterLayout",
						this.securityPolicy,
						builtin,
					);
					return layoutFn({
						chapter,
						options,
						settings: resolvedSettings,
						defaultRender: prev,
					});
				} catch (error) {
					throw wrapExtensionError(extName, "chapterLayout", error);
				} finally {
					this.recordTiming(extName, "chapterLayout", start);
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
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.transformHtml) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"html",
					"transformHtml",
					this.securityPolicy,
					builtin,
				);
				current = await extension.transformHtml(current, {
					...ctx,
					settings: settings ?? {},
				});
			} catch (error) {
				throw wrapExtensionError(extension.name, "transformHtml", error);
			} finally {
				this.recordTiming(extension.name, "transformHtml", start);
			}
		}
		return current;
	}

	async buildEnd(ctx: Omit<ExtensionBuildContext, "emitAsset">): Promise<void> {
		const standalone = ctx.options.standalone !== false;
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.buildEnd) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"build",
					"buildEnd",
					this.securityPolicy,
					builtin,
				);
				await extension.buildEnd({
					...ctx,
					settings: settings ?? {},
					emitAsset: (name, content) =>
						this.emitDynamicAsset(extension.name, name, content, standalone),
				});
			} catch (error) {
				throw wrapExtensionError(extension.name, "buildEnd", error);
			} finally {
				this.recordTiming(extension.name, "buildEnd", start);
			}
		}
		if (!standalone && ctx.outDir) {
			this.flushEmittedAssets(ctx.outDir);
		}
	}

	async configureServer(
		server: Omit<ExtensionDevServer, "hot"> & {
			hot?: ExtensionDevServer["hot"];
		},
	): Promise<void> {
		const hot = server.hot ?? { send: () => {} };
		for (const { extension, builtin, settings } of this.extensions) {
			if (!extension.configureServer) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"server",
					"configureServer",
					this.securityPolicy,
					builtin,
				);
				const cleanup = await extension.configureServer({
					...server,
					hot,
					settings: settings ?? {},
				});
				if (typeof cleanup === "function") {
					server.onClose?.(cleanup);
				}
			} catch (error) {
				throw wrapExtensionError(extension.name, "configureServer", error);
			} finally {
				this.recordTiming(extension.name, "configureServer", start);
			}
		}
	}
}
