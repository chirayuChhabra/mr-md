export { emitExtensionAssets } from "./assets.js";
export {
	type ExtensionConfigEntry,
	type LoadExtensionsOptions,
	loadExtensionRegistry,
} from "./loader.js";
export { ExtensionRegistry, type LoadedExtension } from "./registry.js";
export {
	defineExtension,
	type ExtensionAsset,
	type ExtensionBlockHandler,
	type ExtensionBlockRenderContext,
	type ExtensionBlockRenderResult,
	type ExtensionBuildContext,
	type ExtensionChapterLayoutContext,
	type ExtensionDevServer,
	type ExtensionHtmlContext,
	type ExtensionLayoutContext,
	type ExtensionSetupContext,
	type ExtensionSlotContext,
	type ExtensionSlotName,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
} from "./types.js";
