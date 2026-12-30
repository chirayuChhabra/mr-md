import type { Block, ExtensionBlock } from "../types.js";
import {
	type ExtensionBlockHandler,
	type InferSchema,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
	type SchemaLike,
} from "./types.js";

export type { MarkedExtension } from "marked";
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
	type ClientExtensionActionContext,
	type ClientExtensionLifecycle,
	type Diagnostic,
	EXTENSION_PERMISSIONS,
	type ExtensionActivityItem,
	type ExtensionAsset,
	type ExtensionBlockHandler,
	type ExtensionBlockIsland,
	type ExtensionBlockMultiTargetResult,
	type ExtensionBlockRenderContext,
	type ExtensionBlockRenderOutput,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionChapterLayoutContext,
	type ExtensionDevHotChannel,
	type ExtensionDevServer,
	type ExtensionHtmlContext,
	type ExtensionLayoutContext,
	type ExtensionMarkdownContext,
	type ExtensionParseContext,
	type ExtensionPermission,
	type ExtensionSecurityMode,
	type ExtensionSecurityPolicy,
	type ExtensionSetupContext,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	type ExtensionTransformContext,
	type InferSchema,
	type IslandHydrateStrategy,
	MRMD_EXTENSION_API_VERSION,
	type MrMarkdownClientApi,
	type MrMarkdownHistoryApi,
	type MrmdBlockState,
	type MrmdClientSdk,
	type MrmdCommandOptions,
	type MrmdEventMap,
	type MrmdExtension,
	type MrmdPageInfo,
	type MrmdPanelHandle,
	type MrmdPanelOptions,
	type MrmdServicesApi,
	type MrmdStateApi,
	type MrmdStateStorage,
	type MrmdThemeEvent,
	type MrmdToastOptions,
	type MrmdUiApi,
	PRIVILEGED_EXTENSION_PERMISSIONS,
	type SchemaIssue,
	type SchemaLike,
	type SourceLocation,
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
 * Define a typed Mr. Markdown extension with zero runtime overhead.
 */
export function defineExtension<
	TSchema extends SchemaLike | undefined = undefined,
>(
	extension: Omit<MrmdExtension<InferSchema<TSchema>>, "settings"> & {
		readonly settings?: TSchema;
	},
): MrmdExtension<InferSchema<TSchema>> {
	return {
		apiVersion: MRMD_EXTENSION_API_VERSION,
		...extension,
	} as MrmdExtension<InferSchema<TSchema>>;
}

/**
 * Define a typed block handler with optional prop schema validation and island hydration.
 * Defaults to `ExtensionBlock` so `block.body` and `block.props` are directly accessible.
 */
export function defineBlock<
	TBlock extends Block = ExtensionBlock,
	TSchema extends SchemaLike | undefined = undefined,
>(
	handler: Omit<
		ExtensionBlockHandler<TBlock, InferSchema<TSchema>>,
		"props"
	> & {
		readonly props?: TSchema;
	},
): ExtensionBlockHandler<TBlock, InferSchema<TSchema>> {
	return handler as ExtensionBlockHandler<TBlock, InferSchema<TSchema>>;
}
