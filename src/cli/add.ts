import {
	existsSync,
	mkdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { validateMrmdConfig } from "../config.js";
import { logger } from "./logger.js";
import { getOriginalCwd } from "./utils.js";

export interface AddExtensionResult {
	configPath: string;
	specifier: string;
	added: boolean;
	hint?: string;
}

function checkExtensionInstallHint(
	specifier: string,
	dir: string,
): string | undefined {
	if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
		const resolved = path.resolve(dir, specifier);
		if (!existsSync(resolved)) {
			return `Local path "${specifier}" does not exist yet (${resolved}).`;
		}
		return undefined;
	}
	try {
		const anchor = existsSync(path.join(dir, "package.json"))
			? path.join(dir, "package.json")
			: path.join(dir, "index.js");
		createRequire(anchor).resolve(specifier);
		return undefined;
	} catch {
		return `Package "${specifier}" is not installed yet. Run \`bun add ${specifier}\`, then verify with \`mr-md doctor\`.`;
	}
}

/**
 * Wire an extension specifier into `mrmd.config.json` with zero boilerplate.
 */
export function addExtensionToConfig(
	specifier: string,
	targetDir: string,
): AddExtensionResult {
	const trimmed = specifier.trim();
	if (!trimmed) {
		throw new Error("Extension package name or relative path is required.");
	}
	let dir = path.resolve(targetDir);
	if (existsSync(dir) && statSync(dir).isFile()) {
		if (path.basename(dir) === "mrmd.config.json") {
			dir = path.dirname(dir);
		} else {
			throw new Error(
				`Target must be a course directory (or mrmd.config.json), got file: ${dir}`,
			);
		}
	}
	const configPath = path.join(dir, "mrmd.config.json");

	let raw: Record<string, unknown> = {};
	if (existsSync(configPath)) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(readFileSync(configPath, "utf8"));
		} catch (error) {
			const msg = error instanceof Error ? error.message : String(error);
			throw new Error(`Invalid JSON in ${configPath}: ${msg}`, {
				cause: error,
			});
		}
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			throw new Error(`${configPath} must contain a JSON object.`);
		}
		raw = { ...(parsed as Record<string, unknown>) };
	}

	if (raw.extensions !== undefined && !Array.isArray(raw.extensions)) {
		throw new Error(`Expected "extensions" in ${configPath} to be an array.`);
	}
	const existing = Array.isArray(raw.extensions)
		? [...(raw.extensions as unknown[])]
		: [];
	const alreadyListed = existing.some((entry) => {
		if (typeof entry === "string") return entry.trim() === trimmed;
		if (Array.isArray(entry) && typeof entry[0] === "string") {
			return entry[0].trim() === trimmed;
		}
		return false;
	});

	const hint = checkExtensionInstallHint(trimmed, dir);
	if (alreadyListed) {
		return { configPath, specifier: trimmed, added: false, hint };
	}

	const nextRaw = {
		...raw,
		extensions: [...existing, trimmed],
	};
	// Validate the resulting config before touching disk.
	validateMrmdConfig(nextRaw);
	mkdirSync(dir, { recursive: true });
	writeFileSync(configPath, `${JSON.stringify(nextRaw, null, 2)}\n`, "utf8");
	return { configPath, specifier: trimmed, added: true, hint };
}

export async function runAdd(args: string[]): Promise<void> {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(
			"Usage: mr-md add <extension-package-or-path> [directory]\n\nAdd an extension to mrmd.config.json.",
		);
		process.exit(0);
	}
	const positional = args.filter((a) => !a.startsWith("-"));
	const specifier = positional[0];
	const targetDir = positional[1]
		? path.resolve(getOriginalCwd(), positional[1])
		: getOriginalCwd();

	if (!specifier) {
		logger.error("Usage: mr-md add <extension-package-or-path> [directory]");
		process.exit(1);
	}

	const result = addExtensionToConfig(specifier, targetDir);
	const relConfig =
		path.relative(getOriginalCwd(), result.configPath) || "mrmd.config.json";
	if (!result.added) {
		logger.info(`"${result.specifier}" is already listed in ${relConfig}.`);
	} else {
		logger.info(`Added "${result.specifier}" to ${relConfig}.`);
	}
	if (result.hint) {
		logger.warn(result.hint);
	}
}
