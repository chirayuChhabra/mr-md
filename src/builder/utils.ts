import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import {
	MARIMO_SERVICE_WORKER_JS,
	MARIMO_SW_FILENAME,
} from "../renderer/markdown/marimo-sw.js";
import { pageCSS } from "../renderer/templates/assets.js";
import type {
	BuildOptions,
	MediaBlock,
	SimulationConfig,
	SimulationOptions,
	WorldConfig,
	WorldOptions,
	WorldPortalType,
} from "../types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getCallerDir(): string | undefined {
	const originalPrepareStackTrace = Error.prepareStackTrace;
	Error.prepareStackTrace = (_, stack) => stack;
	const err = new Error();
	const stack = err.stack as unknown as NodeJS.CallSite[];
	Error.prepareStackTrace = originalPrepareStackTrace;

	if (!stack || !Array.isArray(stack)) return undefined;

	for (let i = 0; i < stack.length; i++) {
		const callSite = stack[i];
		let p = callSite.getFileName();
		if (!p) continue;

		if (p.startsWith("file://")) {
			p = fileURLToPath(p);
		} else if (p.startsWith("/") && p[2] === ":") {
			p = p.substring(1);
		}

		const basename = path.basename(p);
		if (
			basename === "builder.ts" ||
			basename === "builder.js" ||
			basename === "index.ts" ||
			basename === "index.js" ||
			basename === "LessonBuilder.ts" ||
			basename === "LessonBuilder.js" ||
			basename === "ChapterBuilder.ts" ||
			basename === "ChapterBuilder.js" ||
			basename === "utils.ts" ||
			basename === "utils.js"
		) {
			continue;
		}
		return path.dirname(p);
	}
	return undefined;
}

export function copyAssets(outDir: string) {
	const assetsDir = path.join(outDir, "assets");
	if (!fs.existsSync(assetsDir)) fs.mkdirSync(assetsDir, { recursive: true });

	const packageRoot = path.join(__dirname, "../../");
	const distStylesDir = path.join(packageRoot, "dist/styles");
	const srcStylesDir = path.join(packageRoot, "src/styles");
	const distClientDir = path.join(packageRoot, "dist/client");
	const srcClientDir = path.join(packageRoot, "src/client");

	const copyDir = (src: string, dest: string) => {
		if (!fs.existsSync(src)) return;
		if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
		for (const file of fs.readdirSync(src)) {
			const srcFile = path.join(src, file);
			const destFile = path.join(dest, file);
			if (fs.statSync(srcFile).isDirectory()) {
				copyDir(srcFile, destFile);
			} else {
				fs.copyFileSync(srcFile, destFile);
			}
		}
	};

	// Copy styles
	if (fs.existsSync(distStylesDir)) copyDir(distStylesDir, assetsDir);
	else if (fs.existsSync(srcStylesDir)) copyDir(srcStylesDir, assetsDir);
	fs.writeFileSync(path.join(assetsDir, "theme.css"), pageCSS());

	// Always try to copy the built client dir first to get app.bundle.js
	if (fs.existsSync(distClientDir)) copyDir(distClientDir, assetsDir);
	// Then overlay src/client if we are running locally inside mr-md
	if (fs.existsSync(srcClientDir)) copyDir(srcClientDir, assetsDir);
	fs.writeFileSync(
		path.join(outDir, MARIMO_SW_FILENAME),
		MARIMO_SERVICE_WORKER_JS,
	);
}

export function mergeOptions(
	options: BuildOptions,
	callerDir?: string,
): BuildOptions {
	const merged: BuildOptions = {
		outDir:
			options.outDir ??
			(callerDir
				? path.join(callerDir, "out")
				: path.join(process.cwd(), "out")),
		contentBase: options.contentBase ?? callerDir ?? process.cwd(),
		theme: options.theme ?? "auto",
		palette: options.palette ?? "ink",
		strict: options.strict ?? process.env.NODE_ENV !== "development",
		standalone: options.standalone ?? true,
	};
	for (const [k, v] of Object.entries(options)) {
		if (v !== undefined && k !== "preset") {
			(merged as Record<string, unknown>)[k] = v;
		}
	}
	merged.preset = {
		layout: options.preset?.layout ?? "lesson",
		density: options.preset?.density ?? "comfortable",
		tone: options.preset?.tone ?? "scholarly",
	};
	return merged;
}

export function normalizeSimulationOptions(
	opts: SimulationOptions | Record<string, unknown>,
	legacyHeight: number | undefined,
	fileConfig: SimulationConfig | null = null,
): SimulationOptions {
	let inline: SimulationOptions;
	const optionKeys = [
		"props",
		"open",
		"tunables",
		"actions",
		"presets",
		"advancedControls",
		"telemetry",
		"measurements",
		"height",
		"label",
		"caption",
		"controls",
		"accent",
	];
	const looksLikeOptions = Object.keys(opts).every((key) =>
		optionKeys.includes(key),
	);

	if (!looksLikeOptions) {
		inline = { props: opts as Record<string, unknown> };
	} else {
		inline = opts as SimulationOptions;
	}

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
		measurements: inline.measurements ?? fileConfig?.measurements,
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
): WorldOptions {
	let inline: WorldOptions;
	const optionKeys = [
		"props",
		"tunables",
		"actions",
		"presets",
		"advancedControls",
		"telemetry",
		"measurements",
		"height",
		"label",
		"caption",
		"accent",
		"portal",
	];
	const looksLikeOptions = Object.keys(opts).every((key) =>
		optionKeys.includes(key),
	);

	if (!looksLikeOptions) {
		inline = { props: opts as Record<string, unknown> };
	} else {
		inline = opts as WorldOptions;
	}

	const portal: WorldPortalType =
		inline.portal ?? fileConfig?.portal ?? "minimal";

	return {
		props: { ...(fileConfig?.props ?? {}), ...(inline.props ?? {}) },
		tunables: inline.tunables ?? fileConfig?.tunables,
		actions: inline.actions ?? fileConfig?.actions,
		presets: inline.presets ?? fileConfig?.presets,
		advancedControls: inline.advancedControls ?? fileConfig?.advancedControls,
		telemetry: inline.telemetry ?? fileConfig?.telemetry,
		measurements: inline.measurements ?? fileConfig?.measurements,
		height: inline.height ?? fileConfig?.height ?? legacyHeight,
		label: inline.label ?? fileConfig?.label,
		caption: inline.caption ?? fileConfig?.caption,
		accent: inline.accent ?? fileConfig?.accent ?? "blue",
		portal,
	};
}

export function inferMediaKind(src: string): MediaBlock["kind"] {
	const ext = path.extname(src).toLowerCase();
	if ([".mp4", ".webm", ".mov"].includes(ext)) return "video";
	if ([".mp3", ".wav", ".ogg", ".m4a"].includes(ext)) return "audio";
	throw new Error(
		`Unsupported media type: ${ext}. For images, use standard Markdown syntax: ![alt text](${src})`,
	);
}

const YOUTUBE_HOSTS = new Set([
	"youtube.com",
	"www.youtube.com",
	"m.youtube.com",
	"music.youtube.com",
	"gaming.youtube.com",
	"youtu.be",
	"www.youtu.be",
	"youtube-nocookie.com",
	"www.youtube-nocookie.com",
]);

export function isYouTubeUrl(idOrUrl: string): boolean {
	if (!idOrUrl) return false;
	const clean = idOrUrl.trim().replace(/^["'<]+|["'>]+$/g, "");
	try {
		const parsed =
			clean.startsWith("http://") || clean.startsWith("https://")
				? new URL(clean)
				: clean.startsWith("//")
					? new URL(`https:${clean}`)
					: new URL(`https://${clean}`);
		const host = parsed.hostname.toLowerCase();
		return (
			YOUTUBE_HOSTS.has(host) ||
			host.endsWith(".youtube.com") ||
			host.endsWith(".youtube-nocookie.com")
		);
	} catch {
		return false;
	}
}

export function extractYouTubeId(idOrUrl: string): string {
	if (!idOrUrl) return "";
	const clean = idOrUrl.trim().replace(/^["'<]+|["'>]+$/g, "");

	const watch = clean.match(/[?&]v=([^&?#/"'\s]+)/);
	if (watch) return watch[1];

	const short = clean.match(/youtu\.be\/([^?&#/"'\s]+)/);
	if (short) return short[1];

	const embed = clean.match(
		/(?:youtube\.com|youtube-nocookie\.com)\/embed\/([^?&#/"'\s]+)/,
	);
	if (embed) return embed[1];

	const shorts = clean.match(/youtube\.com\/shorts\/([^?&#/"'\s]+)/);
	if (shorts) return shorts[1];

	const live = clean.match(/youtube\.com\/live\/([^?&#/"'\s]+)/);
	if (live) return live[1];

	const legacy = clean.match(/youtube\.com\/v\/([^?&#/"'\s]+)/);
	if (legacy) return legacy[1];

	return clean;
}

export function extractYouTubeStart(idOrUrl: string): number | undefined {
	if (!idOrUrl) return undefined;
	const clean = idOrUrl.trim().replace(/^["'<]+|["'>]+$/g, "");
	const match = clean.match(/[?&#](?:t|start)=([^&#"'\s]+)/);
	if (!match) return undefined;

	const val = match[1];
	if (/^\d+s?$/i.test(val)) {
		return parseInt(val, 10);
	}

	let totalSeconds = 0;
	let parsed = false;

	const hours = val.match(/(\d+)h/i);
	if (hours) {
		totalSeconds += parseInt(hours[1], 10) * 3600;
		parsed = true;
	}

	const minutes = val.match(/(\d+)m/i);
	if (minutes) {
		totalSeconds += parseInt(minutes[1], 10) * 60;
		parsed = true;
	}

	const seconds = val.match(/(\d+)s/i);
	if (seconds) {
		totalSeconds += parseInt(seconds[1], 10);
		parsed = true;
	}

	return parsed ? totalSeconds : undefined;
}
