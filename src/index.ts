export type {
	CompiledDocument,
	CompiledProjectWithExtensions,
} from "./compiler.js";
export {
	buildFileAsync,
	buildProject,
	buildProjectAsync,
	compileProject,
	compileProjectAsync,
} from "./compiler.js";
export type {
	ConfigIssue,
	LessonEntry,
	MrmdConfig,
	PresentationSettings,
} from "./config.js";
export {
	configuredLessons,
	lessonConfiguration,
	lessonSettings,
	loadMrmdConfig,
	MrmdConfigError,
	mrmdConfigJsonSchema,
	mrmdConfigSchema,
	presentationOptions,
	presentationSettingsSchema,
	projectSettings,
	resolveSettings,
	validateMrmdConfig,
} from "./config.js";
export {
	defineBlock,
	defineExtension,
	MRMD_EXTENSION_API_VERSION,
	type MrmdExtension,
} from "./kit/index.js";
export {
	buildChapter,
	buildChapterAsync,
	buildLesson,
	buildLessonAsync,
	parseChapter,
	parseLesson,
} from "./parser/mdx.js";
export {
	type RenderedLessonResult,
	render,
	renderAsync,
	renderChapter,
	renderChapterAsync,
} from "./renderer/index.js";
export {
	ensureLanguageLoaded,
	initHighlighter,
	normalizeLanguage,
	preloadLanguagesFromMarkdown,
	renderCodeBlock,
} from "./renderer/markdown/index.js";
export type {
	AnimationBlock,
	AnimationOptions,
	Block,
	BlockAccent,
	BlockType,
	BuildOptions,
	CalloutBlock,
	Chapter,
	ChapterMeta,
	ColumnItem,
	ColumnsBlock,
	ColumnsOptions,
	ExtensionBlock,
	HeadingBlock,
	ImageBlock,
	Lesson,
	LessonMeta,
	LessonPreset,
	MarkdownBlock,
	MediaBlock,
	MediaKind,
	MediaOptions,
	SectionBlock,
	SimulationBlock,
	SimulationControl,
	SimulationOptions,
	YouTubeBlock,
	YouTubeOptions,
} from "./types.js";
