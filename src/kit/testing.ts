import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { emitExtensionAssets } from "../extensions/assets.js";
import {
	type ExtensionConfigEntry,
	loadExtensionRegistry,
} from "../extensions/loader.js";
import type {
	Diagnostic,
	ExtensionAsset,
	ExtensionSecurityPolicy,
} from "../extensions/types.js";
import { parseLesson } from "../parser/mdx.js";
import { renderLessonDetailed } from "../renderer/index.js";
import { preloadLanguagesFromMarkdown } from "../renderer/markdown/index.js";
import { phoneRouteFromHtml } from "../renderer/phone-app.js";
import { defaultExtensions } from "../stdlib/index.js";
import type { BuildOptions, Lesson } from "../types.js";

export type { ExtensionConfigEntry } from "../extensions/loader.js";
export type {
	Diagnostic,
	ExtensionAsset,
	ExtensionSecurityPolicy,
} from "../extensions/types.js";

export interface RenderLessonTestOptions {
	/** Extensions to load for this test render. */
	extensions?: ExtensionConfigEntry[];
	/** Security policy override (defaults to standard trusted + sanitized HTML). */
	security?: ExtensionSecurityPolicy;
	/** Project root directory for resolving relative paths/extensions. */
	projectRoot?: string;
	/** Virtual filename used in source-location diagnostics (default: `"lesson.md"`). */
	filePath?: string;
	/** Strict mode (default: `true`). Set `false` or `isDev: true` to collect soft warnings instead of throwing. */
	strict?: boolean;
	/** Simulate `mr-md dev` soft diagnostic behavior. */
	isDev?: boolean;
	/** Standalone mode (inlines emitted assets as data URIs). Default: `false`. */
	standalone?: boolean;
	/** Additional BuildOptions passed to the renderer. */
	buildOptions?: Partial<BuildOptions>;
}

export interface RenderLessonTestResult {
	/** Full rendered desktop HTML page (after `transformHtml`). */
	html: string;
	/** Mobile reading view extracted via `phoneRouteFromHtml` (honoring `phone` block targets). */
	phone: string;
	/** Searchable text segments emitted by blocks (`text` targets). */
	text: string[];
	/** Structured warnings and errors emitted during parsing and rendering. */
	diagnostics: Diagnostic[];
	/** Dynamic assets emitted via `ctx.emitAsset()` plus bundled extension assets. */
	assets: ExtensionAsset[];
	/** Final transformed Lesson AST. */
	lesson: Lesson;
}

/**
 * Compile and render a Markdown lesson string in memory for extension unit and snapshot tests.
 */
export async function renderLesson(
	markdown: string,
	options: RenderLessonTestOptions = {},
): Promise<RenderLessonTestResult> {
	const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
	const filePath = options.filePath ?? "lesson.md";
	const standalone = options.standalone ?? false;
	const registry = await loadExtensionRegistry({
		projectRoot,
		builtins: defaultExtensions,
		extra: options.extensions ?? [],
		silent: true,
		config: options.security
			? { extensionSecurity: options.security }
			: undefined,
	});

	const hasDiskBackedExt = registry
		.getLoaded()
		.some((loaded) => !loaded.builtin && Boolean(loaded.baseDir));
	let extensionAssets: ExtensionAsset[] = [];
	if (hasDiskBackedExt) {
		if (standalone) {
			extensionAssets = await emitExtensionAssets(registry, projectRoot, {
				standalone: true,
			});
		} else {
			// Emit into an isolated temp folder so projectRoot stays untouched while
			// islandEntryHref and non-standalone asset links resolve identically to real builds.
			const scratchOut = mkdtempSync(path.join(tmpdir(), "mrmd-test-assets-"));
			try {
				extensionAssets = await emitExtensionAssets(registry, scratchOut, {
					standalone: false,
				});
			} finally {
				rmSync(scratchOut, { recursive: true, force: true });
			}
		}
	}

	const diagnostics: Diagnostic[] = [];
	const buildOpts: BuildOptions = {
		contentBase: projectRoot,
		strict: options.strict ?? true,
		isDev: options.isDev ?? false,
		standalone,
		...options.buildOptions,
		extensionRegistry: registry,
		extensionAssets,
		diagnostics,
	};

	const preprocessed = await registry.beforeParse(markdown, {
		filePath,
		options: buildOpts,
	});
	await preloadLanguagesFromMarkdown(preprocessed);
	let lesson = parseLesson(
		preprocessed,
		buildOpts,
		projectRoot,
		undefined,
		filePath,
	);
	lesson = await registry.transformLesson(lesson, buildOpts);

	const rendered = await renderLessonDetailed(lesson, buildOpts);
	const html = await registry.transformHtml(rendered.html, {
		lesson,
		options: buildOpts,
	});

	let phone = "";
	try {
		phone = phoneRouteFromHtml(html, lesson.meta.title, false).main;
	} catch {
		phone = "";
	}

	return {
		html,
		phone,
		text: rendered.text,
		diagnostics: [...registry.getDiagnostics()],
		assets: [...extensionAssets, ...registry.getEmittedAssets()],
		lesson,
	};
}
