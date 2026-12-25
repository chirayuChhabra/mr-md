import { createRequire } from "module";

const require = createRequire(import.meta.url);

import * as fs from "node:fs";
import * as path from "node:path";
import { logger } from "./logger.js";
import { getOriginalCwd } from "./utils.js";

async function buildFile(filePath: string) {
	logger.startSpinner(`Building file: ${filePath}`);
	const outDir = path.resolve(getOriginalCwd(), path.dirname(filePath), "out");

	try {
		const { buildFileAsync } = require("../compiler.js");
		await buildFileAsync(filePath, { outDir });
		logger.succeedSpinner(
			`Build successful for ${path.relative(process.cwd(), filePath) || path.basename(filePath)}.`,
		);
	} catch (err: unknown) {
		logger.failSpinner(`Build failed for ${filePath}`);
		logger.error(
			`Error details: ${err instanceof Error ? err.message : String(err)}`,
		);
		process.exit(1);
	}
}

export async function runBuild(args: string[]) {
	const { initHighlighter } = require("../renderer/markdown/index.js");
	await initHighlighter();
	process.env.NODE_ENV = "production";
	const target = args[0];

	if (!target) {
		logger.error("Usage: mr-md build <file-or-directory>");
		process.exit(1);
	}

	const targetPath = path.resolve(getOriginalCwd(), target);

	if (!fs.existsSync(targetPath)) {
		logger.error(`File or directory not found: ${target}`);
		process.exit(1);
	}

	if (fs.statSync(targetPath).isDirectory()) {
		try {
			const { buildProjectAsync } = require("../compiler.js");
			const outDir = path.join(targetPath, "out");
			logger.startSpinner(`Building chapter from directory: ${targetPath}`);
			await buildProjectAsync(targetPath, { outDir });

			logger.succeedSpinner(
				`Build successful for directory ${path.relative(process.cwd(), targetPath) || path.basename(targetPath)}.`,
			);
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
