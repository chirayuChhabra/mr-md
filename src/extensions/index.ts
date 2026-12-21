export type { MarkedExtension } from "marked";
export { emitExtensionAssets } from "./assets.js";
export {
	type ExtensionConfigEntry,
	type LoadExtensionsOptions,
	loadExtensionRegistry,
} from "./loader.js";
export {
	ExtensionRegistry,
	type LoadedExtension,
	type ResolvedExtensionActivityItem,
} from "./registry.js";
export {
	assertPermission,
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
	defineExtension,
	EXTENSION_PERMISSIONS,
	type ExtensionActivityItem,
	type ExtensionAsset,
	type ExtensionBlockHandler,
	type ExtensionBlockRenderContext,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionChapterLayoutContext,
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
	MRMD_EXTENSION_API_VERSION,
	type MrMarkdownClientApi,
	type MrmdExtension,
	PRIVILEGED_EXTENSION_PERMISSIONS,
} from "./types.js";
