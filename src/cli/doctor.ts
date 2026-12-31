import path from "node:path";
import { compileProjectAsync } from "../compiler.js";
import { loadMrmdConfig } from "../config.js";
import { emitExtensionAssets } from "../extensions/assets.js";
import { loadExtensionRegistry } from "../extensions/loader.js";
import {
	deriveExtensionPermissions,
	getSecurityMode,
} from "../extensions/security.js";
import type { Diagnostic, ExtensionPermission } from "../extensions/types.js";
import { renderLessonDetailed } from "../renderer/index.js";
import { defaultExtensions } from "../stdlib/index.js";
import { logger } from "./logger.js";
import { getOriginalCwd } from "./utils.js";

export interface DoctorExtensionReport {
	name: string;
	apiVersion: number;
	enforce: "pre" | "normal" | "post";
	dependsOn: string[];
	capabilities: ExtensionPermission[];
	blocks: string[];
	embeds: string[];
	themes: string[];
	commands: string[];
	hookTimingsMs: Record<string, number>;
}

export interface DoctorReport {
	projectRoot: string;
	securityMode: string;
	lessonCount: number;
	extensions: DoctorExtensionReport[];
	diagnostics: Diagnostic[];
}

export async function inspectProjectDoctor(
	targetDir: string,
	options: { silent?: boolean } = {},
): Promise<DoctorReport> {
	const projectRoot = path.resolve(targetDir);
	const config = loadMrmdConfig(projectRoot);
	const securityMode = getSecurityMode(config.extensionSecurity);

	let registry = await loadExtensionRegistry({
		projectRoot,
		config,
		builtins: defaultExtensions,
		silent: options.silent,
	});
	let lessonCount = 0;

	// Validate styles, clientEntry, and island.entry paths/permissions without writing to disk.
	try {
		await emitExtensionAssets(registry, projectRoot, { standalone: true });
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		registry.recordDiagnostic({
			severity: "error",
			code: "EXTENSION_ASSET_ERROR",
			message: msg,
		});
	}

	try {
		const compiled = await compileProjectAsync(projectRoot, {
			extensionRegistry: registry,
			strict: false,
		});
		registry = compiled.registry;
		lessonCount = compiled.chapter.lessons.length;
		for (const lesson of compiled.chapter.lessons) {
			const opts = {
				contentBase: lesson.meta.contentBase || projectRoot,
				extensionRegistry: registry,
				strict: false,
			};
			const rendered = await renderLessonDetailed(lesson, opts);
			await registry.transformHtml(rendered.html, { lesson, options: opts });
		}
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		if (!msg.includes("No Markdown lessons found")) {
			throw err;
		}
	}

	const timings = registry.getHookTimings();
	const extensions: DoctorExtensionReport[] = registry
		.getLoaded()
		.filter((loaded) => !loaded.builtin)
		.map((loaded) => {
			const ext = loaded.extension;
			const rawTimings = Object.hasOwn(timings, ext.name)
				? timings[ext.name]
				: {};
			const roundedTimings: Record<string, number> = {};
			for (const [hook, ms] of Object.entries(rawTimings)) {
				roundedTimings[hook] = Math.round(ms * 100) / 100;
			}
			return {
				name: ext.name,
				apiVersion: ext.apiVersion ?? 1,
				enforce: ext.enforce ?? "normal",
				dependsOn: [...(ext.dependsOn ?? [])],
				capabilities:
					loaded.derivedPermissions ?? deriveExtensionPermissions(ext),
				blocks: Object.keys(ext.blocks ?? {}),
				embeds: Object.keys(ext.embeds ?? {}),
				themes: Object.keys(ext.themes ?? {}),
				commands: (ext.commands ?? []).map((c) => c.name),
				hookTimingsMs: roundedTimings,
			};
		});

	return {
		projectRoot,
		securityMode,
		lessonCount,
		extensions,
		diagnostics: [...registry.getDiagnostics()],
	};
}

export async function runDoctor(args: string[]): Promise<void> {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(
			"Usage: mr-md doctor [directory] [options]\n\nOptions:\n  --json      Output machine-readable JSON report\n  -h, --help  Show this help message",
		);
		process.exit(0);
	}
	const json = args.includes("--json");
	const target = args.find((a) => !a.startsWith("-"));
	const dir = target
		? path.resolve(getOriginalCwd(), target)
		: getOriginalCwd();

	const report = await inspectProjectDoctor(dir, { silent: json });
	const hasErrors = report.diagnostics.some((d) => d.severity === "error");

	if (json) {
		console.log(JSON.stringify(report, null, 2));
		if (hasErrors) process.exit(1);
		return;
	}

	logger.info(`mr-md doctor: ${report.projectRoot}`);
	logger.info(
		`Security mode: ${report.securityMode} | Lessons: ${report.lessonCount} | Extensions: ${report.extensions.length}`,
	);
	for (const ext of report.extensions) {
		const caps =
			ext.capabilities.length > 0 ? ext.capabilities.join(", ") : "none";
		const timingParts = Object.entries(ext.hookTimingsMs)
			.map(([hook, ms]) => `${hook}=${ms}ms`)
			.join(", ");
		logger.info(
			`  - ${ext.name} (v${ext.apiVersion}, ${ext.enforce}) caps=[${caps}]${ext.dependsOn.length ? ` dependsOn=[${ext.dependsOn.join(", ")}]` : ""}${ext.blocks.length ? ` blocks=[${ext.blocks.join(", ")}]` : ""}${ext.embeds.length ? ` embeds=[${ext.embeds.join(", ")}]` : ""}${ext.themes.length ? ` themes=[${ext.themes.join(", ")}]` : ""}${ext.commands.length ? ` commands=[${ext.commands.join(", ")}]` : ""}${timingParts ? ` timings=[${timingParts}]` : ""}`,
		);
	}
	if (report.diagnostics.length === 0) {
		logger.info("No issues found.");
	} else {
		logger.warn(`Diagnostics (${report.diagnostics.length}):`);
		for (const d of report.diagnostics) {
			const loc = d.file ? `${d.file}${d.line ? `:${d.line}` : ""}` : "";
			const prefix = [
				`[${d.severity}]`,
				d.extension ? `[${d.extension}]` : "",
				loc,
				`${d.code}:`,
			]
				.filter(Boolean)
				.join(" ");
			if (d.severity === "error") logger.error(`  ${prefix} ${d.message}`);
			else logger.warn(`  ${prefix} ${d.message}`);
		}
	}
	if (hasErrors) {
		process.exit(1);
	}
}
