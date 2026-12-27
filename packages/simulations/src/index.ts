import {
	existsSync,
	mkdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderAnimation } from "./renderer/animation.js";
import { iframeDoc } from "./renderer/iframe.js";
import { renderSimulation } from "./renderer/simulation.js";
import { renderSteps } from "./renderer/steps.js";
import { stepsIframeDoc } from "./renderer/steps-iframe.js";
import { renderWorld } from "./renderer/world.js";
import {
	isSimScriptPath,
	loadSimulationConfig,
	normalizeSimulationOptions,
	normalizeWorldOptions,
} from "./shared/config.js";
import { defineSimulation } from "./simulation.js";
import {
	readSimulationConfig,
	SimulationConfigError,
	type SimulationConfigIssue,
	simulationConfigJsonSchema,
	simulationConfigSchema,
	type ValidatedSimulationConfig,
	validateSimulationConfig,
} from "./simulation-config.js";
import type {
	AnimationBlock,
	AnimationOptions,
	BlockAccent,
	BuildOptions,
	NavItem,
	SimulationAction,
	SimulationBlock,
	SimulationConfig,
	SimulationControl,
	SimulationControlOption,
	SimulationHostToIframeMessage,
	SimulationIframeToHostMessage,
	SimulationInteraction,
	SimulationMeasurementPoint,
	SimulationMeasurementsConfig,
	SimulationMessage,
	SimulationOptions,
	SimulationPreset,
	SimulationSaveStateRule,
	SimulationSnapshot,
	SimulationSnapshotCapabilities,
	SimulationStep,
	SimulationTelemetry,
	SimulationTelemetryItem,
	SimulationTimelineConfig,
	StepsBlock,
	StepsConfig,
	StepsOptions,
	WorldBlock,
	WorldConfig,
	WorldOptions,
	WorldPortalType,
} from "./types.js";

export type {
	AnimationBlock,
	AnimationOptions,
	BlockAccent,
	BuildOptions,
	NavItem,
	SimulationAction,
	SimulationBlock,
	SimulationConfig,
	SimulationConfigIssue,
	SimulationControl,
	SimulationControlOption,
	SimulationHostToIframeMessage,
	SimulationIframeToHostMessage,
	SimulationInteraction,
	SimulationMeasurementPoint,
	SimulationMeasurementsConfig,
	SimulationMessage,
	SimulationOptions,
	SimulationPreset,
	SimulationSaveStateRule,
	SimulationSnapshot,
	SimulationSnapshotCapabilities,
	SimulationStep,
	SimulationTelemetry,
	SimulationTelemetryItem,
	SimulationTimelineConfig,
	StepsBlock,
	StepsConfig,
	StepsOptions,
	ValidatedSimulationConfig,
	WorldBlock,
	WorldConfig,
	WorldOptions,
	WorldPortalType,
};

export {
	defineSimulation,
	iframeDoc,
	readSimulationConfig,
	renderAnimation,
	renderSimulation,
	renderSteps,
	renderWorld,
	SimulationConfigError,
	simulationConfigJsonSchema,
	simulationConfigSchema,
	stepsIframeDoc,
	validateSimulationConfig,
};

const distDir = path.dirname(fileURLToPath(import.meta.url));

const TOPBAR_EXIT_BUTTON_HTML =
	'<button class="bk-icon-btn bk-topbar-btn bk-world-exit-topbar-btn" id="bk-world-exit-topbar-btn" type="button" aria-label="Exit Simulation" title="Exit Simulation (Esc)" hidden><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg><span class="bk-sr-only">Exit Simulation</span></button>';

const SIM_EXTENSION_NAMES = new Set([
	"simulation",
	"steps",
	"world",
	"animation",
]);

interface GenericBlock {
	type: string;
	name?: string;
	src?: string;
	caption?: string;
	body?: string;
	props?: Record<string, unknown>;
	columns?: Array<{ blocks?: GenericBlock[]; [key: string]: unknown }>;
	blocks?: GenericBlock[];
	[key: string]: unknown;
}

interface GenericLesson {
	blocks: GenericBlock[];
	[key: string]: unknown;
}

interface BlockRenderCtx {
	index: number;
	options: BuildOptions;
	renderMarkdown?: (markdown: string) => string;
	renderInlineMarkdown?: (markdown: string) => string;
}

function parseBoolProp(value: unknown): boolean | undefined {
	if (typeof value === "boolean") return value;
	if (typeof value === "string") {
		const lower = value.trim().toLowerCase();
		if (lower === "true" || lower === "1" || lower === "") return true;
		if (lower === "false" || lower === "0") return false;
	}
	return undefined;
}

function parseNumberProp(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		return value;
	}
	if (typeof value === "string") {
		const parsed = Number(value.trim());
		if (Number.isFinite(parsed) && parsed > 0) return parsed;
	}
	return undefined;
}

function parseJsonProp<T>(value: unknown): T | undefined {
	if (value === undefined || value === null || value === "") return undefined;
	if (typeof value !== "string") return value as T;
	try {
		return JSON.parse(value) as T;
	} catch {
		return undefined;
	}
}

function extractExtensionOptions(
	props: Record<string, unknown>,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	const jsonKeys = new Set([
		"props",
		"tunables",
		"actions",
		"presets",
		"advancedControls",
		"telemetry",
		"measurements",
		"dependencies",
		"steps",
		"timeline",
	]);
	for (const [key, value] of Object.entries(props)) {
		if (value === undefined || key === "src") continue;
		if (key === "height") {
			const h = parseNumberProp(value);
			if (h !== undefined) out.height = h;
		} else if (key === "loop") {
			const b = parseBoolProp(value);
			if (b !== undefined) out.loop = b;
		} else if (key === "voice" || key === "audio") {
			const b = parseBoolProp(value);
			out[key] = b !== undefined ? b : String(value);
		} else if (jsonKeys.has(key)) {
			const parsed = parseJsonProp(value);
			if (parsed !== undefined) out[key] = parsed;
		} else {
			out[key] = value;
		}
	}
	return out;
}

function parseJsonBody(block: GenericBlock): Record<string, unknown> | null {
	if (typeof block.src === "string" && block.src.trim()) return null;
	const propSrc = block.props?.src;
	if (typeof propSrc === "string" && propSrc.trim()) return null;
	const body = typeof block.body === "string" ? block.body.trim() : "";
	if (!body.startsWith("{")) return null;
	try {
		const parsed = JSON.parse(body);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {}
	return null;
}

function getBlockSrc(block: GenericBlock): string {
	if (typeof block.src === "string" && block.src.trim()) return block.src;
	const propSrc = block.props?.src;
	if (typeof propSrc === "string" && propSrc.trim()) return propSrc;
	if (typeof block.body === "string" && block.body.trim()) return block.body;
	return "";
}

function compactObject<T extends Record<string, unknown>>(obj: T): T {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(obj)) {
		if (value !== undefined) out[key] = value;
	}
	return out as T;
}

const transformedBlocks = new WeakSet<GenericBlock>();

function resolveSimulationBlock(
	block: GenericBlock,
	options: BuildOptions,
): SimulationBlock | WorldBlock | StepsBlock {
	if (block.type !== "extension") {
		return block as unknown as SimulationBlock;
	}
	const src = getBlockSrc(block);
	const rawProps = block.props ?? {};
	const inline = extractExtensionOptions(rawProps) as SimulationOptions &
		WorldOptions &
		StepsOptions & { dependencies?: string[]; type?: string };
	const fileConfig =
		!transformedBlocks.has(block) && isSimScriptPath(src)
			? loadSimulationConfig(src, options)
			: null;

	const effectiveType = fileConfig?.type ?? inline.type;
	if (effectiveType === "world") {
		return resolveWorldBlock({ ...block, name: "world" }, options);
	}
	if (effectiveType === "steps") {
		return resolveStepsBlock({ ...block, name: "steps" }, options);
	}

	const normalized = normalizeSimulationOptions(
		inline,
		inline.height,
		fileConfig,
		transformedBlocks.has(block),
	);
	validateSimulationConfig(normalized, src || "simulation");
	return {
		type: "simulation",
		src,
		dependencies: inline.dependencies ?? fileConfig?.dependencies,
		...normalized,
	} as SimulationBlock;
}

function resolveWorldBlock(
	block: GenericBlock,
	options: BuildOptions,
): WorldBlock {
	if (block.type !== "extension") {
		return block as unknown as WorldBlock;
	}
	const src = getBlockSrc(block);
	const rawProps = block.props ?? {};
	const inline = extractExtensionOptions(rawProps) as WorldOptions & {
		dependencies?: string[];
	};
	const fileConfig = (
		!transformedBlocks.has(block) && isSimScriptPath(src)
			? loadSimulationConfig(src, options)
			: null
	) as WorldConfig | null;
	const normalized = normalizeWorldOptions(
		inline,
		inline.height ?? 480,
		fileConfig,
		transformedBlocks.has(block),
	);
	validateSimulationConfig(normalized, src || "world");
	return {
		type: "world",
		src,
		dependencies: inline.dependencies ?? fileConfig?.dependencies,
		...normalized,
	} as WorldBlock;
}

function resolveStepsBlock(
	block: GenericBlock,
	options: BuildOptions,
): StepsBlock {
	if (block.type !== "extension") {
		return block as unknown as StepsBlock;
	}
	const src = getBlockSrc(block);
	const rawProps = block.props ?? {};
	const inline = extractExtensionOptions(rawProps) as StepsOptions & {
		dependencies?: string[];
	};
	const fileConfig =
		!transformedBlocks.has(block) && isSimScriptPath(src)
			? loadSimulationConfig(src, options)
			: null;
	const merged = {
		...fileConfig,
		...inline,
		props:
			inline.props || fileConfig?.props
				? { ...(fileConfig?.props ?? {}), ...(inline.props ?? {}) }
				: undefined,
	};
	validateSimulationConfig(merged, src || "steps");
	return {
		type: "steps",
		src,
		label: inline.label ?? fileConfig?.label,
		caption: inline.caption ?? fileConfig?.caption,
		steps: inline.steps ?? fileConfig?.steps ?? [],
		props: merged.props,
		tunables: inline.tunables ?? fileConfig?.tunables,
		actions: inline.actions ?? fileConfig?.actions,
		presets: inline.presets ?? fileConfig?.presets,
		advancedControls: inline.advancedControls ?? fileConfig?.advancedControls,
		telemetry: inline.telemetry ?? fileConfig?.telemetry,
		measurements: inline.measurements ?? fileConfig?.measurements,
		height: inline.height ?? fileConfig?.height,
		accent: inline.accent ?? fileConfig?.accent ?? "blue",
		dependencies: inline.dependencies ?? fileConfig?.dependencies,
		kicker: inline.kicker ?? fileConfig?.kicker,
		voice: inline.voice ?? fileConfig?.voice,
		audio: inline.audio ?? fileConfig?.audio,
	} as StepsBlock;
}

function resolveAnimationBlock(block: GenericBlock): AnimationBlock {
	if (block.type !== "extension") {
		return block as unknown as AnimationBlock;
	}
	const src = getBlockSrc(block);
	const rawProps = block.props ?? {};
	const inline = extractExtensionOptions(rawProps) as AnimationOptions;
	return {
		type: "animation",
		src,
		loop: inline.loop ?? true,
		height: inline.height ?? 360,
		label: inline.label,
		caption: inline.caption,
		accent: inline.accent ?? "neutral",
	};
}

function transformBlock(
	block: GenericBlock,
	options: BuildOptions,
): GenericBlock {
	if (block.type === "image" && typeof block.src === "string") {
		if (isSimScriptPath(block.src)) {
			const fileConfig = loadSimulationConfig(block.src, options);
			const name =
				fileConfig?.type === "world"
					? "world"
					: fileConfig?.type === "steps"
						? "steps"
						: "simulation";
			const caption =
				typeof block.caption === "string" && block.caption
					? block.caption
					: undefined;
			const baseProps: Record<string, unknown> = {
				...(fileConfig ?? {}),
				src: block.src,
				...(name === "steps"
					? caption && !fileConfig?.label
						? { label: caption }
						: {}
					: caption && !fileConfig?.caption
						? { caption }
						: {}),
			};
			const resultBlock: GenericBlock = {
				type: "extension",
				name,
				src: block.src,
				props: compactObject(baseProps),
				body: "",
			};
			transformedBlocks.add(resultBlock);
			return resultBlock;
		}
		return block;
	}

	if (
		(block.type === "simulation" ||
			block.type === "steps" ||
			block.type === "world") &&
		typeof block.src === "string" &&
		isSimScriptPath(block.src)
	) {
		const fileConfig = loadSimulationConfig(block.src, options);
		const nextType =
			block.type === "simulation" &&
			(fileConfig?.type === "world" || fileConfig?.type === "steps")
				? fileConfig.type
				: block.type;
		const { type: _t, src: blockSrc, ...inlineRest } = block;
		const cleanInline = compactObject(inlineRest);
		if (nextType === "simulation") {
			const normalized = normalizeSimulationOptions(
				cleanInline,
				typeof block.height === "number" ? block.height : undefined,
				fileConfig,
			);
			validateSimulationConfig(normalized, blockSrc);
			const resultBlock = {
				type: "simulation",
				src: blockSrc,
				dependencies:
					(cleanInline.dependencies as string[] | undefined) ??
					fileConfig?.dependencies,
				...normalized,
			} as GenericBlock;
			transformedBlocks.add(resultBlock);
			return resultBlock;
		}
		if (nextType === "world") {
			const normalized = normalizeWorldOptions(
				cleanInline,
				typeof block.height === "number" ? block.height : undefined,
				fileConfig as WorldConfig | null,
			);
			validateSimulationConfig(normalized, blockSrc);
			const resultBlock = {
				type: "world",
				src: blockSrc,
				dependencies:
					(cleanInline.dependencies as string[] | undefined) ??
					fileConfig?.dependencies,
				...normalized,
			} as GenericBlock;
			transformedBlocks.add(resultBlock);
			return resultBlock;
		}
		const mergedSteps: Record<string, unknown> = {
			...(fileConfig ?? {}),
			...cleanInline,
			...(fileConfig?.props || cleanInline.props
				? {
						props: {
							...(fileConfig?.props ?? {}),
							...((cleanInline.props as Record<string, unknown> | undefined) ??
								{}),
						},
					}
				: {}),
		};
		const { type: rawStepType, ...stepsToValidate } = mergedSteps;
		validateSimulationConfig(
			rawStepType === "steps"
				? { ...stepsToValidate, type: "steps" }
				: stepsToValidate,
			blockSrc,
		);
		const resultBlock = {
			...mergedSteps,
			type: "steps",
			src: blockSrc,
			steps:
				(cleanInline.steps as unknown[] | undefined) ?? fileConfig?.steps ?? [],
		} as GenericBlock;
		transformedBlocks.add(resultBlock);
		return resultBlock;
	}

	if (
		block.type === "extension" &&
		typeof block.name === "string" &&
		SIM_EXTENSION_NAMES.has(block.name)
	) {
		const jsonBody = parseJsonBody(block);
		const effectiveBlock: GenericBlock = jsonBody
			? {
					...block,
					src: typeof jsonBody.src === "string" ? jsonBody.src : block.src,
					props: { ...jsonBody, ...(block.props ?? {}) },
					body: "",
				}
			: block;
		const src = getBlockSrc(effectiveBlock);
		if (effectiveBlock.name !== "animation" && isSimScriptPath(src)) {
			const fileConfig = loadSimulationConfig(src, options);
			const inline = extractExtensionOptions(effectiveBlock.props ?? {});
			const merged: Record<string, unknown> = {
				...(fileConfig ?? {}),
				...inline,
				src,
				...(fileConfig?.props || inline.props
					? {
							props: {
								...(fileConfig?.props ?? {}),
								...((inline.props as Record<string, unknown> | undefined) ??
									{}),
							},
						}
					: {}),
			};
			const { type: rawType, ...mergedRest } = merged;
			const normalizedType = rawType === "simulation" ? "block" : rawType;
			validateSimulationConfig(
				normalizedType !== undefined
					? { ...mergedRest, type: normalizedType }
					: mergedRest,
				src,
			);
			const nextName =
				effectiveBlock.name === "simulation" &&
				(fileConfig?.type === "world" || fileConfig?.type === "steps")
					? fileConfig.type
					: effectiveBlock.name;
			const resultBlock: GenericBlock = {
				...effectiveBlock,
				name: nextName,
				src,
				props: compactObject({
					...mergedRest,
					...(normalizedType !== undefined ? { type: normalizedType } : {}),
				}),
			};
			transformedBlocks.add(resultBlock);
			return resultBlock;
		}
		return effectiveBlock;
	}

	let next: GenericBlock | undefined;
	if (Array.isArray(block.columns)) {
		let changed = false;
		const nextColumns = block.columns.map((col) => {
			if (!Array.isArray(col.blocks)) return col;
			let colChanged = false;
			const nextColBlocks = col.blocks.map((child) => {
				const mapped = transformBlock(child, options);
				if (mapped !== child) colChanged = true;
				return mapped;
			});
			if (colChanged) changed = true;
			return colChanged ? { ...col, blocks: nextColBlocks } : col;
		});
		if (changed) next = { ...block, columns: nextColumns };
	}

	if (Array.isArray(block.blocks)) {
		const target = next ?? block;
		let changed = false;
		const nextBlocks = block.blocks.map((child) => {
			const mapped = transformBlock(child, options);
			if (mapped !== child) changed = true;
			return mapped;
		});
		if (changed) next = { ...target, blocks: nextBlocks };
	}

	return next ?? block;
}

export interface SimulationsExtension {
	readonly name: string;
	readonly apiVersion: 1;
	readonly permissions: readonly (
		| "parse"
		| "blocks"
		| "ast"
		| "slots"
		| "assets"
		| "scripts"
		| "build"
		| "rawHtml"
	)[];
	styles: string[];
	clientEntry: string;
	slots: {
		topBar: () => string;
	};
	markdown?: (ctx: {
		options: BuildOptions;
		trustHtml: (html: string) => string;
		renderInlineMarkdown?: (markdown: string) => string;
	}) => {
		renderer: {
			image: (token: { href: string; text: string }) => string | false;
		};
	};
	transformLesson: (
		lesson: GenericLesson,
		ctx: { options: BuildOptions },
	) => GenericLesson;
	blocks: {
		simulation: {
			render: (
				block: GenericBlock,
				ctx: BlockRenderCtx,
			) => { html: string; navItems?: NavItem[] };
		};
		steps: {
			render: (
				block: GenericBlock,
				ctx: BlockRenderCtx,
			) => { html: string; navItems?: NavItem[] };
		};
		world: {
			render: (
				block: GenericBlock,
				ctx: BlockRenderCtx,
			) => { html: string; navItems?: NavItem[] };
		};
		animation: {
			render: (block: GenericBlock, ctx: BlockRenderCtx) => { html: string };
		};
	};
	buildEnd: (ctx: { outDir: string; options: BuildOptions }) => void;
}

export function simulationsExtension(
	_settings: Record<string, unknown> = {},
): SimulationsExtension {
	return {
		name: "@mr-md/simulations",
		apiVersion: 1,
		permissions: [
			"parse",
			"blocks",
			"ast",
			"slots",
			"assets",
			"scripts",
			"build",
			"rawHtml",
		],
		styles: ["./dist/styles/simulations.css"],
		clientEntry: "./dist/client.bundle.js",
		slots: {
			topBar: () => TOPBAR_EXIT_BUTTON_HTML,
		},
		markdown({ options, trustHtml, renderInlineMarkdown }) {
			let inlineIdx = 1000;
			return {
				renderer: {
					image({ href, text }: { href: string; text: string }) {
						if (!isSimScriptPath(href)) return false;
						const idx = inlineIdx++;
						const fileConfig = loadSimulationConfig(href, options);
						const caption = text || undefined;
						if (fileConfig?.type === "world") {
							const normalized = normalizeWorldOptions(
								caption && !fileConfig.caption ? { caption } : {},
								fileConfig.height ?? 480,
								fileConfig as WorldConfig,
							);
							validateSimulationConfig(normalized, href);
							return trustHtml(
								renderWorld(
									{
										type: "world",
										src: href,
										dependencies: fileConfig.dependencies,
										...normalized,
									} as WorldBlock,
									idx,
									options,
									renderInlineMarkdown,
								).html,
							);
						}
						if (fileConfig?.type === "steps") {
							const stepsBlock: StepsBlock = {
								type: "steps",
								src: href,
								label: fileConfig.label || caption,
								caption: fileConfig.caption,
								steps: fileConfig.steps ?? [],
								props: fileConfig.props,
								tunables: fileConfig.tunables,
								actions: fileConfig.actions,
								presets: fileConfig.presets,
								advancedControls: fileConfig.advancedControls,
								telemetry: fileConfig.telemetry,
								measurements: fileConfig.measurements,
								height: fileConfig.height,
								accent: fileConfig.accent ?? "blue",
								dependencies: fileConfig.dependencies,
								kicker: fileConfig.kicker,
								voice: fileConfig.voice,
								audio: fileConfig.audio,
							};
							return trustHtml(
								renderSteps(stepsBlock, idx, options, renderInlineMarkdown)
									.html,
							);
						}
						const normalized = normalizeSimulationOptions(
							caption && !fileConfig?.caption ? { caption } : {},
							fileConfig?.height,
							fileConfig,
						);
						validateSimulationConfig(normalized, href);
						return trustHtml(
							renderSimulation(
								{
									type: "simulation",
									src: href,
									dependencies: fileConfig?.dependencies,
									...normalized,
								} as SimulationBlock,
								idx,
								options,
								renderInlineMarkdown,
							).html,
						);
					},
				},
			};
		},
		transformLesson(lesson, { options }) {
			const lessonMeta = lesson.meta as { contentBase?: string } | undefined;
			const resolvedOptions: BuildOptions =
				options.contentBase || !lessonMeta?.contentBase
					? options
					: { ...options, contentBase: lessonMeta.contentBase };
			return {
				...lesson,
				blocks: lesson.blocks.map((block) =>
					transformBlock(block, resolvedOptions),
				),
			};
		},
		blocks: {
			simulation: {
				render(block, ctx) {
					const resolved = resolveSimulationBlock(block, ctx.options);
					const md = ctx.renderInlineMarkdown ?? ctx.renderMarkdown;
					if (resolved.type === "world") {
						return renderWorld(resolved, ctx.index, ctx.options, md);
					}
					if (resolved.type === "steps") {
						return renderSteps(resolved, ctx.index, ctx.options, md);
					}
					return renderSimulation(resolved, ctx.index, ctx.options, md);
				},
			},
			steps: {
				render(block, ctx) {
					const resolved = resolveStepsBlock(block, ctx.options);
					return renderSteps(
						resolved,
						ctx.index,
						ctx.options,
						ctx.renderInlineMarkdown ?? ctx.renderMarkdown,
					);
				},
			},
			world: {
				render(block, ctx) {
					const resolved = resolveWorldBlock(block, ctx.options);
					return renderWorld(
						resolved,
						ctx.index,
						ctx.options,
						ctx.renderInlineMarkdown ?? ctx.renderMarkdown,
					);
				},
			},
			animation: {
				render(block, ctx) {
					const resolved = resolveAnimationBlock(block);
					return renderAnimation(
						resolved,
						ctx.index,
						ctx.options,
						ctx.renderInlineMarkdown ?? ctx.renderMarkdown,
					);
				},
			},
		},
		buildEnd(ctx) {
			if (ctx.options.standalone === true) return;
			const candidates = [
				path.join(distDir, "pixel-portal-frame.png"),
				path.join(distDir, "../src/assets/pixel-portal-frame.png"),
			];
			const source = candidates.find((p) => existsSync(p));
			if (!source) return;
			const assetsDir = path.join(ctx.outDir, "assets");
			mkdirSync(assetsDir, { recursive: true });
			const dest = path.join(assetsDir, "pixel-portal-frame.png");
			const srcStat = statSync(source);
			if (existsSync(dest) && statSync(dest).size === srcStat.size) {
				const srcBuf = readFileSync(source);
				if (srcBuf.equals(readFileSync(dest))) return;
				writeFileSync(dest, srcBuf);
				return;
			}
			// Read/write instead of copyFileSync to avoid macOS clonefile FSEvents on the watched source file.
			writeFileSync(dest, readFileSync(source));
		},
	};
}

export default simulationsExtension;
