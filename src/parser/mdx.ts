import matter from "@11ty/gray-matter";
import * as fs from "fs";
import { marked, type Tokens } from "marked";
import * as path from "path";
import pc from "picocolors";
import { z } from "zod";
import {
	extractYouTubeId,
	extractYouTubeStart,
	isYouTubeUrl,
} from "../builder/utils.js";
import { logger } from "../cli/logger.js";
import { presentationOptions } from "../config.js";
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
import {
	BUILTIN_BLOCK_NAMES,
	buildExtensionBlock,
	isExtensionDirective,
	isExtensionTag,
	matchCompleteTag,
	parseAttributes,
	parseOpeningTag,
	SUPPORTED_TAGS,
	updateDirectiveDepth,
	updateTagDepth,
} from "./extension-syntax.js";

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

export function parseLesson(
	content: string,
	options: BuildOptions = {},
	callerDir: string = process.cwd(),
	defaultTitle?: string,
	filename?: string,
): Lesson {
	const normalizedContent = content.replace(/\r\n?/g, "\n");
	const parsed = matter(normalizedContent);
	const validation = LessonFrontmatterSchema.safeParse(parsed.data);

	if (!validation.success) {
		const details = validation.error.issues
			.map((err) => `${err.path.join(".") || "frontmatter"}: ${err.message}`)
			.join("; ");
		logger.error(`Frontmatter Validation Error: ${details}`);
		throw new Error(
			`Invalid Frontmatter in ${filename ? `"${filename}"` : "Lesson"}: ${details}`,
		);
	}
	const data = validation.data;

	const bodyStartIdx = Math.max(
		0,
		normalizedContent.length - parsed.content.length,
	);
	let frontmatterLineOffset = 0;
	for (let i = 0; i < bodyStartIdx; i++) {
		if (normalizedContent.charCodeAt(i) === 10) frontmatterLineOffset++;
	}
	let tokenCursor = 0;
	const locateToken = (raw: string) => {
		const idx = parsed.content.indexOf(raw, tokenCursor);
		const pos = idx !== -1 ? idx : tokenCursor;
		if (idx !== -1) tokenCursor = idx + raw.length;
		let linesBefore = 0;
		for (let i = 0; i < pos; i++) {
			if (parsed.content.charCodeAt(i) === 10) linesBefore++;
		}
		return {
			...(filename ? { file: filename } : {}),
			line: frontmatterLineOffset + linesBefore + 1,
			column: 1,
		};
	};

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

	const slugifyPart = (raw: string) =>
		raw
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/(^-|-$)/g, "");
	const derivedSlug = filename
		? filename
				.replace(/\.md$/i, "")
				.split(/[\\/]/)
				.filter(Boolean)
				.map(slugifyPart)
				.filter(Boolean)
				.join("/")
		: slugifyPart(resolvedTitle);

	const meta: LessonMeta = {
		...data,
		title: resolvedTitle,
		slug: data.slug || derivedSlug || slugifyPart(resolvedTitle),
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
		const tokenLoc = locateToken(token.raw);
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
					...(img.title ? { label: img.title } : {}),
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

			const completeTag = matchCompleteTag(trimmedText);

			// Check for <div class="columns">
			const divMatch = trimmedText.match(
				/^<div\s+([^>]*class=["'](?:[^"']*\s+)?columns(?:\s+[^"']*)?["'][^>]*)>(.*?)<\/div>$/is,
			);

			if (completeTag && SUPPORTED_TAGS.includes(completeTag.tag)) {
				if (completeTag.tag === "columns") {
					isColumns = true;
					attrs = parseAttributes(completeTag.attrString);
					innerContent = completeTag.body;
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
			if (completeTag) {
				if (isExtensionTag(completeTag.tag, options)) {
					flushMarkdown();
					blocks.push(
						buildExtensionBlock(
							completeTag.tag,
							completeTag.attrString,
							completeTag.body,
							tokenLoc,
						),
					);
					continue;
				}
			}

			// Multi-token extension tag separated by blank lines (<demo-card ...>\n\n...\n\n</demo-card>)
			const openTag = parseOpeningTag(trimmedText);
			if (
				openTag &&
				!openTag.selfClosing &&
				isExtensionTag(openTag.tag, options)
			) {
				const loc = tokenLoc;
				const afterOpen = trimmedText.slice(openTag.endIndex);
				const startDepth = updateTagDepth(afterOpen, openTag.tag, 1);
				if (startDepth.depth === 0 && startDepth.closeStart !== -1) {
					flushMarkdown();
					blocks.push(
						buildExtensionBlock(
							openTag.tag,
							openTag.attrString,
							afterOpen.slice(0, startDepth.closeStart),
							loc,
						),
					);
					const trailing = afterOpen.slice(startDepth.closeEnd).trim();
					if (trailing) {
						const extraTokens = marked.lexer(trailing);
						tokens.splice(tokenIdx + 1, 0, ...extraTokens);
					}
					continue;
				}
				if (startDepth.depth > 0) {
					let depth = startDepth.depth;
					let endIdx = -1;
					let trailingAfterClose = "";
					let collected = afterOpen
						? `${afterOpen.replace(/^\n/, "")}\n\n`
						: "";
					for (let j = tokenIdx + 1; j < tokens.length; j++) {
						const nextToken = tokens[j];
						const nextRaw = nextToken.raw;
						if (nextToken.type === "code") {
							collected += nextRaw;
							continue;
						}
						const step = updateTagDepth(nextRaw, openTag.tag, depth);
						if (step.depth === 0 && step.closeStart !== -1) {
							collected += nextRaw.slice(0, step.closeStart);
							trailingAfterClose = nextRaw.slice(step.closeEnd).trim();
							endIdx = j;
							break;
						}
						depth = step.depth;
						collected += nextRaw;
					}
					if (endIdx !== -1) {
						for (let k = tokenIdx + 1; k <= endIdx; k++) {
							locateToken(tokens[k].raw);
						}
						flushMarkdown();
						blocks.push(
							buildExtensionBlock(
								openTag.tag,
								openTag.attrString,
								collected,
								loc,
							),
						);
						if (trailingAfterClose) {
							const extraTokens = marked.lexer(trailingAfterClose);
							tokens.splice(endIdx + 1, 0, ...extraTokens);
						}
						tokenIdx = endIdx;
						continue;
					}
				}
			}
		}

		// Check for :::extension-name props\n...\n::: (single or multi-token) OR single-line <custom-tag ...>
		if (token.type === "paragraph") {
			const rawTrimmed = token.raw.trim();
			const openDirMatch = rawTrimmed.match(
				/^(:{3,})([a-z][a-z0-9_-]*)(?:[ \t]+([^\n]*))?(?:\n([\s\S]*))?$/i,
			);
			if (openDirMatch) {
				const fenceLenMin = openDirMatch[1].length;
				const extName = openDirMatch[2].toLowerCase();
				if (isExtensionDirective(extName, options)) {
					const loc = tokenLoc;
					const rest = openDirMatch[4] ?? "";
					const inlineClose = rest
						? updateDirectiveDepth(rest, extName, 1, fenceLenMin)
						: { depth: 1, closeStart: -1, afterClose: "" };
					if (inlineClose.depth === 0 && inlineClose.closeStart !== -1) {
						flushMarkdown();
						blocks.push(
							buildExtensionBlock(
								extName,
								openDirMatch[3] || "",
								rest.slice(0, inlineClose.closeStart),
								loc,
							),
						);
						const trailing = inlineClose.afterClose.trim();
						if (trailing) {
							const extraTokens = marked.lexer(trailing);
							tokens.splice(tokenIdx + 1, 0, ...extraTokens);
						}
						continue;
					}
					let depth = inlineClose.depth;
					let endIdx = -1;
					let trailingAfterClose = "";
					let collected = rest ? `${rest}\n\n` : "";
					for (let j = tokenIdx + 1; j < tokens.length; j++) {
						const nextToken = tokens[j];
						const nextRaw = nextToken.raw;
						if (nextToken.type === "code") {
							collected += nextRaw;
							continue;
						}
						const step = updateDirectiveDepth(
							nextRaw,
							extName,
							depth,
							fenceLenMin,
						);
						if (step.depth === 0 && step.closeStart !== -1) {
							collected += nextRaw.slice(0, step.closeStart);
							trailingAfterClose = step.afterClose.trim();
							endIdx = j;
							break;
						}
						depth = step.depth;
						collected += nextRaw;
					}
					if (endIdx !== -1) {
						for (let k = tokenIdx + 1; k <= endIdx; k++) {
							locateToken(tokens[k].raw);
						}
						flushMarkdown();
						blocks.push(
							buildExtensionBlock(
								extName,
								openDirMatch[3] || "",
								collected,
								loc,
							),
						);
						if (trailingAfterClose) {
							const extraTokens = marked.lexer(trailingAfterClose);
							tokens.splice(endIdx + 1, 0, ...extraTokens);
						}
						tokenIdx = endIdx;
						continue;
					}
				} else if (
					options.extensionRegistry &&
					!BUILTIN_BLOCK_NAMES.has(extName)
				) {
					const locStr = tokenLoc.file
						? `${tokenLoc.file}:${tokenLoc.line}:1`
						: `line ${tokenLoc.line}`;
					const msg = `Unknown directive ":::${extName}" at ${locStr}. Did you forget to add its extension in mrmd.config.json (e.g. \`mr-md add <pkg>\`)?`;
					options.extensionRegistry.recordDiagnostic(
						{
							severity: "warning",
							code: "UNKNOWN_EXTENSION_BLOCK",
							message: msg,
							...tokenLoc,
						},
						options,
					);
					logger.warn(`  ⚠ ${msg}`);
				}
			}
			const inlineCompleteTag = matchCompleteTag(rawTrimmed);
			if (inlineCompleteTag && isExtensionTag(inlineCompleteTag.tag, options)) {
				flushMarkdown();
				blocks.push(
					buildExtensionBlock(
						inlineCompleteTag.tag,
						inlineCompleteTag.attrString,
						inlineCompleteTag.body,
						tokenLoc,
					),
				);
				continue;
			}
			const inlineOpenTag = parseOpeningTag(rawTrimmed);
			if (
				inlineOpenTag &&
				!inlineOpenTag.selfClosing &&
				isExtensionTag(inlineOpenTag.tag, options)
			) {
				const loc = tokenLoc;
				const afterOpen = rawTrimmed.slice(inlineOpenTag.endIndex);
				const startDepth = updateTagDepth(afterOpen, inlineOpenTag.tag, 1);
				if (startDepth.depth === 0 && startDepth.closeStart !== -1) {
					flushMarkdown();
					blocks.push(
						buildExtensionBlock(
							inlineOpenTag.tag,
							inlineOpenTag.attrString,
							afterOpen.slice(0, startDepth.closeStart),
							loc,
						),
					);
					const trailing = afterOpen.slice(startDepth.closeEnd).trim();
					if (trailing) {
						const extraTokens = marked.lexer(trailing);
						tokens.splice(tokenIdx + 1, 0, ...extraTokens);
					}
					continue;
				}
			}
		}

		// Not a recognized HTML tag, treat as markdown
		currentMarkdown += token.raw;
	}

	flushMarkdown();

	return {
		meta,
		blocks,
		...(filename ? { sourceFile: filename } : {}),
	};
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
					if (
						relLesson === ".." ||
						relLesson.startsWith(`..${path.sep}`) ||
						path.isAbsolute(relLesson)
					) {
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

export async function parseChapterAsync(
	content: string,
	options: BuildOptions = {},
	callerDir: string = process.cwd(),
): Promise<Chapter> {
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
	const lessonRefs: Array<{ title: string; fullPath: string }> = [];

	// biome-ignore lint/suspicious/noExplicitAny: token AST traversal
	const collectLessons = (tokenList: any[]) => {
		for (const token of tokenList) {
			if (
				token.type === "link" &&
				typeof token.href === "string" &&
				token.href.endsWith(".md")
			) {
				const chapterRoot = options.contentBase || callerDir;
				const fullPath = path.resolve(chapterRoot, token.href);
				if (fs.existsSync(fullPath)) {
					const relLesson = path.relative(
						fs.realpathSync(path.resolve(chapterRoot)),
						fs.realpathSync(fullPath),
					);
					if (
						relLesson === ".." ||
						relLesson.startsWith(`..${path.sep}`) ||
						path.isAbsolute(relLesson)
					) {
						continue;
					}
					lessonRefs.push({ title: token.text, fullPath });
				} else {
					logger.warn(`[Chapter] Warning: Lesson file not found: ${fullPath}`);
				}
			} else if (token.tokens) {
				collectLessons(token.tokens);
			} else if (token.type === "list" && token.items) {
				for (const item of token.items) {
					if (item.tokens) {
						collectLessons(item.tokens);
					}
				}
			}
		}
	};
	collectLessons(tokens);

	const registry = options.extensionRegistry;
	const { preloadLanguagesFromMarkdown } = await import(
		"../renderer/markdown/index.js"
	);
	const lessons: Lesson[] = [];
	for (const { title, fullPath } of lessonRefs) {
		const lessonOptions: BuildOptions = {
			...options,
			contentBase: path.dirname(fullPath),
			contentRoot:
				options.contentRoot ?? path.resolve(options.contentBase || callerDir),
		};
		const rawSource = fs.readFileSync(fullPath, "utf-8");
		const lessonContent = registry
			? await registry.beforeParse(rawSource, {
					filePath: fullPath,
					options: lessonOptions,
				})
			: rawSource;
		await preloadLanguagesFromMarkdown(lessonContent);
		let lesson = parseLesson(
			lessonContent,
			lessonOptions,
			path.dirname(fullPath),
			title,
			path.basename(fullPath),
		);
		lesson.meta.parentSlug = lesson.meta.parentSlug || meta.slug;
		lesson.meta.parentTitle = lesson.meta.parentTitle || meta.title;
		if (registry) {
			lesson = await resolveLessonEmbeds(lesson, lessonOptions);
			lesson = await registry.transformLesson(lesson, lessonOptions);
		}
		lessons.push(lesson);
	}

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

import { copyAssets } from "../builder/utils.js";
import { validateLesson } from "../builder/validation.js";
import type { PhoneAppData } from "../phone-app-data.js";
import {
	render,
	renderAsync,
	renderChapter,
	renderChapterAsync,
	resolveLessonEmbeds,
} from "../renderer/index.js";

export { resolveLessonEmbeds };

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

async function writeLessonHtmlAsync(
	lesson: Lesson,
	options: BuildOptions = {},
	skipAssets = false,
): Promise<{ outPath: string; html: string }> {
	const outDir = path.resolve(options.outDir || "./out");
	const filename = `${lesson.meta.slug}.html`;
	const outPath = safeOutputPath(outDir, filename);
	const lessonOptions = {
		...pageBuildOptions(options, outDir, outPath),
		contentBase: lesson.meta.contentBase || options.contentBase,
	};
	const resolvedLesson = await resolveLessonEmbeds(lesson, lessonOptions);
	validateLesson(resolvedLesson.meta, resolvedLesson.blocks, lessonOptions);
	const html = await renderAsync(resolvedLesson, lessonOptions);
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

export async function buildLessonAsync(
	lesson: Lesson,
	options: BuildOptions = {},
): Promise<string> {
	const { outPath } = await writeLessonHtmlAsync(lesson, options, false);
	if (options.standalone === false && options.extensionRegistry) {
		options.extensionRegistry.flushEmittedAssets(
			path.resolve(options.outDir || "./out"),
		);
	}
	return outPath;
}

export function buildChapter(
	chapter: Chapter,
	options: BuildOptions = {},
): string {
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

export async function buildChapterAsync(
	chapter: Chapter,
	options: BuildOptions = {},
): Promise<string> {
	options = presentationOptions(options, chapter.presentation);
	options = { ...options, standalone: options.standalone ?? false };
	if (!options.standalone && options.engineNavigation !== "document")
		options.phoneApp = "assets/phone-app.json";
	const phoneData: PhoneAppData = {
		version: 1,
		home: "index.html",
		routes: {},
	};
	for (const lesson of chapter.lessons) {
		const { html } = await writeLessonHtmlAsync(lesson, options, true);
		if (options.phoneApp)
			phoneData.routes[`${lesson.meta.slug}.html`] = phoneRouteFromHtml(
				html,
				lesson.meta.title,
				false,
			);
	}
	const outDir = path.resolve(options.outDir || "./out");
	const outPath = path.join(outDir, "index.html");
	const html = await renderChapterAsync(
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
				: await renderChapterAsync(
						chapter,
						pageBuildOptions(options, outDir, aliasPath),
					);
		fs.writeFileSync(aliasPath, aliasHtml, "utf-8");
	}
	if (options.standalone === false) {
		copyAssets(outDir);
		options.extensionRegistry?.flushEmittedAssets(outDir);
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
