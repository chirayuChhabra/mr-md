import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import matter from "@11ty/gray-matter";
import { logger } from "./cli/logger.js";
import {
	configuredLessons,
	lessonConfiguration,
	loadMrmdConfig,
	type MrmdConfig,
	projectSettings,
	resolveLessonPath,
} from "./config.js";
import { emitExtensionAssets } from "./extensions/assets.js";
import { sharedExtensionBuildCache } from "./extensions/cache.js";
import { loadExtensionRegistry } from "./extensions/loader.js";
import type { ExtensionRegistry } from "./extensions/registry.js";
import {
	buildChapter,
	buildChapterAsync,
	buildLessonAsync,
	parseChapterAsync,
	parseLesson,
} from "./parser/mdx.js";
import {
	preloadChapterLanguages,
	preloadLanguagesFromMarkdown,
} from "./renderer/markdown/index.js";
import { phoneRouteFromHtml } from "./renderer/phone-app.js";
import { defaultExtensions } from "./stdlib/index.js";
import type { BuildOptions, Chapter, Lesson } from "./types.js";

/** Versioned handoff from Markdown compilation to Mr. Markdown rendering. */
export interface CompiledDocument {
	version: 1;
	kind: "chapter";
	chapter: Chapter;
	config: MrmdConfig;
	sourceFiles: string[];
}

export function discoverLessons(
	directory: string,
	config: MrmdConfig,
): string[] {
	const lessons = configuredLessons(config);
	if (lessons)
		return lessons.map((entry) =>
			typeof entry === "string" ? entry : entry.file,
		);
	const files = readdirSync(directory, { withFileTypes: true })
		.filter(
			(entry) =>
				(entry.isFile() || entry.isSymbolicLink()) &&
				entry.name.endsWith(".md"),
		)
		.map((entry) => {
			const file = resolveLessonPath(directory, entry.name);
			const data = matter(readFileSync(file, "utf8")).data;
			return { file: entry.name, index: Number(data.index) };
		});
	// Honor complete legacy ordering while allowing unindexed folders.
	const legacy = files.every(
		(entry) => Number.isInteger(entry.index) && entry.index > 0,
	);
	return files
		.sort(
			(a, b) =>
				(legacy ? a.index - b.index : 0) ||
				a.file.localeCompare(b.file, "en", { numeric: true }),
		)
		.map((entry) => entry.file);
}

export function compileProject(
	directory: string,
	options: BuildOptions = {},
): CompiledDocument {
	const root = path.resolve(directory);
	const config = loadMrmdConfig(root);
	if (config.extensions?.length && !options.extensionRegistry) {
		logger.warn(
			`compileProject/buildProject is synchronous and skips configured extensions (${config.extensions.length}). Use compileProjectAsync/buildProjectAsync instead.`,
		);
	}
	const files = discoverLessons(root, config);
	if (!files.length) throw new Error(`No Markdown lessons found in ${root}`);
	const title =
		config.title ??
		path
			.basename(root)
			.replace(/^\d+[-_]/, "")
			.replace(/[-_]/g, " ")
			.replace(/\b\w/g, (char) => char.toUpperCase());
	const chapter: Chapter = {
		meta: { title, slug: "index", description: config.description },
		presentation: projectSettings(config),
		lessons: files.map((file) => {
			const source = resolveLessonPath(root, file);
			const lesson = parseLesson(
				readFileSync(source, "utf8"),
				{ ...options, contentBase: path.dirname(source) },
				path.dirname(source),
				undefined,
				file,
			);
			Object.assign(lesson, lessonConfiguration(config, file));
			lesson.meta.parentSlug = "index";
			lesson.meta.parentTitle = title;
			return lesson;
		}),
	};
	const outputRoot = path.resolve(options.outDir ?? path.join(root, "out"));
	// Keep published paths distinct on case-insensitive and Unicode-normalizing hosts.
	const outputKey = (slug: string) =>
		path.resolve(outputRoot, `${slug}.html`).normalize("NFC").toLowerCase();
	const outputs = new Set([outputKey("index"), outputKey(chapter.meta.slug)]);
	for (const [index, lesson] of chapter.lessons.entries()) {
		const filename = outputKey(lesson.meta.slug);
		if (outputs.has(filename))
			throw new Error(`Duplicate or reserved lesson slug: ${lesson.meta.slug}`);
		outputs.add(filename);
		const previous = chapter.lessons[index - 1];
		const next = chapter.lessons[index + 1];
		lesson.meta.prevSlug = previous?.meta.slug;
		lesson.meta.prevTitle = previous?.meta.title;
		lesson.meta.nextSlug = next?.meta.slug;
		lesson.meta.nextTitle = next?.meta.title;
	}
	return { version: 1, kind: "chapter", chapter, config, sourceFiles: files };
}

export function buildProject(
	directory: string,
	options: BuildOptions = {},
): string {
	const document = compileProject(directory, options);
	return buildChapter(document.chapter, {
		outDir: path.join(directory, "out"),
		contentBase: path.resolve(directory),
		...options,
	});
}

export interface CompiledProjectWithExtensions extends CompiledDocument {
	registry: ExtensionRegistry;
}

function validateChapterSlugs(chapter: Chapter, outputRoot: string): void {
	const outputKey = (slug: string) =>
		path.resolve(outputRoot, `${slug}.html`).normalize("NFC").toLowerCase();
	const outputs = new Set([outputKey("index"), outputKey(chapter.meta.slug)]);
	for (const [index, lesson] of chapter.lessons.entries()) {
		const filename = outputKey(lesson.meta.slug);
		if (outputs.has(filename))
			throw new Error(`Duplicate or reserved lesson slug: ${lesson.meta.slug}`);
		outputs.add(filename);
		const previous = chapter.lessons[index - 1];
		const next = chapter.lessons[index + 1];
		lesson.meta.prevSlug = previous?.meta.slug;
		lesson.meta.prevTitle = previous?.meta.title;
		lesson.meta.nextSlug = next?.meta.slug;
		lesson.meta.nextTitle = next?.meta.title;
	}
}

export async function compileProjectAsync(
	directory: string,
	options: BuildOptions = {},
): Promise<CompiledProjectWithExtensions> {
	const root = path.resolve(directory);
	const config = loadMrmdConfig(root);
	const registry =
		options.extensionRegistry ??
		(await loadExtensionRegistry({
			projectRoot: root,
			config,
			builtins: defaultExtensions,
			...(options.isDev ? { buildCache: sharedExtensionBuildCache } : {}),
		}));
	const files = discoverLessons(root, config);
	if (!files.length) throw new Error(`No Markdown lessons found in ${root}`);
	const title =
		config.title ??
		path
			.basename(root)
			.replace(/^\d+[-_]/, "")
			.replace(/[-_]/, " ")
			.replace(/\b\w/g, (char) => char.toUpperCase());

	const standalone = options.standalone ?? false;
	const rawLessons: Lesson[] = [];
	for (const file of files) {
		const source = resolveLessonPath(root, file);
		const parseOpts: BuildOptions = {
			...options,
			standalone,
			extensionRegistry: registry,
			contentBase: path.dirname(source),
		};
		const rawSource = await registry.beforeParse(readFileSync(source, "utf8"), {
			filePath: source,
			options: parseOpts,
		});
		await preloadLanguagesFromMarkdown(rawSource);
		let lesson = parseLesson(
			rawSource,
			parseOpts,
			path.dirname(source),
			undefined,
			file,
		);
		Object.assign(lesson, lessonConfiguration(config, file));
		lesson.meta.parentSlug = "index";
		lesson.meta.parentTitle = title;
		lesson = await registry.transformLesson(lesson, parseOpts);
		rawLessons.push(lesson);
	}

	let chapter: Chapter = {
		meta: { title, slug: "index", description: config.description },
		presentation: projectSettings(config),
		lessons: rawLessons,
	};
	const chapterOpts: BuildOptions = {
		...options,
		standalone,
		extensionRegistry: registry,
	};
	chapter = await registry.transformChapter(chapter, chapterOpts);

	const outputRoot = path.resolve(options.outDir ?? path.join(root, "out"));
	validateChapterSlugs(chapter, outputRoot);
	return {
		version: 1,
		kind: "chapter",
		chapter,
		config,
		sourceFiles: files,
		registry,
	};
}

function hasCustomExtensionLayout(registry: ExtensionRegistry): boolean {
	return registry
		.getLoaded()
		.some(
			(loaded) =>
				typeof loaded.extension.layout === "function" ||
				typeof loaded.extension.chapterLayout === "function",
		);
}

function hasExtensionHtmlTransform(registry: ExtensionRegistry): boolean {
	return registry
		.getLoaded()
		.some((loaded) => typeof loaded.extension.transformHtml === "function");
}

async function applyChapterHtmlTransforms(
	registry: ExtensionRegistry,
	chapter: Chapter,
	indexPath: string,
	outDir: string,
	buildOpts: BuildOptions,
): Promise<void> {
	if (!hasExtensionHtmlTransform(registry)) return;

	const transformedLessons = new Map<string, string>();
	for (const lesson of chapter.lessons) {
		const filePath = path.join(outDir, `${lesson.meta.slug}.html`);
		const html = readFileSync(filePath, "utf8");
		const next = await registry.transformHtml(html, {
			lesson,
			options: buildOpts,
		});
		if (next !== html) writeFileSync(filePath, next, "utf8");
		transformedLessons.set(`${lesson.meta.slug}.html`, next);
	}

	const indexHtml = readFileSync(indexPath, "utf8");
	const nextIndex = await registry.transformHtml(indexHtml, {
		chapter,
		options: buildOpts,
	});
	if (nextIndex !== indexHtml) writeFileSync(indexPath, nextIndex, "utf8");

	let nextAliasHtml: string | undefined;
	if (chapter.meta.slug && chapter.meta.slug !== "index") {
		const aliasPath = path.join(outDir, `${chapter.meta.slug}.html`);
		if (existsSync(aliasPath)) {
			const aliasHtml = readFileSync(aliasPath, "utf8");
			const nextAlias = await registry.transformHtml(aliasHtml, {
				chapter,
				options: buildOpts,
			});
			nextAliasHtml = nextAlias;
			if (nextAlias !== aliasHtml) writeFileSync(aliasPath, nextAlias, "utf8");
		}
	}

	const phoneAppPath = path.join(outDir, "assets/phone-app.json");
	if (
		buildOpts.standalone !== true &&
		buildOpts.engineNavigation !== "document" &&
		existsSync(phoneAppPath)
	) {
		const routes: Record<string, ReturnType<typeof phoneRouteFromHtml>> = {};
		for (const lesson of chapter.lessons) {
			const routeKey = `${lesson.meta.slug}.html`;
			const html = transformedLessons.get(routeKey);
			if (html !== undefined) {
				routes[routeKey] = phoneRouteFromHtml(html, lesson.meta.title, false);
			}
		}
		const courseRoute = phoneRouteFromHtml(nextIndex, chapter.meta.title, true);
		routes["index.html"] = courseRoute;
		if (chapter.meta.slug && chapter.meta.slug !== "index") {
			routes[`${chapter.meta.slug}.html`] =
				nextAliasHtml !== undefined
					? phoneRouteFromHtml(nextAliasHtml, chapter.meta.title, true)
					: courseRoute;
		}
		writeFileSync(
			phoneAppPath,
			JSON.stringify({ version: 1, home: "index.html", routes }),
		);
	}
}

export async function buildProjectAsync(
	directory: string,
	options: BuildOptions = {},
): Promise<string> {
	const root = path.resolve(directory);
	const outDir = path.resolve(options.outDir ?? path.join(root, "out"));
	const standalone = options.standalone === true;
	const doc = await compileProjectAsync(root, {
		...options,
		outDir,
		standalone,
	});
	await preloadChapterLanguages(doc.chapter.lessons);
	const extensionAssets = await emitExtensionAssets(doc.registry, outDir, {
		standalone,
	});
	const hasCustomLayout = hasCustomExtensionLayout(doc.registry);
	const buildOpts: BuildOptions = {
		outDir,
		contentBase: root,
		...(hasCustomLayout ? { engineNavigation: "document" as const } : {}),
		...options,
		standalone,
		extensionRegistry: doc.registry,
		extensionAssets,
	};
	const indexPath = await buildChapterAsync(doc.chapter, buildOpts);

	await applyChapterHtmlTransforms(
		doc.registry,
		doc.chapter,
		indexPath,
		outDir,
		buildOpts,
	);

	await doc.registry.buildEnd({
		outDir,
		projectRoot: root,
		chapter: doc.chapter,
		options: buildOpts,
	});
	return indexPath;
}

export async function buildFileAsync(
	filePath: string,
	options: BuildOptions = {},
): Promise<{ outPath: string; slug?: string; registry: ExtensionRegistry }> {
	const resolvedFile = path.resolve(filePath);
	const contentBase = path.dirname(resolvedFile);
	const outDir = path.resolve(options.outDir ?? path.join(contentBase, "out"));
	const config = loadMrmdConfig(contentBase);
	const { presentation } = lessonConfiguration(
		config,
		path.basename(resolvedFile),
	);
	const registry =
		options.extensionRegistry ??
		(await loadExtensionRegistry({
			projectRoot: contentBase,
			config,
			builtins: defaultExtensions,
			...(options.isDev ? { buildCache: sharedExtensionBuildCache } : {}),
		}));
	const rawFileContent = readFileSync(resolvedFile, "utf8");
	const content = await registry.beforeParse(rawFileContent, {
		filePath: resolvedFile,
		options: { ...options, contentBase, extensionRegistry: registry },
	});
	await preloadLanguagesFromMarkdown(content);
	const parsed = matter(content);
	const isChapter =
		parsed.data.chapter === true || parsed.data.type === "chapter";
	const standalone = isChapter
		? options.standalone === true
		: options.standalone !== false;
	const extensionAssets = await emitExtensionAssets(registry, outDir, {
		standalone,
	});
	const hasCustomLayout = hasCustomExtensionLayout(registry);
	const baseOpts: BuildOptions = {
		outDir,
		contentBase,
		presentation,
		...(hasCustomLayout ? { engineNavigation: "document" as const } : {}),
		...options,
		standalone,
		extensionRegistry: registry,
		extensionAssets,
	};

	if (isChapter) {
		let chapter = await parseChapterAsync(content, baseOpts, contentBase);
		chapter = await registry.transformChapter(chapter, baseOpts);
		await preloadChapterLanguages(chapter.lessons);
		validateChapterSlugs(chapter, outDir);
		const outPath = await buildChapterAsync(chapter, baseOpts);
		await applyChapterHtmlTransforms(
			registry,
			chapter,
			outPath,
			outDir,
			baseOpts,
		);
		await registry.buildEnd({
			outDir,
			projectRoot: contentBase,
			chapter,
			options: baseOpts,
		});
		return { outPath, registry };
	}

	let lesson = parseLesson(
		content,
		baseOpts,
		contentBase,
		undefined,
		path.basename(resolvedFile),
	);
	lesson = await registry.transformLesson(lesson, baseOpts);
	await preloadChapterLanguages([lesson]);
	const outPath = await buildLessonAsync(lesson, baseOpts);
	if (hasExtensionHtmlTransform(registry)) {
		const html = readFileSync(outPath, "utf8");
		const next = await registry.transformHtml(html, {
			lesson,
			options: baseOpts,
		});
		if (next !== html) writeFileSync(outPath, next, "utf8");
	}
	await registry.buildEnd({
		outDir,
		projectRoot: contentBase,
		lesson,
		options: baseOpts,
	});
	return { outPath, slug: lesson.meta.slug, registry };
}
