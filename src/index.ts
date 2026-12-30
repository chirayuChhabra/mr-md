export type { CompiledDocument } from "./compiler.js";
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
	loadMrmdConfig,
	MrmdConfigError,
	mrmdConfigJsonSchema,
	mrmdConfigSchema,
	presentationSettingsSchema,
	validateMrmdConfig,
} from "./config.js";
export {
	buildChapter,
	buildChapterAsync,
	buildLesson,
	buildLessonAsync,
	parseChapter,
	parseLesson,
} from "./parser/mdx.js";
export {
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
	YouTubeBlock,
	YouTubeOptions,
} from "./types.js";
