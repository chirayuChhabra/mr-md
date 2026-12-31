import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	statSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "../cli/logger.js";
import type { ExtensionRegistry } from "./registry.js";
import { assertPermission } from "./security.js";
import type { ExtensionAsset } from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveOwnKitClientPath(): string | undefined {
	const candidates = [
		path.resolve(__dirname, "../kit/client.js"),
		path.resolve(__dirname, "../kit/client.ts"),
		path.resolve(__dirname, "../../dist/kit/client.js"),
	];
	for (const candidate of candidates) {
		if (existsSync(candidate) && statSync(candidate).isFile()) {
			return realpathSync(candidate);
		}
	}
	return undefined;
}

function copyAssetWithoutSourceEvent(src: string, dest: string): void {
	const srcStat = statSync(src);
	if (existsSync(dest) && statSync(dest).size === srcStat.size) {
		const srcBuf = readFileSync(src);
		const dstBuf = readFileSync(dest);
		if (srcBuf.equals(dstBuf)) return;
		writeFileSync(dest, srcBuf);
		return;
	}
	// Avoid copyFileSync/clonefile because macOS FSEvents fires a change event on the watched source file.
	writeFileSync(dest, readFileSync(src));
}

function sanitizeExtId(name: string, usedIds: Set<string>): string {
	let raw = name.replace(/[^a-zA-Z0-9._-]+/g, "-");
	let start = 0;
	let end = raw.length;
	while (start < end && raw[start] === "-") start++;
	while (end > start && raw[end - 1] === "-") end--;
	raw = raw.slice(start, end);
	const base =
		!raw || raw === "." || raw === ".." || /^[.-]+$/.test(raw) ? "ext" : raw;
	const lowerBase = base.toLowerCase();
	if (!usedIds.has(lowerBase)) {
		usedIds.add(lowerBase);
		return base;
	}
	const hash = createHash("sha256").update(name).digest("hex").slice(0, 8);
	let candidate = `${base}-${hash}`;
	let counter = 1;
	while (usedIds.has(candidate.toLowerCase())) {
		candidate = `${base}-${hash}-${counter++}`;
	}
	usedIds.add(candidate.toLowerCase());
	return candidate;
}

function resolveConfinedAsset(
	baseDir: string,
	relPath: string,
	extName: string,
	kind: "style" | "clientEntry" | "islandEntry",
): string {
	const realBase = realpathSync(baseDir);
	const candidate = path.resolve(realBase, relPath);
	if (!existsSync(candidate)) {
		throw new Error(`Extension "${extName}" ${kind} not found: ${candidate}`);
	}
	const realTarget = realpathSync(candidate);
	const relative = path.relative(realBase, realTarget);
	if (
		relative === "" ||
		relative === ".." ||
		relative.startsWith(`..${path.sep}`) ||
		path.isAbsolute(relative)
	) {
		throw new Error(
			`Extension "${extName}" ${kind} escapes extension directory: ${relPath}`,
		);
	}
	if (!statSync(realTarget).isFile()) {
		throw new Error(
			`Extension "${extName}" ${kind} must be a file: ${relPath}`,
		);
	}
	return realTarget;
}

function isUrlSchemeImport(specifier: string): boolean {
	// Exclude Windows drive letters like C:\ or C:/
	if (/^[a-z]:[\\/]/i.test(specifier)) return false;
	return /^[a-z][a-z0-9+.-]*:/i.test(specifier);
}

function stripQueryHash(specifier: string): string {
	return specifier.split(/[?#]/, 1)[0];
}

function isInsideDir(target: string, root: string): boolean {
	const rel = path.relative(root, target);
	return (
		rel === "" ||
		(rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
	);
}

function collectAncestorNodeModules(...startDirs: string[]): string[] {
	const seen = new Set<string>();
	const dirs: string[] = [];
	for (const start of startDirs) {
		let dir = path.resolve(start);
		while (dir) {
			const candidate = path.join(dir, "node_modules");
			if (existsSync(candidate)) {
				try {
					const realNm = realpathSync(candidate);
					if (!seen.has(realNm)) {
						seen.add(realNm);
						dirs.push(realNm);
					}
				} catch {
					// Ignore broken node_modules symlink
				}
			}
			const parent = path.dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
	}
	return dirs;
}

function isBarePackageSpecifier(cleanPath: string): boolean {
	return (
		!cleanPath.startsWith(".") &&
		!cleanPath.startsWith("/") &&
		!path.isAbsolute(cleanPath)
	);
}

function wrapPrebuiltStandaloneIsland(
	source: string,
	extName: string,
	islandBlock: string,
): string {
	return `(async function(ext, island, src) {
	const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
	try {
		const mod = await import(url);
		const api = window.MrMarkdown;
		if (api && typeof api.__registerIsland === "function") {
			api.__registerIsland(ext, island, mod);
		} else {
			window.__mrmdPendingIslands = window.__mrmdPendingIslands || [];
			window.__mrmdPendingIslands.push({ ext, island, mod });
		}
	} finally {
		URL.revokeObjectURL(url);
	}
})(${JSON.stringify(extName)}, ${JSON.stringify(islandBlock)}, ${JSON.stringify(source)});
`;
}

async function bundleBrowserEntry(opts: {
	entrySrc: string;
	baseDir: string;
	extName: string;
	extId: string;
	extOutDir: string;
	outBase: string;
	standalone: boolean;
	standaloneIslandBlock?: string;
	disableBundler?: boolean;
	emittedStyleHrefs: Set<string>;
	usedStyleNames: Set<string>;
	assets: ExtensionAsset[];
}): Promise<{ href: string; inlineContent?: string }> {
	const {
		entrySrc,
		baseDir,
		extName,
		extId,
		extOutDir,
		outBase,
		standalone,
		standaloneIslandBlock,
		disableBundler,
		emittedStyleHrefs,
		usedStyleNames,
		assets,
	} = opts;
	const extNameLower = path.extname(entrySrc).toLowerCase();
	const isTransformRequired = /\.(ts|tsx|mts|cts|jsx)$/i.test(extNameLower);
	const outName = `${outBase}.js`;
	const kitClientPath = resolveOwnKitClientPath();

	const bunRuntime = disableBundler
		? undefined
		: (
				globalThis as unknown as {
					Bun?: {
						build?: (opts: Record<string, unknown>) => Promise<{
							success: boolean;
							logs: Array<{ message: string }>;
							outputs?: Array<{
								path?: string;
								type?: string;
								text: () => Promise<string>;
							}>;
						}>;
					};
				}
			).Bun;

	let inlineContent: string | undefined;
	if (typeof bunRuntime?.build === "function") {
		const realBase = realpathSync(baseDir);
		const ancestorNodeModulesDirs = collectAncestorNodeModules(
			baseDir,
			realBase,
		);
		const findContainingNodeModules = (target: string): string | undefined =>
			ancestorNodeModulesDirs.find((nmDir) => isInsideDir(target, nmDir));

		let escapeError: Error | undefined;
		const recordEscape = (importPath: string) => {
			if (!escapeError) {
				escapeError = new Error(
					`Extension "${extName}" clientEntry import escapes extension directory: ${importPath}`,
				);
			}
		};
		const virtualEntryPath = standaloneIslandBlock
			? path.join(realBase, `__mrmd-standalone-island-${outBase}.js`)
			: undefined;

		const confineImportsPlugin = {
			name: "mrmd-confine-ext-imports",
			setup(build: {
				onResolve: (
					filter: { filter: RegExp },
					callback: (args: { path: string; resolveDir: string }) => unknown,
				) => void;
				onLoad?: (
					filter: { filter: RegExp },
					callback: (args: { path: string }) => unknown,
				) => void;
			}) {
				build.onResolve({ filter: /.*/ }, (args) => {
					if (virtualEntryPath && args.path === virtualEntryPath) {
						return { path: virtualEntryPath };
					}
					if (args.path === "mr-md/kit/client" && kitClientPath) {
						return { path: kitClientPath };
					}
					if (isUrlSchemeImport(args.path)) {
						recordEscape(args.path);
						return { path: "mrmd-escape-blocked", external: true };
					}
					const cleanPath = stripQueryHash(args.path);
					if (isBarePackageSpecifier(cleanPath)) {
						if (
							cleanPath.includes("\\") ||
							cleanPath.split("/").some((seg) => seg === ".." || seg === ".")
						) {
							recordEscape(args.path);
							return { path: "mrmd-escape-blocked", external: true };
						}
						// Allow bare package specifiers resolving inside realBase or any ancestor node_modules.
						let dir = args.resolveDir;
						while (dir) {
							const nmCandidate = path.join(dir, "node_modules", cleanPath);
							const nmProbes = [
								nmCandidate,
								`${nmCandidate}.ts`,
								`${nmCandidate}.tsx`,
								`${nmCandidate}.mts`,
								`${nmCandidate}.cts`,
								`${nmCandidate}.js`,
								`${nmCandidate}.jsx`,
								`${nmCandidate}.mjs`,
								`${nmCandidate}.cjs`,
							];
							for (const probe of nmProbes) {
								if (!existsSync(probe)) continue;
								const realTarget = realpathSync(probe);
								if (
									!isInsideDir(realTarget, realBase) &&
									!findContainingNodeModules(realTarget)
								) {
									recordEscape(args.path);
									return { path: "mrmd-escape-blocked", external: true };
								}
								return undefined;
							}
							const parent = path.dirname(dir);
							if (parent === dir) break;
							dir = parent;
						}
						return undefined;
					}

					// Absolute imports are always confined to realBase.
					// Relative imports stay inside realBase (for extension sources) or
					// inside the containing ancestor node_modules directory (for hoisted packages).
					let confinementRoot = realBase;
					if (!cleanPath.startsWith("/") && !path.isAbsolute(cleanPath)) {
						const realResolveDir = existsSync(args.resolveDir)
							? realpathSync(args.resolveDir)
							: args.resolveDir;
						if (isInsideDir(realResolveDir, realBase)) {
							confinementRoot = realBase;
						} else {
							const containingNm = findContainingNodeModules(realResolveDir);
							if (!containingNm) {
								recordEscape(args.path);
								return { path: "mrmd-escape-blocked", external: true };
							}
							confinementRoot = containingNm;
						}
					}

					const candidate = path.resolve(args.resolveDir, cleanPath);
					if (!isInsideDir(candidate, confinementRoot)) {
						recordEscape(args.path);
						return { path: "mrmd-escape-blocked", external: true };
					}
					const probePaths = [
						candidate,
						`${candidate}.ts`,
						`${candidate}.tsx`,
						`${candidate}.mts`,
						`${candidate}.cts`,
						`${candidate}.js`,
						`${candidate}.jsx`,
						`${candidate}.mjs`,
						`${candidate}.cjs`,
						path.join(candidate, "index.ts"),
						path.join(candidate, "index.tsx"),
						path.join(candidate, "index.mts"),
						path.join(candidate, "index.cts"),
						path.join(candidate, "index.js"),
						path.join(candidate, "index.jsx"),
						path.join(candidate, "index.mjs"),
						path.join(candidate, "index.cjs"),
					];
					for (const probe of probePaths) {
						if (!existsSync(probe)) continue;
						const realTarget = realpathSync(probe);
						if (!isInsideDir(realTarget, confinementRoot)) {
							recordEscape(args.path);
							return { path: "mrmd-escape-blocked", external: true };
						}
					}
					const pkgJsonPath = path.join(candidate, "package.json");
					if (existsSync(pkgJsonPath) && statSync(pkgJsonPath).isFile()) {
						try {
							const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
								main?: string;
								module?: string;
							};
							for (const field of [pkg.module, pkg.main]) {
								if (typeof field !== "string" || !field.trim()) continue;
								const pkgEntry = path.resolve(candidate, field);
								if (!isInsideDir(pkgEntry, confinementRoot)) {
									recordEscape(args.path);
									return { path: "mrmd-escape-blocked", external: true };
								}
								if (existsSync(pkgEntry)) {
									const realPkgEntry = realpathSync(pkgEntry);
									if (!isInsideDir(realPkgEntry, confinementRoot)) {
										recordEscape(args.path);
										return { path: "mrmd-escape-blocked", external: true };
									}
								}
							}
						} catch {
							// Invalid package.json will be handled by bundler.
						}
					}
					return undefined;
				});
				build.onLoad?.({ filter: /.*/ }, (args) => {
					if (
						virtualEntryPath &&
						standaloneIslandBlock &&
						args.path === virtualEntryPath
					) {
						// Wrap standalone island entry so `export default function mount(...)`
						// registers cleanly with core without dead top-level inline exports.
						const relImport = `./${path
							.relative(realBase, entrySrc)
							.split(path.sep)
							.join("/")}`;
						const contents = `import * as __mrmdIsland from ${JSON.stringify(relImport)};
(function(ext, island, mod) {
	const api = window.MrMarkdown;
	if (api && typeof api.__registerIsland === "function") {
		api.__registerIsland(ext, island, mod);
	} else {
		window.__mrmdPendingIslands = window.__mrmdPendingIslands || [];
		window.__mrmdPendingIslands.push({ ext, island, mod });
	}
})(${JSON.stringify(extName)}, ${JSON.stringify(standaloneIslandBlock)}, __mrmdIsland);
`;
						return { contents, loader: "js" };
					}
					const cleanLoadPath = stripQueryHash(args.path || "");
					if (!cleanLoadPath || !existsSync(cleanLoadPath)) return undefined;
					const realTarget = realpathSync(cleanLoadPath);
					if (kitClientPath && realTarget === kitClientPath) {
						return undefined;
					}
					if (
						!isInsideDir(realTarget, realBase) &&
						!findContainingNodeModules(realTarget)
					) {
						recordEscape(args.path);
						return { contents: "", loader: "js" };
					}
					return undefined;
				});
			},
		};
		if (!standalone) {
			mkdirSync(extOutDir, { recursive: true });
		}
		let result: {
			success: boolean;
			logs: Array<{ message: string }>;
			outputs?: Array<{
				path?: string;
				type?: string;
				text: () => Promise<string>;
			}>;
		};
		try {
			result = await bunRuntime.build({
				entrypoints: [virtualEntryPath ?? entrySrc],
				...(standalone
					? {}
					: {
							outdir: extOutDir,
							naming: {
								entry: `${outBase}.[ext]`,
								chunk: "[name]-[hash].[ext]",
								asset: "[name]-[hash].[ext]",
							},
						}),
				target: "browser",
				format: "esm",
				minify: process.env.NODE_ENV === "production",
				plugins: [confineImportsPlugin],
			});
		} catch (error) {
			if (escapeError) throw escapeError;
			throw error;
		}
		if (escapeError) throw escapeError;
		if (!result.success) {
			const messages = result.logs.map((l) => l.message).join("\n");
			throw new Error(
				`Failed to bundle clientEntry for extension "${extName}":\n${messages}`,
			);
		}
		const outputs = result.outputs ?? [];
		const cssOutputs = outputs.filter(
			(o) =>
				o.path?.toLowerCase().endsWith(".css") ||
				o.type?.toLowerCase().includes("css"),
		);
		if (standalone) {
			const jsOutput =
				outputs.find(
					(o) =>
						o.path?.toLowerCase().endsWith(".js") ||
						o.type?.toLowerCase().includes("javascript"),
				) ?? outputs[0];
			if (!jsOutput) {
				throw new Error(
					`Failed to inline clientEntry for extension "${extName}": empty build output`,
				);
			}
			inlineContent = await jsOutput.text();
			for (let i = 0; i < cssOutputs.length; i++) {
				const cssOut = cssOutputs[i];
				const rawCssName = cssOut.path
					? path.basename(cssOut.path)
					: `bundle-${i}.css`;
				const cssText = await cssOut.text();
				const baseHref = `assets/ext/${extId}/${rawCssName}`;
				if (emittedStyleHrefs.has(baseHref.toLowerCase())) continue;
				emittedStyleHrefs.add(baseHref.toLowerCase());
				assets.push({
					kind: "style",
					href: baseHref,
					inlineContent: cssText,
				});
			}
		} else {
			for (const cssOut of cssOutputs) {
				if (!cssOut.path) continue;
				const cssName = path.basename(cssOut.path);
				const baseHref = `assets/ext/${extId}/${cssName}`;
				if (emittedStyleHrefs.has(baseHref.toLowerCase())) continue;
				emittedStyleHrefs.add(baseHref.toLowerCase());
				usedStyleNames.add(cssName.toLowerCase());
				assets.push({
					kind: "style",
					href: baseHref,
				});
			}
		}
	} else if (isTransformRequired) {
		throw new Error(
			`Bundling "${entrySrc}" for extension "${extName}" requires Bun runtime (or prebuild the client entry to .js/.mjs).`,
		);
	} else if (standalone) {
		const rawSource = readFileSync(entrySrc, "utf8");
		inlineContent = standaloneIslandBlock
			? wrapPrebuiltStandaloneIsland(rawSource, extName, standaloneIslandBlock)
			: rawSource;
	} else {
		mkdirSync(extOutDir, { recursive: true });
		copyAssetWithoutSourceEvent(entrySrc, path.join(extOutDir, outName));
	}

	return {
		href: `assets/ext/${extId}/${outName}`,
		...(inlineContent !== undefined ? { inlineContent } : {}),
	};
}

export interface EmitExtensionAssetsOptions {
	standalone?: boolean;
	/** @internal Bypass Bun.build to exercise the Node prebuilt-entry path. */
	disableBundler?: boolean;
}

/**
 * Copies extension stylesheets and bundles/copies extension `clientEntry` and
 * per-block `island.entry` scripts into `<outDir>/assets/ext/<ext-id>/`,
 * returning the relative URLs to inject.
 */
export async function emitExtensionAssets(
	registry: ExtensionRegistry,
	outDir: string,
	options: EmitExtensionAssetsOptions = {},
): Promise<ExtensionAsset[]> {
	const assets: ExtensionAsset[] = [];
	const standalone = options.standalone === true;
	const disableBundler = options.disableBundler === true;
	const usedExtIds = new Set<string>();

	for (const { extension, baseDir, builtin } of registry.getLoaded()) {
		const hasStyles = Boolean(extension.styles?.length);
		const hasClient = Boolean(extension.clientEntry);
		const islandBlocks = Object.entries(extension.blocks ?? {}).filter(
			([, handler]) =>
				Boolean(
					handler &&
						typeof handler === "object" &&
						"island" in handler &&
						handler.island?.entry,
				),
		);
		const hasIslands = islandBlocks.length > 0;
		if (!hasStyles && !hasClient && !hasIslands) continue;

		if (hasStyles) {
			assertPermission(
				extension,
				"assets",
				"styles",
				registry.getSecurityPolicy(),
				builtin,
			);
		}
		if (hasClient || hasIslands) {
			assertPermission(
				extension,
				"scripts",
				hasClient ? "clientEntry" : "blocks.island.entry",
				registry.getSecurityPolicy(),
				builtin,
			);
		}
		if (!baseDir) {
			logger.warn(
				`Extension "${extension.name}" declares styles/clientEntry/island.entry without a baseDir; skipping asset emission.`,
			);
			continue;
		}
		const extId = sanitizeExtId(extension.name, usedExtIds);
		const extOutDir = path.join(outDir, "assets", "ext", extId);
		const usedStyleNames = new Set<string>();
		const emittedStyleHrefs = new Set<string>();

		if (extension.styles?.length) {
			const resolvedStyles = extension.styles.map((styleRel) =>
				resolveConfinedAsset(baseDir, styleRel, extension.name, "style"),
			);
			if (!standalone) {
				mkdirSync(extOutDir, { recursive: true });
			}
			for (const srcPath of resolvedStyles) {
				const baseName = path.basename(srcPath);
				let fileName = baseName;
				let suffix = 1;
				while (usedStyleNames.has(fileName.toLowerCase())) {
					fileName = `${suffix++}-${baseName}`;
				}
				usedStyleNames.add(fileName.toLowerCase());
				const cssBuf = readFileSync(srcPath);
				if (!standalone) {
					copyAssetWithoutSourceEvent(srcPath, path.join(extOutDir, fileName));
				}
				const baseHref = `assets/ext/${extId}/${fileName}`;
				emittedStyleHrefs.add(baseHref.toLowerCase());
				assets.push({
					kind: "style",
					href: baseHref,
					...(standalone ? { inlineContent: cssBuf.toString("utf8") } : {}),
				});
			}
		}

		if (extension.clientEntry) {
			const entrySrc = resolveConfinedAsset(
				baseDir,
				extension.clientEntry,
				extension.name,
				"clientEntry",
			);
			const outBase = path.basename(entrySrc, path.extname(entrySrc));
			const bundled = await bundleBrowserEntry({
				entrySrc,
				baseDir,
				extName: extension.name,
				extId,
				extOutDir,
				outBase,
				standalone,
				disableBundler,
				emittedStyleHrefs,
				usedStyleNames,
				assets,
			});
			assets.push({
				kind: "script",
				href: bundled.href,
				...(bundled.inlineContent !== undefined
					? { inlineContent: bundled.inlineContent }
					: {}),
			});
		}

		for (const [blockName, rawHandler] of islandBlocks) {
			if (!rawHandler || typeof rawHandler !== "object") continue;
			const islandEntry = rawHandler.island?.entry;
			if (!islandEntry) continue;
			const entrySrc = resolveConfinedAsset(
				baseDir,
				islandEntry,
				extension.name,
				"islandEntry",
			);
			const outBase = `island-${blockName.replace(/[^a-zA-Z0-9._-]+/g, "-")}`;
			const bundled = await bundleBrowserEntry({
				entrySrc,
				baseDir,
				extName: extension.name,
				extId,
				extOutDir,
				outBase,
				standalone,
				standaloneIslandBlock: standalone ? blockName : undefined,
				disableBundler,
				emittedStyleHrefs,
				usedStyleNames,
				assets,
			});
			if (standalone && bundled.inlineContent !== undefined) {
				assets.push({
					kind: "script",
					href: bundled.href,
					inlineContent: bundled.inlineContent,
					islandFor: blockName,
				});
			} else {
				registry.setIslandEntryHref(extension.name, blockName, bundled.href);
			}
		}
	}

	return assets;
}
