import type { Block, ExtensionBlock } from "../types.js";
import {
	type ExtensionBlockHandler,
	type InferSchema,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
	type SchemaLike,
} from "./types.js";

export type { MarkedExtension } from "marked";
export type { NavItem } from "../renderer/utils.js";
export type {
	Block,
	BuildOptions,
	Chapter,
	ChapterMeta,
	ExtensionBlock,
	Lesson,
	LessonMeta,
} from "../types.js";
export {
	type Diagnostic,
	EXTENSION_PERMISSIONS,
	type ExtensionActivityItem,
	type ExtensionBlockEntry,
	type ExtensionBlockHandler,
	type ExtensionBlockIsland,
	type ExtensionBlockRenderContext,
	type ExtensionBlockRenderFn,
	type ExtensionBlockRenderOutput,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionChapterLayoutContext,
	type ExtensionCliCommand,
	type ExtensionCliContext,
	type ExtensionDevHotChannel,
	type ExtensionDevServer,
	type ExtensionEmbedContext,
	type ExtensionEmbedHandler,
	type ExtensionEmbedInput,
	type ExtensionHtmlContext,
	type ExtensionLayoutContext,
	type ExtensionLessonBadge,
	type ExtensionLessonBadgeContext,
	type ExtensionMarkdownContext,
	type ExtensionParseContext,
	type ExtensionPermission,
	type ExtensionSetupContext,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	type ExtensionThemeDefinition,
	type ExtensionTransformContext,
	type InferSchema,
	type IslandHydrateStrategy,
	MRMD_EXTENSION_API_VERSION,
	MRMD_MIN_EXTENSION_API_VERSION,
	type MrmdExtension,
	type MrmdHistoryApi,
	type MrmdTransientCloseReason,
	type MrmdTransientView,
	PRIVILEGED_EXTENSION_PERMISSIONS,
	type SchemaIssue,
	type SchemaLike,
	type SourceLocation,
	type StandardSchemaResult,
} from "./types.js";

/**
 * Escape text for safe insertion into HTML element content.
 */
export function escHtml(value: unknown): string {
	return String(value ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

/**
 * Escape text for safe insertion into double-quoted HTML attribute values.
 */
export function escAttr(value: unknown): string {
	return escHtml(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Serialize a value as JSON safe for embedding inside an inline `<script>` tag.
 * Escapes `<`, `>`, `&`, and JS line separators (`U+2028`, `U+2029`).
 */
export function escapeScriptJson(value: unknown): string {
	const json = JSON.stringify(value);
	if (json === undefined) return "undefined";
	return json
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

/**
 * Define a typed Mr. Markdown extension with zero runtime overhead.
 */
export function defineExtension<
	TSchema extends SchemaLike | undefined = undefined,
>(
	extension: Omit<
		MrmdExtension<InferSchema<TSchema, Record<string, unknown>>>,
		"settings"
	> & {
		readonly settings?: TSchema;
	},
): MrmdExtension<InferSchema<TSchema, Record<string, unknown>>> {
	return {
		apiVersion: MRMD_EXTENSION_API_VERSION,
		...extension,
	} as MrmdExtension<InferSchema<TSchema, Record<string, unknown>>>;
}

/**
 * Define a typed block handler with optional prop schema validation and island hydration.
 * Defaults to `ExtensionBlock` so `block.body` and `block.props` are directly accessible.
 */
export function defineBlock<
	TSchema extends SchemaLike | undefined = undefined,
	TBlock extends Block = ExtensionBlock,
>(
	handler: Omit<
		ExtensionBlockHandler<
			TBlock,
			InferSchema<TSchema, Record<string, string | undefined>>
		>,
		"props"
	> & {
		readonly props?: TSchema;
	},
): ExtensionBlockHandler<
	TBlock,
	InferSchema<TSchema, Record<string, string | undefined>>
> {
	return handler as ExtensionBlockHandler<
		TBlock,
		InferSchema<TSchema, Record<string, string | undefined>>
	>;
}
