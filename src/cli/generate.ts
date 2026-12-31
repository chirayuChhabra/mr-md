import * as fs from "fs";
import * as path from "path";
import { discoverLessons } from "../compiler.js";
import { configuredLessons, loadMrmdConfig } from "../config.js";

import { logger } from "./logger.js";
import { getOriginalCwd } from "./utils.js";

export function runGenerate(args: string[]) {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(
			"Usage: mr-md generate <name> [name2...]\nAlias: mr-md g <name> [name2...]\n\nCreate numbered lesson Markdown files and register them in mrmd.config.json.",
		);
		process.exit(0);
	}
	const unknownFlag = args.find((arg) => arg.startsWith("-"));
	if (unknownFlag) {
		logger.error(`Unknown option: ${unknownFlag}`);
		process.exit(1);
	}
	if (args.length === 0) {
		logger.error("Usage: mr-md g <name> [name2...]");
		process.exit(1);
	}

	for (const arg of args) {
		generateSingle(arg);
	}
}

function generateSingle(rawName: string) {
	const originalName = rawName;

	// Normalize all slashes to POSIX-style for consistent parsing across platforms
	const normalizedPath = rawName.replace(/\\/g, "/");
	const parsedPath = path.parse(normalizedPath);

	let targetDir = getOriginalCwd();
	let fileNameBase = parsedPath.name;

	if (parsedPath.dir) {
		targetDir = path.resolve(targetDir, parsedPath.dir);
		if (!fs.existsSync(targetDir)) {
			fs.mkdirSync(targetDir, { recursive: true });
			logger.info(`Created directory: ${parsedPath.dir}`);
		}
	}

	if (parsedPath.ext === ".md" || rawName.endsWith(".md")) {
		logger.info(`Stripped '.md' extension from input name: '${originalName}'`);
	}

	const prefixMatch = fileNameBase.match(/^\d+-*/);
	if (prefixMatch) {
		fileNameBase = fileNameBase.replace(/^\d+-*/, "");
		logger.info(
			`Stripped existing numeric prefix from input name: '${prefixMatch[0]}' -> '${fileNameBase}'`,
		);
	}

	if (!fileNameBase.trim()) {
		fileNameBase = "untitled";
	}

	rawName = fileNameBase;

	let files: string[] = [];
	if (fs.existsSync(targetDir)) {
		files = fs.readdirSync(targetDir).filter((f) => {
			return f.endsWith(".md") && fs.statSync(path.join(targetDir, f)).isFile();
		});
	}

	const config = loadMrmdConfig(targetDir);
	const existing = files.length ? discoverLessons(targetDir, config) : [];
	const maxPrefix = files.reduce(
		(maximum, file) =>
			Math.max(maximum, Number(file.match(/^(\d+)-/)?.[1] ?? 0)),
		0,
	);
	const newIndex = Math.max(maxPrefix, existing.length) + 1;
	const prefix = String(newIndex).padStart(2, "0");
	const fileName = `${prefix}-${rawName}.md`;
	const targetPath = path.resolve(targetDir, fileName);

	if (fs.existsSync(targetPath)) {
		logger.error(`File already exists: ${fileName}`);
		process.exit(1);
	}

	const currentDate = new Date().toISOString().split("T")[0];

	const content = `---
date: ${currentDate}
author: ""
tags: []
---

# ${rawName}

Start writing your lesson here.

`;

	const lessons = [...(configuredLessons(config) ?? existing), fileName];
	const updatedConfig = { ...config, lessons };
	fs.writeFileSync(targetPath, content);
	fs.writeFileSync(
		path.join(targetDir, "mrmd.config.json"),
		`${JSON.stringify(updatedConfig, null, 2)}\n`,
	);
	logger.info(`Generated ${fileName} and updated mrmd.config.json`);
}
