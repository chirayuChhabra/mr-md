import matter from "@11ty/gray-matter";
import * as fs from "fs";
import { marked, type Tokens } from "marked";
import * as path from "path";
import pc from "picocolors";
import { z } from "zod";
import { configuredBuildOptions } from "../blog-kit/configured.js";
import {
	extractYouTubeId,
	extractYouTubeStart,
	isYouTubeUrl,
	normalizeSimulationOptions,
	normalizeWorldOptions,
} from "../builder/utils.js";
import { logger } from "../cli/logger.js";
import {
	readSimulationConfig,
	SimulationConfigError,
} from "../simulation-config.js";
import type {
	Block,
	BuildOptions,
	CalloutBlock,
	Chapter,
	ChapterMeta,
	ColumnItem,
	Lesson,
	LessonMeta,
} from "../types.js";

const LessonFrontmatterSchema = z
	.object({
		title: z.string().optional(),
		slug: z.string().optional(),
		description: z.string().optional(),
		tags: z.array(z.string()).optional(),
		author: z.string().optional(),
		eyebrow: z.union([z.string(), z.boolean()]).optional(),
		status: z.enum(["read", "unread", "locked"]).optional(),
		parentSlug: z.string().optional(),
		parentTitle: z.string().optional(),
		prevSlug: z.string().optional(),
		prevTitle: z.string().optional(),
		nextSlug: z.string().optional(),
		nextTitle: z.string().optional(),
		contentBase: z.string().optional(),
		chapter: z.boolean().optional(),
		type: z.string().optional(),
	})
	.catchall(z.unknown());

// Helper to parse HTML attributes
function parseAttributes(attrString: string): Record<string, string> {
	const attrs: Record<string, string> = {};
	const regex = /([a-zA-Z0-9_-]+)(?:=(?:(["'])(.*?)\2|([^\s"'=<>`]+)))?/gs;
	for (const match of attrString.matchAll(regex)) {
		const [, key, , quoted, unquoted] = match;
		if (key) attrs[key] = quoted ?? unquoted ?? "true";
	}
	return attrs;
}

const SUPPORTED_TAGS = ["columns"];

function isExtensionTag(tag: string, options: BuildOptions): boolean {
	if (SUPPORTED_TAGS.includes(tag)) return false;
	return options.extensionRegistry
		? options.extensionRegistry.hasBlock(tag)
		: !STANDARD_HTML_TAGS.has(tag);
}

function isExtensionDirective(name: string, options: BuildOptions): boolean {
	return options.extensionRegistry
		? options.extensionRegistry.hasBlock(name)
		: true;
}
const STANDARD_HTML_TAGS = new Set([
	"a",
	"abbr",
	"address",
	"article",
	"aside",
	"audio",
	"b",
	"blockquote",
	"br",
	"button",
	"canvas",
	"caption",
	"cite",
	"code",
	"col",
	"colgroup",
	"data",
	"datalist",
	"dd",
	"del",
	"details",
	"dfn",
	"dialog",
	"div",
	"dl",
	"dt",
	"em",
	"embed",
	"fieldset",
	"figcaption",
	"figure",
	"footer",
	"form",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"header",
	"hgroup",
	"hr",
	"i",
	"iframe",
	"img",
	"input",
	"ins",
	"kbd",
	"label",
	"legend",
	"li",
	"link",
	"main",
	"map",
	"mark",
	"menu",
	"meta",
	"meter",
	"nav",
	"noscript",
	"object",
	"ol",
	"optgroup",
	"option",
	"output",
	"p",
	"param",
	"picture",
	"pre",
	"progress",
	"q",
	"rp",
	"rt",
	"ruby",
	"s",
	"samp",
	"script",
	"section",
	"select",
	"small",
	"source",
	"span",
	"strong",
	"style",
	"sub",
	"summary",
	"sup",
	"svg",
	"table",
	"tbody",
	"td",
	"template",
	"textarea",
	"tfoot",
	"th",
	"thead",
	"time",
	"tr",
	"track",
	"u",
	"ul",
	"var",
	"video",
	"wbr",
]);

export function parseLesson(
	content: string,
	options: BuildOptions = {},
	callerDir: string = process.cwd(),
	defaultTitle?: string,
	filename?: string,
): Lesson {
	const parsed = matter(content);
	const validation = LessonFrontmatterSchema.safeParse(parsed.data);

	if (!validation.success) {
		logger.error(`Frontmatter Validation Error:`);
		validation.error.issues.forEach((err) => {
			logger.error(`- ${err.path.join(".")}: ${err.message}`);
		});
		throw new Error("Invalid Frontmatter in Lesson");
	}
	const data = validation.data;

	const tokens = marked.lexer(parsed.content);

	let h1Title = "";
	for (const token of tokens) {
		if (token.type === "heading" && token.depth === 1) {
			h1Title = token.text;
			break;
		}
	}

	const resolvedTitle =
		data.title || h1Title || defaultTitle || "Untitled Lesson";

	const baseSlug = filename ? path.basename(filename, ".md") : resolvedTitle;

	const meta: LessonMeta = {
		...data,
		title: resolvedTitle,
		slug:
			data.slug ||
			baseSlug
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/(^-|-$)/g, ""),
		contentBase: options.contentBase || callerDir,
	};

	const blocks: Block[] = [];

	let currentMarkdown = "";

	const flushMarkdown = () => {
		if (currentMarkdown.trim()) {
			blocks.push({ type: "markdown", src: currentMarkdown });
		}
		currentMarkdown = "";
	};

	let strippedTitle = false;
	for (let tokenIdx = 0; tokenIdx < tokens.length; tokenIdx++) {
		const token = tokens[tokenIdx];
		if (
			token.type === "heading" &&
			token.depth === 1 &&
			!strippedTitle &&
			token.text === resolvedTitle
		) {
			strippedTitle = true;
			continue;
		}

		if (token.type === "paragraph") {
			const tokens = (token.tokens || []).filter(
				(t) => t.type !== "space" && (t.type !== "text" || t.raw.trim() !== ""),
			);
			if (tokens.length === 1 && tokens[0].type === "image") {
				const img = tokens[0] as Tokens.Image;
				const src = (img.href || "").trim().replace(/^["'<]+|["'>]+$/g, "");
				const caption = img.text;

				flushMarkdown();

				// YouTube
				if (isYouTubeUrl(src)) {
					const start = extractYouTubeStart(src);
					blocks.push({
						type: "youtube",
						id: extractYouTubeId(src),
						...(start != null ? { start } : {}),
						caption,
					});
					continue;
				}

				const cleanSrc = src.split(/[?#]/, 1)[0];
				const ext = path.extname(cleanSrc).toLowerCase();

				// Simulation or Step-by-Step Simulation
				if (ext === ".ts" || ext === ".js") {
					let fileConfig = null;
					try {
						const configBase = options.contentBase || callerDir;
						const rootBound = path.resolve(options.contentRoot ?? configBase);
						const resolved = path.resolve(configBase, cleanSrc);
						const configPath = `${resolved.slice(0, -ext.length)}.config.json`;
						if (fs.existsSync(configPath)) {
							const relCfg = path.relative(
								fs.realpathSync(rootBound),
								fs.realpathSync(configPath),
							);
							if (!relCfg.startsWith("..") && !path.isAbsolute(relCfg)) {
								fileConfig = readSimulationConfig(configPath);
							}
						}
					} catch (e: unknown) {
						if (e instanceof SimulationConfigError) throw e;
						logger.warn(
							`Failed to load config for ${src}: ${e instanceof Error ? e.message : String(e)}`,
						);
					}

					const isWorld = fileConfig?.type === "world";

					if (isWorld) {
						const normalized = normalizeWorldOptions({ caption }, 480, {
							...fileConfig,
							type: "world",
						});
						blocks.push({
							type: "world",
							src,
							dependencies: fileConfig?.dependencies,
							...normalized,
						} as Extract<Block, { type: "world" }>);
						continue;
					}

					// Opinionated: exactly ONE way to define a step-by-step simulation ("type": "steps")
					if (fileConfig?.type === "steps") {
						blocks.push({
							type: "steps",
							src,
							label: fileConfig?.label || caption,
							caption: fileConfig?.caption,
							steps: fileConfig?.steps || [],
							props: fileConfig?.props,
							tunables: fileConfig?.tunables,
							actions: fileConfig?.actions,
							presets: fileConfig?.presets,
							advancedControls: fileConfig?.advancedControls,
							telemetry: fileConfig?.telemetry,
							measurements: fileConfig?.measurements,
							height: fileConfig?.height,
							accent: fileConfig?.accent ?? "blue",
							dependencies: fileConfig?.dependencies,
							kicker: fileConfig?.kicker,
							voice: fileConfig?.voice,
							audio: fileConfig?.audio,
						});
						continue;
					}

					const normalized = normalizeSimulationOptions(
						{ caption },
						undefined,
						fileConfig,
					);
					blocks.push({
						type: "simulation",
						src,
						dependencies: fileConfig?.dependencies,
						...normalized,
					});
					continue;
				}

				// Quiz
				if (ext === ".json" || src.endsWith(".quiz.md")) {
					blocks.push({ type: "quiz", src, caption });
					continue;
				}

				// Media (Video, Audio)
				if (
					[".mp4", ".webm", ".mov", ".mp3", ".wav", ".ogg", ".m4a"].includes(
						ext,
					)
				) {
					blocks.push({
						type: "media",
						src,
						kind: [".mp4", ".webm", ".mov"].includes(ext) ? "video" : "audio",
						caption,
					});
					continue;
				}

				// Standard Image
				blocks.push({
					type: "image",
					src,
					caption,
				});
				continue;
			}
		}

		if (token.type === "blockquote") {
			const text = token.text || "";
			const match = text.match(
				/^\[!(note|tip|important|warning|caution)\]\s*([\s\S]*)/i,
			);
			if (match) {
				flushMarkdown();
				blocks.push({
					type: match[1].toLowerCase() as CalloutBlock["type"],
					src: match[2],
				});
				continue;
			}
		}

		if (token.type === "html") {
			const trimmedText = token.text.trim();
			let isColumns = false;
			let innerContent = "";
			let attrs: Record<string, string> = {};

			// Check for <columns> tag or custom extension tag (<my-widget ...> / <marimo ... />)
			const tagMatch =
				trimmedText.match(
					/^<([a-z][a-z0-9-]*)(?:\s+([^>]*))?>(.*?)<\/\1>$/is,
				) || trimmedText.match(/^<([a-z][a-z0-9-]*)(?:\s+([^>]*?))?\s*\/>$/is);

			// Check for <div class="columns">
			const divMatch = trimmedText.match(
				/^<div\s+([^>]*class=["'](?:[^"']*\s+)?columns(?:\s+[^"']*)?["'][^>]*)>(.*?)<\/div>$/is,
			);

			if (tagMatch && SUPPORTED_TAGS.includes(tagMatch[1].toLowerCase())) {
				const tag = tagMatch[1].toLowerCase();
				if (tag === "columns") {
					isColumns = true;
					attrs = parseAttributes(tagMatch[2] || "");
					innerContent = tagMatch[3] || "";
				}
			} else if (divMatch) {
				isColumns = true;
				attrs = parseAttributes(divMatch[1]);
				innerContent = divMatch[2] || "";
			}

			if (isColumns) {
				flushMarkdown();
				const columns: ColumnItem[] = [];
				// Match both <column ... /> and <div class="column" ...>...</div>
				const columnRegex =
					/<(?:column|div)\b([^>]*?)(?:\/>|>.*?<\/(?:column|div)>)/gs;
				for (const colMatch of innerContent.matchAll(columnRegex)) {
					const colAttrs = parseAttributes(colMatch[1]);
					if (
						colMatch[0].startsWith("<div") &&
						!/(?:^|\s)class=["'](?:[^"']*\s+)?column(?:\s+[^"']*)?["']/.test(
							colMatch[1],
						)
					) {
						continue;
					}
					const col: ColumnItem = {};
					if (colAttrs.markdown)
						col.markdown = colAttrs.markdown.replace(/\\n/g, "\n");
					if (colAttrs.code) col.code = colAttrs.code.replace(/\\n/g, "\n");
					if (colAttrs.latex) col.latex = colAttrs.latex;
					if (colAttrs.src) col.src = colAttrs.src;
					columns.push(col);
				}
				blocks.push({
					type: "columns",
					columns,
					label: attrs.label,
					caption: attrs.caption,
				});
				continue;
			}

			// Closed or self-closing extension tag: registered extension block, or custom non-HTML tag when no registry is supplied
			if (tagMatch) {
				const tag = tagMatch[1].toLowerCase();
				if (isExtensionTag(tag, options)) {
					flushMarkdown();
					const extAttrs = parseAttributes(tagMatch[2] || "");
					blocks.push({
						type: "extension",
						name: tag,
						props: extAttrs,
						body: (tagMatch[3] || "").trim(),
						...(extAttrs.src ? { src: extAttrs.src } : {}),
					});
					continue;
				}
			}

			// Multi-token extension tag separated by blank lines (<demo-card ...>\n\n...\n\n</demo-card>)
			const openTagMatch = trimmedText.match(
				/^<([a-z][a-z0-9-]*)(?:\s+([^>\n]*?))?(?<!\/)>(?:\n([\s\S]*))?$/is,
			);
			if (openTagMatch) {
				const tag = openTagMatch[1].toLowerCase();
				if (isExtensionTag(tag, options)) {
					const closeRe = new RegExp(`^([\\s\\S]*?)<\\/${tag}\\s*>\\s*$`, "i");
					let endIdx = -1;
					let collected = openTagMatch[3] ? `${openTagMatch[3]}\n\n` : "";
					for (let j = tokenIdx + 1; j < tokens.length; j++) {
						const nextRaw = tokens[j].raw;
						const closeMatch = nextRaw.match(closeRe);
						if (closeMatch) {
							collected += closeMatch[1];
							endIdx = j;
							break;
						}
						collected += nextRaw;
					}
					if (endIdx !== -1) {
						flushMarkdown();
						const extAttrs = parseAttributes(openTagMatch[2] || "");
						blocks.push({
							type: "extension",
							name: tag,
							props: extAttrs,
							body: collected.trim(),
							...(extAttrs.src ? { src: extAttrs.src } : {}),
						});
						tokenIdx = endIdx;
						continue;
					}
				}
			}
		}

		// Check for :::extension-name props\n...\n::: (single or multi-token) OR single-line <custom-tag ...>
		if (token.type === "paragraph") {
			const rawTrimmed = token.raw.trim();
			const dirMatch = rawTrimmed.match(
				/^:::([a-z][a-z0-9_-]*)(?:[ \t]+([^\n]*))?\n([\s\S]*?)\n:::$/i,
			);
			if (dirMatch) {
				const extName = dirMatch[1].toLowerCase();
				if (isExtensionDirective(extName, options)) {
					flushMarkdown();
					const extAttrs = parseAttributes(dirMatch[2] || "");
					blocks.push({
						type: "extension",
						name: extName,
						props: extAttrs,
						body: dirMatch[3].trim(),
						...(extAttrs.src ? { src: extAttrs.src } : {}),
					});
					continue;
				}
			}
			const openDirMatch = rawTrimmed.match(
				/^:::([a-z][a-z0-9_-]*)(?:[ \t]+([^\n]*))?(?:\n([\s\S]*))?$/i,
			);
			if (openDirMatch) {
				const extName = openDirMatch[1].toLowerCase();
				if (isExtensionDirective(extName, options)) {
					let endIdx = -1;
					let collected = openDirMatch[3] ? `${openDirMatch[3]}\n\n` : "";
					for (let j = tokenIdx + 1; j < tokens.length; j++) {
						const nextRaw = tokens[j].raw;
						const closeMatch = nextRaw.match(/^([\s\S]*?)\n?:::\s*$/);
						if (closeMatch) {
							collected += closeMatch[1];
							endIdx = j;
							break;
						}
						collected += nextRaw;
					}
					if (endIdx !== -1) {
						flushMarkdown();
						const extAttrs = parseAttributes(openDirMatch[2] || "");
						blocks.push({
							type: "extension",
							name: extName,
							props: extAttrs,
							body: collected.trim(),
							...(extAttrs.src ? { src: extAttrs.src } : {}),
						});
						tokenIdx = endIdx;
						continue;
					}
				}
			}
			const inlineTagMatch =
				rawTrimmed.match(
					/^<([a-z][a-z0-9-]*)(?:\s+([^>]*))?>([\s\S]*?)<\/\1>$/i,
				) || rawTrimmed.match(/^<([a-z][a-z0-9-]*)(?:\s+([^>]*?))?\s*\/>$/i);
			if (inlineTagMatch) {
				const tag = inlineTagMatch[1].toLowerCase();
				if (isExtensionTag(tag, options)) {
					flushMarkdown();
					const extAttrs = parseAttributes(inlineTagMatch[2] || "");
					blocks.push({
						type: "extension",
						name: tag,
						props: extAttrs,
						body: (inlineTagMatch[3] || "").trim(),
						...(extAttrs.src ? { src: extAttrs.src } : {}),
					});
					continue;
				}
			}
		}

		// Not a recognized HTML tag, treat as markdown
		currentMarkdown += token.raw;
	}

	flushMarkdown();

	return { meta, blocks };
}

const ChapterFrontmatterSchema = z
	.object({
		title: z.string().optional(),
		slug: z.string().optional(),
		description: z.string().optional(),
		eyebrow: z.union([z.string(), z.boolean()]).optional(),
		status: z.enum(["completed", "active", "locked"]).optional(),
		chapter: z.boolean().optional(),
		type: z.string().optional(),
	})
	.catchall(z.unknown());

export function parseChapter(
	content: string,
	options: BuildOptions = {},
	callerDir: string = process.cwd(),
): Chapter {
	const parsed = matter(content);
	const validation = ChapterFrontmatterSchema.safeParse(parsed.data);

	if (!validation.success) {
		logger.error(`Chapter Frontmatter Validation Error:`);
		validation.error.issues.forEach((err) => {
			logger.error(`- ${err.path.join(".")}: ${err.message}`);
		});
		throw new Error("Invalid Frontmatter in Chapter");
	}
	const data = validation.data;

	const meta: ChapterMeta = {
		...data,
		title: data.title || "Untitled Chapter",
		slug:
			data.slug ||
			(data.title || "untitled")
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/(^-|-$)/g, "") ||
			"untitled",
	};

	const tokens = marked.lexer(parsed.content);
	const lessons: Lesson[] = [];

	// Extract links to lesson .md files
	// biome-ignore lint/suspicious/noExplicitAny: token AST traversal
	const extractLessonsFromTokens = (tokenList: any[]) => {
		for (const token of tokenList) {
			if (
				token.type === "link" &&
				typeof token.href === "string" &&
				token.href.endsWith(".md")
			) {
				const title = token.text;
				const relPath = token.href;
				const chapterRoot = options.contentBase || callerDir;
				const fullPath = path.resolve(chapterRoot, relPath);
				if (fs.existsSync(fullPath)) {
					const relLesson = path.relative(
						fs.realpathSync(path.resolve(chapterRoot)),
						fs.realpathSync(fullPath),
					);
					if (relLesson.startsWith("..") || path.isAbsolute(relLesson)) {
						continue;
					}
					const lessonContent = fs.readFileSync(fullPath, "utf-8");
					const lessonOptions = {
						...options,
						contentBase: path.dirname(fullPath),
						contentRoot: options.contentRoot ?? path.resolve(chapterRoot),
					};
					const lesson = parseLesson(
						lessonContent,
						lessonOptions,
						path.dirname(fullPath),
						title,
						path.basename(fullPath),
					);
					lesson.meta.parentSlug = lesson.meta.parentSlug || meta.slug;
					lesson.meta.parentTitle = lesson.meta.parentTitle || meta.title;
					lessons.push(lesson);
				} else {
					logger.warn(`[Chapter] Warning: Lesson file not found: ${fullPath}`);
				}
			} else if (token.tokens) {
				extractLessonsFromTokens(token.tokens);
			} else if (token.type === "list" && token.items) {
				for (const item of token.items) {
					if (item.tokens) {
						extractLessonsFromTokens(item.tokens);
					}
				}
			}
		}
	};
	extractLessonsFromTokens(tokens);

	// Setup prev/next links
	for (let i = 0; i < lessons.length; i++) {
		if (i > 0 && !lessons[i].meta.prevSlug) {
			lessons[i].meta.prevSlug = lessons[i - 1].meta.slug;
			lessons[i].meta.prevTitle = lessons[i - 1].meta.title;
		}
		if (i < lessons.length - 1 && !lessons[i].meta.nextSlug) {
			lessons[i].meta.nextSlug = lessons[i + 1].meta.slug;
			lessons[i].meta.nextTitle = lessons[i + 1].meta.title;
		}
	}

	return { meta, lessons };
}

import { presentationOptions } from "../blog-kit/settings.js";
import { copyAssets } from "../builder/utils.js";
import { validateLesson } from "../builder/validation.js";
import type { PhoneAppData } from "../phone-app-data.js";
import { render, renderChapter } from "../renderer/index.js";
import { phoneRouteFromHtml } from "../renderer/phone-app.js";

function safeOutputPath(outDir: string, filename: string): string {
	const output = path.resolve(outDir, filename);
	const relative = path.relative(outDir, output);
	if (
		relative === ".." ||
		relative.startsWith(`..${path.sep}`) ||
		path.isAbsolute(relative)
	)
		throw new Error("Page slug resolves outside the output directory");
	return output;
}

function pageBuildOptions(
	options: BuildOptions,
	outDir: string,
	outPath: string,
): BuildOptions {
	if (options.standalone !== false) return options;
	const relativeRoot = path
		.relative(path.dirname(outPath), outDir)
		.split(path.sep)
		.join("/");
	const documentBase = relativeRoot ? `${relativeRoot}/` : "./";
	return {
		...options,
		documentBase,
		phoneApp: options.phoneApp
			? `${documentBase}${options.phoneApp}`
			: undefined,
	};
}

function writeLessonHtml(
	lesson: Lesson,
	options: BuildOptions = {},
	skipAssets = false,
): { outPath: string; html: string } {
	const outDir = path.resolve(options.outDir || "./out");
	const filename = `${lesson.meta.slug}.html`;
	const outPath = safeOutputPath(outDir, filename);
	const lessonOptions = {
		...pageBuildOptions(options, outDir, outPath),
		contentBase: lesson.meta.contentBase || options.contentBase,
	};
	validateLesson(lesson.meta, lesson.blocks, lessonOptions);
	const html = render(lesson, lessonOptions);
	const outPathDir = path.dirname(outPath);
	if (!fs.existsSync(outPathDir)) fs.mkdirSync(outPathDir, { recursive: true });
	fs.writeFileSync(outPath, html, "utf-8");
	if (options.standalone === false && !skipAssets) {
		copyAssets(outDir);
	}
	const relPath = path.relative(process.cwd(), outPath);
	logger.log(
		`  ${pc.gray("├─")} ${pc.green(relPath)} ${pc.gray(`(${lesson.blocks.length} blocks)`)}`,
	);
	return { outPath, html };
}

export function buildLesson(
	lesson: Lesson,
	options: BuildOptions = {},
): string {
	return writeLessonHtml(lesson, options, false).outPath;
}

export function buildChapter(
	chapter: Chapter,
	options: BuildOptions = {},
): string {
	options = configuredBuildOptions(options);
	options = presentationOptions(options, chapter.presentation);
	options = { ...options, standalone: options.standalone ?? false };
	if (!options.standalone && options.engineNavigation !== "document")
		options.phoneApp = "assets/phone-app.json";
	const phoneData: PhoneAppData = {
		version: 1,
		home: "index.html",
		routes: {},
	};
	// A chapter shares its runtime across pages; single-file export is opt-in.
	for (const lesson of chapter.lessons) {
		const { html } = writeLessonHtml(lesson, options, true);
		if (options.phoneApp)
			phoneData.routes[`${lesson.meta.slug}.html`] = phoneRouteFromHtml(
				html,
				lesson.meta.title,
				false,
			);
	}
	const outDir = path.resolve(options.outDir || "./out");
	const outPath = path.join(outDir, "index.html");
	const html = renderChapter(
		chapter,
		pageBuildOptions(options, outDir, outPath),
	);
	const outPathDir = path.dirname(outPath);
	if (!fs.existsSync(outPathDir)) fs.mkdirSync(outPathDir, { recursive: true });
	fs.writeFileSync(outPath, html, "utf-8");
	if (chapter.meta.slug && chapter.meta.slug !== "index") {
		const aliasPath = safeOutputPath(outDir, `${chapter.meta.slug}.html`);
		fs.mkdirSync(path.dirname(aliasPath), { recursive: true });
		const aliasHtml =
			path.dirname(aliasPath) === outDir
				? html
				: renderChapter(chapter, pageBuildOptions(options, outDir, aliasPath));
		fs.writeFileSync(aliasPath, aliasHtml, "utf-8");
	}
	if (options.standalone === false) {
		copyAssets(outDir);
	}
	if (options.phoneApp) {
		const courseRoute = phoneRouteFromHtml(html, chapter.meta.title, true);
		phoneData.routes["index.html"] = courseRoute;
		if (chapter.meta.slug)
			phoneData.routes[`${chapter.meta.slug}.html`] = courseRoute;
		fs.writeFileSync(
			path.join(outDir, "assets/phone-app.json"),
			JSON.stringify(phoneData),
		);
	}
	const relPath = path.relative(process.cwd(), outPath);
	logger.log(
		`  ${pc.gray("├─")} ${pc.green(relPath)} ${pc.gray(`(${chapter.lessons.length} lessons)`)}`,
	);
	return outPath;
}
