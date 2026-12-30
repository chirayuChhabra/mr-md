import { createHash, randomUUID } from "node:crypto";
import {
	existsSync,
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
import type { Block, BuildOptions, Chapter, Lesson } from "../types.js";
import { ExtensionBuildCache } from "./cache.js";
import { orderExtensions } from "./order.js";
import { formatSchemaIssues, validateSchema } from "./schema.js";
import {
	assertPermission,
	deriveExtensionPermissions,
	OFFICIAL_EXTENSION_NAMES,
	sanitizeExtensionHeadHtml,
	sanitizeExtensionHtml,
	shouldSanitizeExtensionHtml,
	validateDeclaredPermissions,
} from "./security.js";
import {
	type Diagnostic,
	type ExtensionAsset,
	type ExtensionBlockHandler,
	type ExtensionBlockRenderOutput,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionDevServer,
	type ExtensionHtmlContext,
	type ExtensionParseContext,
	type ExtensionPermission,
	type ExtensionSecurityPolicy,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
	type SourceLocation,
} from "./types.js";

export interface LoadedExtension {
	extension: MrmdExtension;
	/** Base directory on disk where this extension lives (for resolving styles/clientEntry). */
	baseDir?: string;
	builtin?: boolean;
	/** Verified first-party `@mr-md/*` package loaded by non-local package specifier. */
	official?: boolean;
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
	".js",
	".mjs",
	".cjs",
]);

function guessMimeType(fileName: string): string {
	const ext = path.extname(fileName).toLowerCase();
	return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function sanitizeAssetSegment(raw: string): string {
	const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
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

function normalizeBlockOutput(
	output: ExtensionBlockRenderOutput,
): ExtensionBlockRenderResult {
	if (typeof output === "string") {
		return { html: output };
	}
	if ("web" in output) {
		return {
			html: output.web,
			...(output.phone !== undefined ? { phone: output.phone } : {}),
			...(output.text !== undefined ? { text: output.text } : {}),
			...(output.clientProps ? { clientProps: output.clientProps } : {}),
			...(output.navItems ? { navItems: output.navItems } : {}),
			...(output.head !== undefined ? { head: output.head } : {}),
		};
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

function isSingleRootElement(html: string): boolean {
	const trimmed = html.trim();
	const openMatch = trimmed.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
	if (!openMatch) return false;
	const tag = openMatch[1].toLowerCase();
	const openEnd = findOpeningTagEnd(trimmed, openMatch[0].length);
	if (openEnd === -1) return false;
	const isSelfClosing =
		trimmed.slice(openMatch[0].length, openEnd).trimEnd().endsWith("/") ||
		VOID_HTML_TAGS.has(tag);
	if (isSelfClosing) {
		return openEnd === trimmed.length - 1;
	}
	// Walk opening/closing tags of the same name to see if depth reaches 0 only at the very end.
	let depth = 1;
	const pos = openEnd + 1;
	const tagRe = new RegExp(`<(\\/)?${tag}(?=[\\s/>])`, "gi");
	tagRe.lastIndex = pos;
	let match = tagRe.exec(trimmed);
	while (match) {
		const isClose = Boolean(match[1]);
		const end = findOpeningTagEnd(trimmed, match.index + match[0].length);
		if (end === -1) return false;
		if (isClose) {
			depth--;
			if (depth === 0) {
				return end === trimmed.length - 1;
			}
		} else {
			const header = trimmed.slice(match.index + match[0].length, end);
			if (!header.trimEnd().endsWith("/")) {
				depth++;
			}
		}
		tagRe.lastIndex = end + 1;
		match = tagRe.exec(trimmed);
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
	const tagMatch = trimmed.match(/^<([a-z][a-z0-9-]*)/i);
	if (!tagMatch || !isSingleRootElement(trimmed)) {
		const attrStr = entries.map(([k, v]) => `${k}="${escAttr(v)}"`).join(" ");
		return `<div ${attrStr}>${html}</div>`;
	}
	const tagEnd = findOpeningTagEnd(trimmed, tagMatch[0].length);
	if (tagEnd === -1) return html;
	let existingHeader = trimmed.slice(tagMatch[0].length, tagEnd);
	const toAdd: string[] = [];
	for (const [k, v] of entries) {
		const attrRe = new RegExp(
			`\\s+${k}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?`,
			"gi",
		);
		if (forceKeys.has(k)) {
			existingHeader = existingHeader.replace(attrRe, "");
			toAdd.push(`${k}="${escAttr(v)}"`);
		} else if (!new RegExp(`\\b${k}\\s*=`, "i").test(existingHeader)) {
			toAdd.push(`${k}="${escAttr(v)}"`);
		}
	}
	if (toAdd.length === 0) return html;
	const rest = trimmed.slice(tagEnd);
	const selfClose = existingHeader.trimEnd().endsWith("/");
	if (selfClose) {
		const cleanHeader = existingHeader.replace(/\/\s*$/, "");
		return `${leadingWs}${tagMatch[0]}${cleanHeader} ${toAdd.join(" ")} /${rest}`;
	}
	return `${leadingWs}${tagMatch[0]}${existingHeader} ${toAdd.join(" ")}${rest}`;
}

function embedPhoneViewTemplate(html: string, phoneHtml: string): string {
	// Escape any literal `</template` inside phone HTML so it can never break out into desktop DOM.
	const safePhone = phoneHtml.replace(/<\/template/gi, "<\\/template");
	const templateTag = `<template data-mrmd-phone-view="true">${safePhone}</template>`;
	const trimmed = html.trimEnd();
	if (isSingleRootElement(trimmed)) {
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

const TRUSTED_CORE_ISLAND_ATTRS = new Set([
	"data-mrmd-ext",
	"data-mrmd-island",
	"data-mrmd-hydrate",
	"data-mrmd-island-entry",
]);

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
			rec = {};
			this.hookTimings.set(extName, rec);
		}
		rec[hook] = (rec[hook] ?? 0) + elapsed;
	}

	getHookTimings(): Record<string, Record<string, number>> {
		const out: Record<string, Record<string, number>> = {};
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
		if (ownerLoaded && !ownerLoaded.builtin) {
			assertPermission(
				ownerLoaded.extension,
				"assets",
				"emitAsset",
				this.securityPolicy,
				false,
				ownerLoaded.official,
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
			ownerLoaded &&
			!ownerLoaded.builtin
		) {
			assertPermission(
				ownerLoaded.extension,
				"scripts",
				`emitAsset(${ext})`,
				this.securityPolicy,
				false,
				ownerLoaded.official,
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
			if (existsSync(dest) && readFileSync(dest).equals(data)) {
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

	private rebuildBlockHandlerIndex(): void {
		this.blockHandlers.clear();
		this.builtinBlockNames.clear();
		for (const loaded of this.extensions) {
			const { extension, builtin, official } = loaded;
			const trimmedName = extension.name;
			if (!extension.blocks) continue;
			for (const [blockName, handler] of Object.entries(extension.blocks)) {
				if (!builtin) {
					assertPermission(
						extension,
						"blocks",
						`blocks.${blockName}`,
						this.securityPolicy,
						false,
						official,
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
				this.blockHandlers.set(blockName, { owner: trimmedName, handler });
			}
		}
	}

	register(
		extension: MrmdExtension,
		baseDir?: string,
		options: {
			builtin?: boolean;
			official?: boolean;
			settings?: Record<string, unknown>;
			projectRoot?: string;
		} = {},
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

	async beforeParse(
		source: string,
		ctx: ExtensionParseContext,
	): Promise<string> {
		let current = source;
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.beforeParse) continue;
			const start = performance.now();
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.markdown) continue;
			const start = performance.now();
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
					ownerLoaded.official,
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
		} else {
			// Ensure untrusted non-island blocks cannot retain core island attributes.
			for (const k of TRUSTED_CORE_ISLAND_ATTRS) {
				forcedAttrs.add(k);
			}
		}
		if (normalized.text) {
			rootAttrs["data-mrmd-search-text"] = normalized.text;
		}
		if (Object.keys(rootAttrs).length > 0 && html.trim()) {
			html = injectRootAttributes(html, rootAttrs, forcedAttrs);
		}
		if (phone !== undefined) {
			// Preserve hydration and search metadata on phone views as well.
			if (Object.keys(rootAttrs).length > 0 && phone.trim()) {
				phone = injectRootAttributes(phone, rootAttrs, forcedAttrs);
			}
			html = embedPhoneViewTemplate(html, phone);
		}

		let navItems = normalized.navItems;
		if (nestedNavItems.length > 0) {
			const merged = [...(navItems ?? [])];
			const seenIds = new Set(merged.map((item) => item.id));
			for (const item of nestedNavItems) {
				if (!seenIds.has(item.id)) {
					seenIds.add(item.id);
					merged.push(item);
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
				const needsCoerceHint =
					/expected (?:number|boolean), received string/i.test(summary);
				const hint = needsCoerceHint
					? " (Markdown props arrive as strings; use z.coerce.number() or a string transform in your props schema.)"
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
		// Align standalone check with layout.ts: undefined defaults to standalone for single lessons.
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.transformLesson) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"ast",
					"transformLesson",
					this.securityPolicy,
					builtin,
					official,
				);
				const next = await extension.transformLesson(current, {
					options,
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.transformChapter) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"ast",
					"transformChapter",
					this.securityPolicy,
					builtin,
					official,
				);
				const next = await extension.transformChapter(current, {
					options,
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
			const start = performance.now();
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.layout) continue;
			const prev = current;
			const layoutFn = extension.layout.bind(extension);
			const extName = extension.name;
			current = () => {
				const start = performance.now();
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.chapterLayout) continue;
			const prev = current;
			const layoutFn = extension.chapterLayout.bind(extension);
			const extName = extension.name;
			current = () => {
				const start = performance.now();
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.transformHtml) continue;
			const start = performance.now();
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
			} finally {
				this.recordTiming(extension.name, "transformHtml", start);
			}
		}
		return current;
	}

	async buildEnd(ctx: Omit<ExtensionBuildContext, "emitAsset">): Promise<void> {
		const standalone = ctx.options.standalone !== false;
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.buildEnd) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"build",
					"buildEnd",
					this.securityPolicy,
					builtin,
					official,
				);
				await extension.buildEnd({
					...ctx,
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
		for (const { extension, builtin, official } of this.extensions) {
			if (!extension.configureServer) continue;
			const start = performance.now();
			try {
				assertPermission(
					extension,
					"server",
					"configureServer",
					this.securityPolicy,
					builtin,
					official,
				);
				const cleanup = await extension.configureServer({
					...server,
					hot,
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
