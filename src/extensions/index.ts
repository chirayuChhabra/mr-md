export type { MarkedExtension } from "marked";
export { emitExtensionAssets } from "./assets.js";
export { ExtensionBuildCache, sharedExtensionBuildCache } from "./cache.js";
export {
	type ExtensionConfigEntry,
	type LoadExtensionsOptions,
	loadExtensionRegistry,
} from "./loader.js";
export { orderExtensions } from "./order.js";
export {
	ExtensionRegistry,
	type LoadedExtension,
	type ResolvedExtensionActivityItem,
} from "./registry.js";
export { formatSchemaIssues, validateSchema } from "./schema.js";
export {
	assertPermission,
	deriveExtensionPermissions,
	getSecurityMode,
	hasPermission,
	normalizeExtensionRoutePrefix,
	resolveEffectivePermissions,
	sanitizeExtensionHeadHtml,
	sanitizeExtensionHtml,
	sanitizeExtensionIcon,
	shouldSanitizeExtensionHtml,
} from "./security.js";
export {
	type ClientExtensionActionContext,
	type ClientExtensionLifecycle,
	type Diagnostic,
	defineBlock,
	defineExtension,
	EXTENSION_PERMISSIONS,
	type ExtensionActivityItem,
	type ExtensionAsset,
	type ExtensionBlockEntry,
	type ExtensionBlockHandler,
	type ExtensionBlockIsland,
	type ExtensionBlockRenderContext,
	type ExtensionBlockRenderFn,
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
	type MrmdClientSdk,
	type MrmdExtension,
	PRIVILEGED_EXTENSION_PERMISSIONS,
	type SchemaIssue,
	type SchemaLike,
	type SourceLocation,
} from "./types.js";
