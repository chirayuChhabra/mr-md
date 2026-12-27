import * as fs from "node:fs";
import * as path from "node:path";
import {
	readSimulationConfig,
	SimulationConfigError,
} from "../simulation-config.js";
import type {
	BuildOptions,
	SimulationConfig,
	SimulationOptions,
	WorldConfig,
	WorldOptions,
	WorldPortalType,
} from "../types.js";

export function stripQueryAndHash(src: string): string {
	return src.split(/[?#]/, 1)[0];
}

export function isRemoteUrl(src: string): boolean {
	return /^(?:https?:|data:|\/\/)/i.test(src.trim());
}

export function isSafeDependencyUrl(url: string): boolean {
	const trimmed = url.trim();
	if (!trimmed || /[\s<>"'`]/.test(trimmed)) return false;
	if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) return false;
	if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("//")) return true;
	return !/^[a-z][a-z0-9+.-]*:/i.test(trimmed);
}

export function isSimScriptPath(src: string): boolean {
	const trimmed = src.trim();
	if (!trimmed || trimmed.includes("\n") || isRemoteUrl(trimmed)) return false;
	const clean = stripQueryAndHash(trimmed).toLowerCase();
	return (
		clean.endsWith(".ts") ||
		clean.endsWith(".js") ||
		clean.endsWith(".tsx") ||
		clean.endsWith(".jsx")
	);
}

export function isWithinBoundary(
	rootBoundary: string | undefined,
	candidatePath: string,
): boolean {
	if (!rootBoundary) return true;
	try {
		const realRoot = fs.realpathSync(path.resolve(rootBoundary));
		const realCandidate = fs.realpathSync(candidatePath);
		const rel = path.relative(realRoot, realCandidate);
		return (
			rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
		);
	} catch {
		return false;
	}
}

export function loadSimulationConfig(
	src: string,
	options: BuildOptions = {},
): SimulationConfig | null {
	if (!isSimScriptPath(src)) return null;
	const cleanSrc = stripQueryAndHash(src.trim());
	const base = options.contentBase ?? process.cwd();
	const rootBoundary = options.contentRoot ?? options.contentBase;
	const resolved = path.isAbsolute(cleanSrc)
		? cleanSrc
		: path.resolve(base, cleanSrc);
	const ext = path.extname(resolved);
	const configPath = `${ext.length > 0 ? resolved.slice(0, -ext.length) : resolved}.config.json`;
	if (!fs.existsSync(configPath)) return null;
	if (!isWithinBoundary(rootBoundary, configPath)) {
		throw new Error(
			`Simulation config path resolves outside content directory: ${src}`,
		);
	}
	try {
		return readSimulationConfig(configPath);
	} catch (err: unknown) {
		if (err instanceof SimulationConfigError) throw err;
		console.warn(
			`Failed to load simulation config for ${src}: ${err instanceof Error ? err.message : String(err)}`,
		);
		return null;
	}
}

const SIMULATION_OPTION_KEYS = new Set([
	"$schema",
	"type",
	"src",
	"props",
	"open",
	"tunables",
	"actions",
	"presets",
	"advancedControls",
	"telemetry",
	"measurements",
	"timeline",
	"dependencies",
	"height",
	"label",
	"caption",
	"controls",
	"accent",
	"portal",
	"kicker",
	"voice",
	"audio",
	"steps",
]);

function splitOptionsAndRawProps<T>(
	opts: Record<string, unknown>,
	treatAsOptions: boolean,
): T {
	if (treatAsOptions) return opts as unknown as T;
	const optionEntries: Record<string, unknown> = {};
	const rawEntries: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(opts)) {
		if (SIMULATION_OPTION_KEYS.has(key)) {
			optionEntries[key] = value;
		} else {
			rawEntries[key] = value;
		}
	}
	if (Object.keys(rawEntries).length === 0) {
		return optionEntries as unknown as T;
	}
	const explicitProps =
		optionEntries.props &&
		typeof optionEntries.props === "object" &&
		!Array.isArray(optionEntries.props)
			? (optionEntries.props as Record<string, unknown>)
			: {};
	return {
		...optionEntries,
		props: { ...rawEntries, ...explicitProps },
	} as unknown as T;
}

export function normalizeSimulationOptions(
	opts: SimulationOptions | Record<string, unknown>,
	legacyHeight: number | undefined,
	fileConfig: SimulationConfig | null = null,
	treatAsOptions = false,
): SimulationOptions {
	const inline = splitOptionsAndRawProps<SimulationOptions>(
		opts as Record<string, unknown>,
		treatAsOptions,
	);

	const mergedMeasurements = inline.measurements ?? fileConfig?.measurements;
	return {
		...((inline.open ?? fileConfig?.open)
			? { open: inline.open ?? fileConfig?.open }
			: {}),
		props: { ...(fileConfig?.props ?? {}), ...(inline.props ?? {}) },
		tunables: inline.tunables ?? fileConfig?.tunables,
		actions: inline.actions ?? fileConfig?.actions,
		presets: inline.presets ?? fileConfig?.presets,
		advancedControls: inline.advancedControls ?? fileConfig?.advancedControls,
		telemetry: inline.telemetry ?? fileConfig?.telemetry,
		measurements:
			mergedMeasurements ??
			((inline.timeline ?? fileConfig?.timeline)
				? { timeline: inline.timeline ?? fileConfig?.timeline }
				: undefined),
		height: inline.height ?? fileConfig?.height ?? legacyHeight,
		label: inline.label ?? fileConfig?.label,
		caption: inline.caption ?? fileConfig?.caption,
		controls: inline.controls ?? fileConfig?.controls ?? "interactive",
		accent: inline.accent ?? fileConfig?.accent ?? "blue",
	};
}

export function normalizeWorldOptions(
	opts: WorldOptions | Record<string, unknown> = {},
	legacyHeight = 480,
	fileConfig: WorldConfig | null = null,
	treatAsOptions = false,
): WorldOptions {
	const inline = splitOptionsAndRawProps<WorldOptions>(
		opts as Record<string, unknown>,
		treatAsOptions,
	);

	const portal: WorldPortalType =
		inline.portal ?? fileConfig?.portal ?? "minimal";
	const mergedMeasurements = inline.measurements ?? fileConfig?.measurements;

	return {
		props: { ...(fileConfig?.props ?? {}), ...(inline.props ?? {}) },
		tunables: inline.tunables ?? fileConfig?.tunables,
		actions: inline.actions ?? fileConfig?.actions,
		presets: inline.presets ?? fileConfig?.presets,
		advancedControls: inline.advancedControls ?? fileConfig?.advancedControls,
		telemetry: inline.telemetry ?? fileConfig?.telemetry,
		measurements:
			mergedMeasurements ??
			((inline.timeline ?? fileConfig?.timeline)
				? { timeline: inline.timeline ?? fileConfig?.timeline }
				: undefined),
		height: inline.height ?? fileConfig?.height ?? legacyHeight,
		label: inline.label ?? fileConfig?.label,
		caption: inline.caption ?? fileConfig?.caption,
		accent: inline.accent ?? fileConfig?.accent ?? "blue",
		portal,
	};
}
