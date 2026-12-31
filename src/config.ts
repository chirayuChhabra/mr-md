import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { BuildOptions } from "./types.js";

const font = z
	.string()
	.min(1)
	.max(200)
	.regex(/^[\p{L}\p{N} ,.'"_-]+$/u, "Invalid font family");
const color = z
	.string()
	.regex(
		/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i,
		"Use a hex color",
	);

export const presentationSettingsSchema = z.strictObject({
	theme: z
		.strictObject({
			mode: z.enum(["light", "dark", "auto"]).optional(),
			palette: z
				.enum(["ink", "field", "ember", "elixir", "trunk", "lava"])
				.optional(),
			accent: color.optional(),
			font: font.optional(),
			headingFont: font.optional(),
			monoFont: font.optional(),
		})
		.optional(),
	layout: z.enum(["narrow", "wide", "full"]).optional(),
	ui: z.enum(["standard", "neo", "playful"]).optional(),
	density: z.enum(["comfortable", "compact"]).optional(),
	tone: z.enum(["scholarly", "studio", "minimal"]).optional(),
	learning: z
		.strictObject({
			retry: z.boolean().optional(),
			explanations: z.boolean().optional(),
		})
		.optional(),
});

const lessonPath = z
	.string()
	.min(1)
	.refine(
		(value) =>
			value.endsWith(".md") &&
			!path.isAbsolute(value) &&
			!value.includes("\\") &&
			!value
				.split("/")
				.some((part) => part === ".." || part === "." || part === ""),
		"Use a relative Markdown path inside the chapter folder",
	);

export const lessonEntrySchema = z.union([
	lessonPath,
	presentationSettingsSchema.extend({
		file: lessonPath,
	}),
]);

export const extensionConfigEntrySchema = z.union([
	z.string().trim().min(1),
	z.tuple([z.string().trim().min(1), z.record(z.string(), z.unknown())]),
]);

export const extensionPermissionSchema = z.enum([
	"parse",
	"blocks",
	"ast",
	"slots",
	"layout",
	"html",
	"assets",
	"scripts",
	"build",
	"server",
	"rawHtml",
]);

export const extensionSecurityPolicySchema = z
	.object({
		mode: z.enum(["trusted", "restricted", "strict"]).optional(),
		allow: z
			.record(z.string().min(1), z.array(extensionPermissionSchema))
			.optional(),
		allowRawHtml: z.boolean().optional(),
	})
	.strict();

export const mrmdConfigSchema = presentationSettingsSchema
	.extend({
		$schema: z.string().optional(),
		title: z.string().min(1).optional(),
		description: z.string().optional(),
		lessons: z.array(lessonEntrySchema).min(1).optional(),
		extensions: z.array(extensionConfigEntrySchema).optional(),
		autoDiscoverExtensions: z.boolean().optional(),
		extensionSecurity: extensionSecurityPolicySchema.optional(),
	})
	.superRefine((config, context) => {
		const seen = new Set<string>();
		config.lessons?.forEach((entry, index) => {
			const file = typeof entry === "string" ? entry : entry.file;
			if (seen.has(file)) {
				context.addIssue({
					code: "custom",
					path: ["lessons", index],
					message: `Duplicate lesson: ${file}`,
				});
			}
			seen.add(file);
		});
	});

export type PresentationSettings = z.infer<typeof presentationSettingsSchema>;
export type MrmdConfig = z.infer<typeof mrmdConfigSchema>;
export type LessonEntry = z.infer<typeof lessonEntrySchema>;

export interface ConfigIssue {
	path: string;
	message: string;
}

export class MrmdConfigError extends Error {
	readonly code = "INVALID_CONFIG";
	constructor(
		readonly issues: ConfigIssue[],
		readonly file = "mrmd.config.json",
	) {
		super(
			`${file}:\n${issues.map((issue) => `  ${issue.path || "config"}: ${issue.message}`).join("\n")}`,
		);
		this.name = "MrmdConfigError";
	}
}

export function validateMrmdConfig(value: unknown): MrmdConfig {
	const result = mrmdConfigSchema.safeParse(value);
	if (!result.success)
		throw new MrmdConfigError(
			result.error.issues.map((issue) => ({
				path: issue.path.join("."),
				message: issue.message,
			})),
		);
	return result.data;
}

export function loadMrmdConfig(directory: string): MrmdConfig {
	const file = path.join(directory, "mrmd.config.json");
	if (!existsSync(file)) return {};
	let value: unknown;
	try {
		value = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		throw new MrmdConfigError(
			[
				{
					path: "",
					message: error instanceof Error ? error.message : String(error),
				},
			],
			file,
		);
	}
	try {
		return validateMrmdConfig(value);
	} catch (error) {
		if (error instanceof MrmdConfigError)
			throw new MrmdConfigError(error.issues, file);
		throw error;
	}
}

export function resolveSettings(
	base: PresentationSettings,
	override: PresentationSettings = {},
): PresentationSettings {
	return {
		...base,
		...override,
		...(base.theme || override.theme
			? { theme: { ...base.theme, ...override.theme } }
			: {}),
		...(base.learning || override.learning
			? { learning: { ...base.learning, ...override.learning } }
			: {}),
	};
}

export function configuredLessons(
	config: MrmdConfig,
): LessonEntry[] | undefined {
	return config.lessons;
}

export function projectSettings(config: MrmdConfig): PresentationSettings {
	const settings: PresentationSettings = {};
	for (const key of [
		"theme",
		"layout",
		"ui",
		"density",
		"tone",
		"learning",
	] as const) {
		if (config[key] !== undefined)
			Object.assign(settings, { [key]: config[key] });
	}
	return settings;
}

export function lessonConfiguration(
	config: MrmdConfig,
	file: string,
): {
	presentation: PresentationSettings;
} {
	const base = projectSettings(config);
	const entry = configuredLessons(config)?.find(
		(item) => typeof item !== "string" && item.file === file,
	);
	if (!entry || typeof entry === "string") return { presentation: base };
	const overrides = projectSettings(entry);
	return {
		presentation: resolveSettings(base, overrides),
	};
}

export function lessonSettings(
	config: MrmdConfig,
	file: string,
): PresentationSettings {
	return lessonConfiguration(config, file).presentation;
}

export function presentationOptions(
	options: BuildOptions,
	override?: PresentationSettings,
): BuildOptions {
	const settings = resolveSettings(options.presentation ?? {}, override);
	const result = presentationSettingsSchema.safeParse(settings);
	if (!result.success) {
		throw new MrmdConfigError(
			result.error.issues.map((issue) => ({
				path: issue.path.join("."),
				message: issue.message,
			})),
		);
	}
	return {
		...options,
		presentation: settings,
		theme: settings.theme?.mode ?? options.theme,
		palette: settings.theme?.palette ?? options.palette,
		ui: settings.ui ?? options.ui,
		font: settings.theme?.font ?? options.font,
		preset: {
			...options.preset,
			density: settings.density ?? options.preset?.density,
			tone: settings.tone ?? options.preset?.tone,
		},
	};
}

export function resolveLessonPath(directory: string, file: string): string {
	const root = realpathSync(directory);
	const candidate = path.resolve(root, file);
	if (!existsSync(candidate))
		throw new MrmdConfigError([
			{ path: "lessons", message: `Lesson not found: ${file}` },
		]);
	const resolved = realpathSync(candidate);
	const relative = path.relative(root, resolved);
	if (
		relative.startsWith(`..${path.sep}`) ||
		relative === ".." ||
		path.isAbsolute(relative) ||
		!statSync(resolved).isFile()
	) {
		throw new MrmdConfigError([
			{
				path: "lessons",
				message: `Lesson must be a file inside the chapter folder: ${file}`,
			},
		]);
	}
	return resolved;
}

export const mrmdConfigJsonSchema = z.toJSONSchema(mrmdConfigSchema);
