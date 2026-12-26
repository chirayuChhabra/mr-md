import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
	buildMarimoWorkerPrebootScript,
	rewriteMarimoWorkerScript,
} from "./accel.js";
import {
	MarimoConfigError,
	type MarimoConfigIssue,
	marimoConfigJsonSchema,
	marimoConfigSchema,
	readMarimoConfig,
	type ValidatedMarimoConfig,
	validateMarimoConfig,
} from "./config.js";
import { serveCachedMarimoAsset } from "./dev-proxy.js";
import {
	buildMarimoIframeDoc,
	renderMarimoIslandElements,
} from "./iframe.js";
import {
	analyzePythonCell,
	extractMarimoCellInfos,
	hashMarimoCells,
	hasMarimoAppCells,
	type MarimoCellInfo,
	serializeMarimoNotebook,
	stripDuplicateImportsFromCell,
	validatePythonSyntax,
} from "./python-analyzer.js";
import {
	coordinateInlineMarimoCells,
	coordinateMarimoFileCells,
	extractMarimoCells,
	type MarimoRenderOptions,
	registerInlineMarimoCells,
	renderMarimoCellsHtml,
	renderMarimoSourceCode,
} from "./render.js";
import { MARIMO_SERVICE_WORKER_JS, MARIMO_SW_FILENAME } from "./sw.js";
import {
	MARIMO_BK_UI_CSS,
	MARIMO_ISLANDS_VERSION,
	resolveMarimoAssetUrls,
} from "./theme.js";

export type { MarimoCellInfo, MarimoConfigIssue, MarimoRenderOptions, ValidatedMarimoConfig };
export {
	analyzePythonCell,
	buildMarimoIframeDoc,
	buildMarimoWorkerPrebootScript,
	coordinateInlineMarimoCells,
	coordinateMarimoFileCells,
	extractMarimoCellInfos,
	extractMarimoCells,
	hashMarimoCells,
	hasMarimoAppCells,
	MARIMO_BK_UI_CSS,
	MARIMO_ISLANDS_VERSION,
	MARIMO_SERVICE_WORKER_JS,
	MARIMO_SW_FILENAME,
	MarimoConfigError,
	marimoConfigJsonSchema,
	marimoConfigSchema,
	readMarimoConfig,
	registerInlineMarimoCells,
	renderMarimoCellsHtml,
	renderMarimoIslandElements,
	renderMarimoSourceCode,
	resolveMarimoAssetUrls,
	rewriteMarimoWorkerScript,
	sendCachedMarimoAsset,
	serializeMarimoNotebook,
	serveCachedMarimoAsset,
	stripDuplicateImportsFromCell,
	validateMarimoConfig,
	validatePythonSyntax,
};

function sendCachedMarimoAsset(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const prefix = "/__bk_marimo/";
	const rest = url.pathname.startsWith(prefix)
		? url.pathname.slice(prefix.length)
		: url.pathname.replace(/^\/+/, "");
	return serveCachedMarimoAsset(rest, url.search, url.origin);
}

export const marimoSettingsSchema = z.strictObject({
	assetBase: z.string().trim().min(1).optional(),
});

export type MarimoExtensionSettings = z.infer<typeof marimoSettingsSchema>;

export function isMarimoCodeFence(lang?: string): boolean {
	const raw = (lang || "").trim();
	const tokens = raw.split(/\s+/);
	const lowerLang = (tokens[0] || "").toLowerCase();
	const flags = tokens.slice(1);
	return (
		lowerLang === "marimo" ||
		((lowerLang === "python" ||
			lowerLang === "py" ||
			lowerLang === "python3") &&
			flags.some((f) => f === "marimo"))
	);
}

function isWithinBaseDir(baseDir: string, candidate: string): boolean {
	const realBase = realpathSync(baseDir);
	const realCandidate = realpathSync(candidate);
	const rel = path.relative(realBase, realCandidate);
	return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

function escAttr(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function parseBoolProp(value: unknown): boolean | undefined {
	if (typeof value === "boolean") return value;
	if (typeof value === "string") {
		const lower = value.trim().toLowerCase();
		if (lower === "true" || lower === "1" || lower === "") return true;
		if (lower === "false" || lower === "0") return false;
	}
	return undefined;
}

function parseNumberProp(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const parsed = Number.parseInt(value.trim(), 10);
		if (Number.isFinite(parsed) && parsed > 0) return parsed;
	}
	return undefined;
}

const MARIMO_FENCE_RE = /(?:```|~~~)\s*(?:(?:python|py|python3)\s+marimo|marimo)\b/i;

interface GenericBlock {
	type: string;
	name?: string;
	src?: string;
	caption?: string;
	body?: string;
	props?: Record<string, unknown>;
}

interface GenericLesson {
	blocks: GenericBlock[];
}

interface GenericChapter {
	lessons?: GenericLesson[];
}

function lessonHasMarimo(lesson?: GenericLesson): boolean {
	if (!lesson) return false;
	return lesson.blocks.some(
		(block) =>
			(block.type === "extension" && block.name === "marimo") ||
			block.type === "marimo" ||
			(block.type === "image" &&
				typeof block.src === "string" &&
				block.src.split(/[?#]/, 1)[0].toLowerCase().endsWith(".py")) ||
			(block.type === "markdown" &&
				typeof block.src === "string" &&
				MARIMO_FENCE_RE.test(block.src)),
	);
}

function resolveEffectiveAssetBase(
	assetBase: string | undefined,
	isDev?: boolean,
): string | undefined {
	if (assetBase) return assetBase;
	if (isDev) {
		return `/__bk_marimo/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}`;
	}
	return undefined;
}

function renderMarimoFenceHtml(
	code: string,
	rawInfo: string,
	flags: string[],
	options?: { isDev?: boolean },
	assetBase?: string,
): string {
	const titleMatch = rawInfo.match(/\btitle=(["'])(.*?)\1/);
	const heightMatch = rawInfo.match(/\bheight=["']?(\d+)["']?\b/);
	const parsedHeight = heightMatch ? Number.parseInt(heightMatch[1], 10) : Number.NaN;
	const height =
		Number.isFinite(parsedHeight) && parsedHeight > 0
			? parsedHeight
			: undefined;
	const forceIsolated = flags.some(
		(f) => f === "isolated" || f === "isolated=true",
	);
	const coordinated = coordinateInlineMarimoCells(
		[code],
		options,
		forceIsolated,
	);
	return renderMarimoCellsHtml(coordinated.cells, {
		title: titleMatch ? titleMatch[2] : undefined,
		isolated: coordinated.isolated,
		lazy: coordinated.lazy,
		height,
		frameId: `marimo-inline-${coordinated.inlineIndex}`,
		showCode: flags.some(
			(f) =>
				f === "code" ||
				f === "echo" ||
				f === "source" ||
				f === "code=true" ||
				f === "echo=true",
		),
		openCode: flags.some((f) => f === "open" || f === "open=true"),
		editable: !flags.some(
			(f) => f === "readonly" || f === "editable=false" || f === "no-edit",
		),
		sourceCodeForDisplay: code,
		assetBase: resolveEffectiveAssetBase(assetBase, options?.isDev),
	});
}

export interface MarimoExtension {
	readonly name: string;
	readonly apiVersion: 1;
	readonly permissions: readonly (
		| "parse"
		| "blocks"
		| "ast"
		| "slots"
		| "assets"
		| "scripts"
		| "build"
		| "server"
		| "rawHtml"
	)[];
	styles: string[];
	clientEntry: string;
	transformLesson: (
		lesson: GenericLesson,
		ctx: { options: { contentBase?: string } },
	) => GenericLesson;
	markdown: (ctx: {
		options: { isDev?: boolean };
		trustHtml: (html: string) => string;
	}) => {
		renderer: {
			code: (token: { text: string; lang?: string }) => string | false;
		};
	};
	blocks: {
		marimo: {
			render: (
				block: GenericBlock,
				ctx: {
					index: number;
					options: { contentBase?: string; isDev?: boolean };
				},
			) => { html: string };
		};
	};
	slots: {
		head: (ctx: {
			lesson?: GenericLesson;
			chapter?: GenericChapter;
			options: { isDev?: boolean };
		}) => string | undefined;
		bodyEnd: (ctx: {
			lesson?: GenericLesson;
			options: { isDev?: boolean };
		}) => string | undefined;
	};
	buildEnd: (ctx: { outDir: string }) => void;
	configureServer: (server: {
		use: (
			prefix: string,
			handler: (req: Request) => Response | Promise<Response>,
		) => void;
	}) => void;
}

/**
 * Create the `@mr-md/marimo` Mr. Markdown extension.
 * Configure in `mrmd.config.json` under `extensions`:
 *   `"extensions": ["@mr-md/marimo"]`
 * or with self-hosted assets:
 *   `"extensions": [["@mr-md/marimo", { "assetBase": "https://cdn.example.com/marimo" }]]`
 */
export function marimoExtension(
	rawSettings: MarimoExtensionSettings = {},
): MarimoExtension {
	const parsed = marimoSettingsSchema.parse(rawSettings ?? {});
	const assetBase = parsed.assetBase;

	return {
		name: "@mr-md/marimo",
		apiVersion: 1,
		permissions: [
			"parse",
			"blocks",
			"ast",
			"slots",
			"assets",
			"scripts",
			"build",
			"server",
			"rawHtml",
		],
		styles: ["./dist/styles/marimo.css"],
		clientEntry: "./dist/client.bundle.js",

		transformLesson(lesson) {
			const nextBlocks = lesson.blocks.map((block) => {
				if (block.type === "image" && typeof block.src === "string") {
					const cleanSrc = block.src.split(/[?#]/, 1)[0];
					if (cleanSrc.toLowerCase().endsWith(".py")) {
						return {
							type: "extension",
							name: "marimo",
							src: block.src,
							props: {
								src: block.src,
								...(block.caption ? { caption: block.caption } : {}),
							},
							body: "",
						};
					}
				}
				return block;
			});
			return { ...lesson, blocks: nextBlocks };
		},

		markdown({ options, trustHtml }) {
			return {
				renderer: {
					code({ text, lang }: { text: string; lang?: string }) {
						const raw = (lang || "").trim();
						if (!isMarimoCodeFence(raw)) return false;
						const tokens = raw.split(/\s+/);
						const flags = tokens.slice(1);
						const html = renderMarimoFenceHtml(
							text,
							raw,
							flags,
							options,
							assetBase,
						);
						return trustHtml(html);
					},
				},
			};
		},

		blocks: {
			marimo: {
				render(block, ctx) {
					const props = block.props ?? {};
					const rawSrc =
						(typeof props.src === "string" ? props.src : block.src)?.trim() ??
						"";
					const baseDir = ctx.options.contentBase || process.cwd();
					let rawPython = "";
					let fileConfig: ValidatedMarimoConfig = {};
					let sourceName = "";

					if (rawSrc && rawSrc.split(/[?#]/, 1)[0].toLowerCase().endsWith(".py")) {
						const cleanSrc = rawSrc.split(/[?#]/, 1)[0];
						const resolved = path.resolve(baseDir, cleanSrc);
						sourceName = path.basename(cleanSrc);
						if (existsSync(resolved)) {
							if (!isWithinBaseDir(baseDir, resolved)) {
								throw new Error(
									`Marimo source path escapes lesson directory: "${cleanSrc}"`,
								);
							}
							rawPython = readFileSync(resolved, "utf-8");
						}
						const configPath = `${resolved.slice(0, -3)}.config.json`;
						if (existsSync(configPath)) {
							if (!isWithinBaseDir(baseDir, configPath)) {
								throw new Error(
									`Marimo config path escapes lesson directory: "${cleanSrc}"`,
								);
							}
							fileConfig = readMarimoConfig(configPath);
						}
					} else if (typeof block.body === "string" && block.body.trim()) {
						rawPython = block.body;
					} else if (rawSrc) {
						rawPython = rawSrc;
					}

					const extracted = extractMarimoCells(rawPython);
					const forceIsolated =
						parseBoolProp(props.isolated) ?? fileConfig.isolated;
					const coordinated = coordinateMarimoFileCells(
						extracted,
						ctx.options,
						forceIsolated,
					);

					const title =
						(typeof props.label === "string" ? props.label : undefined) ??
						(typeof props.title === "string" ? props.title : undefined) ??
						fileConfig.label ??
						(typeof props.caption === "string" ? props.caption : undefined) ??
						fileConfig.caption;

					const showCode = parseBoolProp(props.code) ?? fileConfig.code;
					const openCode = parseBoolProp(props.open) ?? fileConfig.open;
					const editable = parseBoolProp(props.editable) ?? fileConfig.editable;
					const height = parseNumberProp(props.height) ?? fileConfig.height;

					return {
						html: renderMarimoCellsHtml(coordinated.cells, {
							title,
							sourceName,
							isolated: coordinated.isolated,
							unified: !coordinated.isolated,
							lazy: coordinated.lazy,
							height,
							frameId: `marimo-${ctx.index}`,
							showCode,
							openCode,
							editable,
							sourceCodeForDisplay: rawPython,
							assetBase: resolveEffectiveAssetBase(assetBase, ctx.options.isDev),
						}),
					};
				},
			},
		},

		slots: {
			head({ lesson, chapter, options }) {
				if (chapter && !lesson) {
					const hasAny = (chapter.lessons ?? []).some((l) =>
						lessonHasMarimo(l),
					);
					if (!hasAny) return undefined;
					const devPrewarmMeta =
						options.isDev && !assetBase
							? `<meta name="bk-marimo-cdn-base" data-bk-dev="true" data-mrmd-sync="true" content="/__bk_marimo/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}">\n`
							: assetBase
								? `<meta name="bk-marimo-cdn-base" data-mrmd-sync="true" content="${escAttr(resolveMarimoAssetUrls(assetBase).base)}">\n`
								: "";
					return `${devPrewarmMeta}<meta name="bk-marimo-prewarm" content="true">`;
				}
				if (!lessonHasMarimo(lesson)) return undefined;

				const effectiveBase = resolveEffectiveAssetBase(
					assetBase,
					options.isDev,
				);
				const marimoUrls = resolveMarimoAssetUrls(effectiveBase);
				const devMeta =
					options.isDev && !assetBase
						? `<meta name="bk-marimo-cdn-base" data-bk-dev="true" data-mrmd-sync="true" content="${escAttr(marimoUrls.base)}">\n`
						: assetBase
							? `<meta name="bk-marimo-cdn-base" data-mrmd-sync="true" content="${escAttr(marimoUrls.base)}">\n`
							: "";
				const preconnects =
					marimoUrls.isCustom || options.isDev
						? ""
						: `<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n<link rel="preconnect" href="https://wasm.marimo.app" crossorigin>\n`;
				const preboot = buildMarimoWorkerPrebootScript(marimoUrls.jsUrl);
				return `${devMeta}${preconnects}<link rel="modulepreload" href="${escAttr(marimoUrls.jsUrl)}" crossorigin>\n<link rel="preload" as="style" href="${escAttr(marimoUrls.cssUrl)}" crossorigin="anonymous">\n<link rel="stylesheet" href="${escAttr(marimoUrls.cssUrl)}" crossorigin="anonymous" data-bk-marimo-styles="true" media="print" onload="this.media='all'">\n${preboot}`;
			},

			bodyEnd({ lesson, options }) {
				if (!lessonHasMarimo(lesson)) return undefined;
				const jsUrl = resolveMarimoAssetUrls(
					resolveEffectiveAssetBase(assetBase, options.isDev),
				).jsUrl;
				return `<script>(function(){var u=new URL(${escapeScriptJson(jsUrl)},document.baseURI).href;window.__bkMarimoPreloadUrl=u;var p=import(u);p.catch(function(){});window.__bkMarimoModulePromise=p;})();</script>`;
			},
		},

		buildEnd({ outDir }) {
			mkdirSync(outDir, { recursive: true });
			writeFileSync(
				path.join(outDir, MARIMO_SW_FILENAME),
				MARIMO_SERVICE_WORKER_JS,
				"utf-8",
			);
		},

		configureServer(server) {
			server.use(`/${MARIMO_SW_FILENAME}`, () => {
				return new Response(MARIMO_SERVICE_WORKER_JS, {
					headers: {
						"Content-Type": "application/javascript; charset=utf-8",
						"Cache-Control": "no-cache",
						"Service-Worker-Allowed": "/",
					},
				});
			});
			server.use("/__bk_marimo", (req) => sendCachedMarimoAsset(req));
		},
	};
}

export default marimoExtension;
