import { spawnSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { stripQueryAndHash } from "../shared/config.js";
import type { BuildOptions, NavItem } from "../types.js";

export type { NavItem };

// ─── Smart Content Resolution ────────────────────────────────────────────────

function resolveContent(
	src: string,
	options: BuildOptions,
	expectedType: "md" | "js" | "json" | "text" = "text",
): string {
	if (src.includes("\n")) return src;

	if (/^https?:\/\//.test(src)) {
		if (options.strict !== false) {
			throw new Error(
				`Remote URLs are not yet supported for content files: ${src}`,
			);
		}
		return src;
	}

	const cleanSrc = stripQueryAndHash(src);
	const isLikelyFilePath =
		(expectedType === "js" && /\.(js|ts|jsx|tsx)$/i.test(cleanSrc)) ||
		(expectedType === "md" && /\.(md|mdx)$/i.test(cleanSrc)) ||
		(expectedType !== "text" && cleanSrc.endsWith(`.${expectedType}`)) ||
		cleanSrc.startsWith("/") ||
		cleanSrc.startsWith("./") ||
		cleanSrc.startsWith("../");

	const rootBoundary = options.contentRoot ?? options.contentBase;

	const isPathAllowed = (candidatePath: string): boolean => {
		if (!rootBoundary) return true;
		try {
			const realRoot = fs.realpathSync(path.resolve(rootBoundary));
			const realCandidate = fs.realpathSync(candidatePath);
			const rel = path.relative(realRoot, realCandidate);
			return (
				rel !== ".." &&
				!rel.startsWith(`..${path.sep}`) &&
				!path.isAbsolute(rel)
			);
		} catch {
			return false;
		}
	};

	let filePath = path.isAbsolute(cleanSrc)
		? cleanSrc
		: path.resolve(options.contentBase ?? ".", cleanSrc);

	// Graceful fallback: If it starts with "/" but doesn't exist at the root,
	// the user likely meant it relative to the lesson folder (contentBase).
	if (
		cleanSrc.startsWith("/") &&
		(!fs.existsSync(filePath) || !isPathAllowed(filePath))
	) {
		const fallbackPath = path.resolve(
			options.contentBase ?? ".",
			cleanSrc.slice(1),
		);
		if (fs.existsSync(fallbackPath)) {
			filePath = fallbackPath;
		}
	}

	if (
		rootBoundary &&
		isLikelyFilePath &&
		fs.existsSync(filePath) &&
		!isPathAllowed(filePath)
	) {
		if (options.strict !== false) {
			throw new Error(`Path resolves outside content directory: ${src}`);
		}
		return src;
	}

	if (fs.existsSync(filePath) && isPathAllowed(filePath)) {
		const stat = fs.statSync(filePath);
		if (stat.isFile()) {
			if (
				expectedType === "js" &&
				(filePath.endsWith(".js") ||
					filePath.endsWith(".ts") ||
					filePath.endsWith(".jsx") ||
					filePath.endsWith(".tsx"))
			) {
				if (
					typeof process !== "undefined" &&
					"isBun" in process &&
					process.isBun
				) {
					const out = spawnSync(process.execPath, [
						"build",
						"--target=browser",
						filePath,
					]);
					if (out.status === 0) {
						// Strip Bun build's leading `// /abs/path/to/sim.ts` comment so local paths do not leak into output HTML.
						return out.stdout
							.toString("utf-8")
							.replace(/^\/\/\s+[^\n]*\r?\n/, "");
					}
					const errDetail =
						out.stderr?.toString("utf-8") ??
						out.error?.message ??
						`Exit status ${out.status}`;
					if (options.strict !== false) {
						throw new Error(`Failed to compile ${filePath}:\n${errDetail}`);
					}
					console.warn(`\n  ⚠ Bun build failed for ${filePath}:\n${errDetail}`);
				} else {
					console.warn(
						`\n  ⚠ Bun is required to build JS/TS simulation files. Falling back to raw file for ${filePath}.`,
					);
				}
			}
			return fs.readFileSync(filePath, "utf-8");
		}
	}

	if (isLikelyFilePath && options.strict !== false) {
		throw new Error(
			`Missing ${expectedType.toUpperCase()} content: ${filePath}`,
		);
	}

	// If it's not a valid file path, or the file doesn't exist, treat it as raw text
	return src;
}

function resolveAssetSrc(src: string, options: BuildOptions): string {
	if (/^(https?:|data:)/.test(src)) return src;

	const hashIndex = src.indexOf("#");
	const queryIndex = src.indexOf("?");
	const breakIndex =
		hashIndex !== -1 && queryIndex !== -1
			? Math.min(hashIndex, queryIndex)
			: Math.max(hashIndex, queryIndex);

	let cleanSrc = src;
	let suffix = "";
	if (breakIndex !== -1) {
		cleanSrc = src.substring(0, breakIndex);
		suffix = src.substring(breakIndex);
	}

	const rootBoundary = options.contentRoot ?? options.contentBase;
	const isPathAllowed = (candidatePath: string): boolean => {
		if (!rootBoundary) return true;
		try {
			const realRoot = fs.realpathSync(path.resolve(rootBoundary));
			const realCandidate = fs.realpathSync(candidatePath);
			const rel = path.relative(realRoot, realCandidate);
			return (
				rel !== ".." &&
				!rel.startsWith(`..${path.sep}`) &&
				!path.isAbsolute(rel)
			);
		} catch {
			return false;
		}
	};

	let filePath = path.isAbsolute(cleanSrc)
		? cleanSrc
		: path.resolve(options.contentBase ?? ".", cleanSrc);
	let isWebAbsolute =
		cleanSrc.startsWith("/") &&
		(!fs.existsSync(filePath) || !isPathAllowed(filePath));

	if (cleanSrc.startsWith("/") && !fs.existsSync(filePath)) {
		const fallbackPath = path.resolve(
			options.contentBase ?? ".",
			cleanSrc.slice(1),
		);
		if (fs.existsSync(fallbackPath)) {
			filePath = fallbackPath;
			isWebAbsolute = false; // We found it locally, so don't treat it as a web URL
		}
	}

	if (isWebAbsolute) return src;
	if (!fs.existsSync(filePath)) {
		if (options.strict !== false)
			throw new Error(`Missing media asset: ${filePath}`);
		return src;
	}
	if (!isPathAllowed(filePath)) {
		if (options.strict !== false) {
			throw new Error(`Asset resolves outside content directory: ${src}`);
		}
		return src;
	}
	const srcStat = fs.statSync(filePath);
	if (!srcStat.isFile()) {
		if (options.strict !== false) {
			throw new Error(`Media asset is not a file: ${filePath}`);
		}
		return src;
	}

	// In standalone mode, inline local audio/assets as data URIs instead of leaking absolute filesystem paths.
	if (options.standalone === true) {
		const ext = path.extname(filePath).toLowerCase();
		const mimeMap: Record<string, string> = {
			".mp3": "audio/mpeg",
			".wav": "audio/wav",
			".ogg": "audio/ogg",
			".m4a": "audio/mp4",
			".png": "image/png",
			".jpg": "image/jpeg",
			".jpeg": "image/jpeg",
			".webp": "image/webp",
			".svg": "image/svg+xml",
		};
		const mime = mimeMap[ext];
		if (mime) {
			return `data:${mime};base64,${fs.readFileSync(filePath).toString("base64")}`;
		}
		return path
			.relative(options.contentBase ?? process.cwd(), filePath)
			.replace(/\\/g, "/");
	}
	const outDir = options.outDir ?? "./out";
	const assetsDir = path.join(outDir, "assets");
	if (!fs.existsSync(assetsDir)) {
		fs.mkdirSync(assetsDir, { recursive: true });
	}

	// Create a safe filename with hash to avoid collisions
	// Use relative path for hashing to ensure deterministic builds across different machines
	const relPathForHash = path
		.relative(options.contentBase ?? process.cwd(), filePath)
		.replace(/\\/g, "/"); // Normalize to POSIX slashes for deterministic cross-platform hashes

	const hash = crypto
		.createHash("md5")
		.update(relPathForHash)
		.digest("hex")
		.substring(0, 8);
	const ext = path.extname(filePath);
	const filename = `${path.basename(filePath, ext)}-${hash}${ext}`;
	const outPath = path.join(assetsDir, filename);

	let shouldCopy = !fs.existsSync(outPath);
	if (!shouldCopy) {
		const dstStat = fs.statSync(outPath);
		shouldCopy =
			srcStat.size !== dstStat.size || srcStat.mtimeMs > dstStat.mtimeMs;
	}
	if (shouldCopy) {
		fs.writeFileSync(outPath, fs.readFileSync(filePath));
	}

	return `assets/${filename}${suffix}`;
}

export { resolveAssetSrc, resolveContent };
