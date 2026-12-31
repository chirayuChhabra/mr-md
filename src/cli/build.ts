import { createRequire } from "module";

const require = createRequire(import.meta.url);

import * as fs from "node:fs";
import * as path from "node:path";
import type { Diagnostic } from "../extensions/types.js";
import { logger } from "./logger.js";
import { getOriginalCwd } from "./utils.js";

function reportDiagnosticsSummary(diagnostics: Diagnostic[]): void {
	if (diagnostics.length === 0) return;
	const warnCount = diagnostics.filter((d) => d.severity === "warning").length;
	const errCount = diagnostics.filter((d) => d.severity === "error").length;
	const parts: string[] = [];
	if (errCount > 0) parts.push(`${errCount} error${errCount === 1 ? "" : "s"}`);
	if (warnCount > 0)
		parts.push(`${warnCount} warning${warnCount === 1 ? "" : "s"}`);
	if (parts.length > 0) {
		logger.warn(
			`Build finished with ${parts.join(" and ")}. Run \`mr-md doctor\` for details.`,
		);
	}
}

async function buildFile(filePath: string) {
	logger.startSpinner(`Building file: ${filePath}`);
	const outDir = path.resolve(getOriginalCwd(), path.dirname(filePath), "out");

	try {
		const { buildFileAsync } = require("../compiler.js");
		const diagnostics: Diagnostic[] = [];
		await buildFileAsync(filePath, { outDir, diagnostics });
		logger.succeedSpinner(
			`Build successful for ${path.relative(process.cwd(), filePath) || path.basename(filePath)}.`,
		);
		reportDiagnosticsSummary(diagnostics);
	} catch (err: unknown) {
		logger.failSpinner(`Build failed for ${filePath}`);
		logger.error(
			`Error details: ${err instanceof Error ? err.message : String(err)}`,
		);
		process.exit(1);
	}
}

export async function runBuild(args: string[]) {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(
			"Usage: mr-md build [file-or-directory]\n\nBuild a Markdown course directory (defaults to '.') or a single .md file.",
		);
		process.exit(0);
	}
	const { initHighlighter } = require("../renderer/markdown/index.js");
	await initHighlighter();
	process.env.NODE_ENV = "production";
	const target = args.find((a) => !a.startsWith("-")) ?? ".";

	const targetPath = path.resolve(getOriginalCwd(), target);

	if (!fs.existsSync(targetPath)) {
		logger.error(`File or directory not found: ${target}`);
		process.exit(1);
	}

	if (fs.statSync(targetPath).isDirectory()) {
		try {
			const { buildProjectAsync } = require("../compiler.js");
			const outDir = path.join(targetPath, "out");
			const diagnostics: Diagnostic[] = [];
			logger.startSpinner(`Building chapter from directory: ${targetPath}`);
			await buildProjectAsync(targetPath, { outDir, diagnostics });

			logger.succeedSpinner(
				`Build successful for directory ${path.relative(process.cwd(), targetPath) || path.basename(targetPath)}.`,
			);
			reportDiagnosticsSummary(diagnostics);
		} catch (err: unknown) {
			logger.error(err instanceof Error ? err.message : String(err));
			process.exit(1);
		}
	} else {
		if (!targetPath.endsWith(".md")) {
			logger.error("Unsupported file type. Must be a .md file.");
			process.exit(1);
		}
		await buildFile(targetPath);
	}
}
