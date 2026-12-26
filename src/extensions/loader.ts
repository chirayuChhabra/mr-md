import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { logger } from "../cli/logger.js";
import type { MrmdConfig } from "../config.js";
import { ExtensionRegistry } from "./registry.js";
import { OFFICIAL_EXTENSION_NAMES } from "./security.js";
import type { MrmdExtension } from "./types.js";

export type ExtensionConfigEntry =
	| string
	| [string, Record<string, unknown>]
	| MrmdExtension;

const EXT_PACKAGE_PATTERN = /^(?:mr-md-ext-|@[^/]+\/mr-md-ext-)/;

function isExtensionObject(value: unknown): value is MrmdExtension {
	return (
		typeof value === "object" &&
		value !== null &&
		"name" in value &&
		typeof (value as MrmdExtension).name === "string"
	);
}

async function unwrapExtensionModule(
	mod: unknown,
	specifier: string,
	settings: Record<string, unknown> = {},
): Promise<MrmdExtension> {
	const candidate =
		(mod as { default?: unknown })?.default ??
		(mod as { extension?: unknown })?.extension ??
		mod;
	if (typeof candidate === "function") {
		const result = await candidate(settings);
		if (isExtensionObject(result)) return result;
	}
	if (isExtensionObject(candidate)) return candidate;
	throw new Error(
		`Extension "${specifier}" must default-export an MrmdExtension object (use defineExtension({...}))`,
	);
}

function confineLocalEntry(
	realBase: string,
	candidate: string,
	label: string,
): string {
	const realFull = realpathSync(candidate);
	const rel = path.relative(realBase, realFull);
	if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
		throw new Error(`Local extension entry escapes directory: ${label}`);
	}
	return realFull;
}

function pickPackageExportEntry(exportsField: unknown): string | undefined {
	if (typeof exportsField === "string") return exportsField;
	if (!exportsField || typeof exportsField !== "object") return undefined;
	const obj = exportsField as Record<string, unknown>;
	const target = "." in obj ? obj["."] : obj;
	if (typeof target === "string") return target;
	if (target && typeof target === "object") {
		const conditions = target as Record<string, unknown>;
		for (const key of ["bun", "import", "default"]) {
			const nested = pickPackageExportEntry(conditions[key]);
			if (nested) return nested;
		}
	}
	return undefined;
}

function resolveLocalExtensionEntry(resolved: string): {
	entryPath: string;
	baseDir: string;
} {
	if (!statSync(resolved).isDirectory()) {
		const realFile = realpathSync(resolved);
		return { entryPath: realFile, baseDir: path.dirname(realFile) };
	}
	const realBase = realpathSync(resolved);
	const pkgPath = path.join(realBase, "package.json");
	if (existsSync(pkgPath)) {
		let pkg: { exports?: unknown; main?: string; module?: string } | null =
			null;
		try {
			pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
				exports?: unknown;
				main?: string;
				module?: string;
			};
		} catch {
			pkg = null;
		}
		const hasExports = pkg?.exports !== undefined;
		const entry = hasExports
			? pickPackageExportEntry(pkg?.exports)
			: (pkg?.module ?? pkg?.main);
		if (entry) {
			const full = path.resolve(realBase, entry);
			if (existsSync(full) && statSync(full).isFile()) {
				return {
					entryPath: confineLocalEntry(realBase, full, entry),
					baseDir: realBase,
				};
			}
		}
	}
	const candidates = [
		"index.ts",
		"index.mts",
		"index.js",
		"index.mjs",
		"index.cjs",
	];
	for (const candidate of candidates) {
		const full = path.join(realBase, candidate);
		if (existsSync(full) && statSync(full).isFile()) {
			return {
				entryPath: confineLocalEntry(realBase, full, candidate),
				baseDir: realBase,
			};
		}
	}
	throw new Error(
		`Local extension directory has no index file or main entry: ${resolved}`,
	);
}

function resolveExtensionModule(
	specifier: string,
	projectRoot: string,
): { entryPath: string; baseDir: string } {
	if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
		const resolved = path.resolve(projectRoot, specifier);
		if (!existsSync(resolved)) {
			throw new Error(`Local extension not found: ${resolved}`);
		}
		return resolveLocalExtensionEntry(resolved);
	}

	const anchor = existsSync(path.join(projectRoot, "package.json"))
		? path.join(projectRoot, "package.json")
		: path.join(projectRoot, "index.js");
	const req = createRequire(anchor);
	const entryPath = req.resolve(specifier);
	let baseDir = path.dirname(entryPath);
	try {
		const pkgPath = req.resolve(`${specifier}/package.json`);
		baseDir = path.dirname(pkgPath);
	} catch {
		// Fallback to entryPath directory when package.json is not exported.
	}
	return { entryPath, baseDir };
}

function discoverPackageExtensions(projectRoot: string): string[] {
	const pkgPath = path.join(projectRoot, "package.json");
	if (!existsSync(pkgPath)) return [];
	let pkg: {
		dependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	};
	try {
		pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
	} catch {
		return [];
	}

	const depNames = new Set([
		...Object.keys(pkg.dependencies ?? {}),
		...Object.keys(pkg.devDependencies ?? {}),
	]);
	if (depNames.size === 0) return [];

	const req = createRequire(pkgPath);
	const discovered: string[] = [];
	for (const name of depNames) {
		if (EXT_PACKAGE_PATTERN.test(name)) {
			discovered.push(name);
			continue;
		}
		try {
			const depPkgPath = req.resolve(`${name}/package.json`);
			const depPkg = JSON.parse(readFileSync(depPkgPath, "utf8")) as {
				"mr-md"?: { extension?: boolean };
			};
			if (depPkg["mr-md"]?.extension === true) {
				discovered.push(name);
			}
		} catch {
			// Ignore packages that do not expose package.json
		}
	}
	return discovered;
}

function normalizeSpecifierKey(specifier: string, projectRoot: string): string {
	if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
		const resolved = path.resolve(projectRoot, specifier);
		if (existsSync(resolved)) {
			if (statSync(resolved).isDirectory()) {
				try {
					return resolveLocalExtensionEntry(resolved).entryPath;
				} catch {
					return realpathSync(resolved);
				}
			}
			return realpathSync(resolved);
		}
		return resolved;
	}
	return specifier;
}

export interface LoadExtensionsOptions {
	projectRoot: string;
	config?: MrmdConfig;
	/** Built-in extensions (e.g. stdlib + default feature extensions) registered first. */
	builtins?: MrmdExtension[];
	/** Extra runtime extensions passed programmatically. */
	extra?: ExtensionConfigEntry[];
	/** Bust ESM module cache for local extensions (used by dev server rebuilds). */
	bustCache?: boolean;
}

async function runSetup(
	extension: MrmdExtension,
	projectRoot: string,
	settings: Record<string, unknown>,
): Promise<void> {
	try {
		await extension.setup?.({ projectRoot, settings });
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Extension "${extension.name}" failed in setup: ${detail}`,
			{ cause: error },
		);
	}
}

let cacheBustSeq = 0;

function isVerifiedOfficialPackage(
	specifier: string,
	isLocal: boolean,
	baseDir: string,
	extension: MrmdExtension,
): boolean {
	if (isLocal) return false;
	const extName = extension.name.trim();
	if (specifier !== extName || !OFFICIAL_EXTENSION_NAMES.has(specifier)) {
		return false;
	}
	const pkgPath = path.join(baseDir, "package.json");
	if (!existsSync(pkgPath)) return false;
	try {
		const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
			name?: string;
			"mr-md"?: { extension?: boolean };
		};
		return pkg.name === specifier && pkg["mr-md"]?.extension === true;
	} catch {
		return false;
	}
}

export async function loadExtensionRegistry(
	opts: LoadExtensionsOptions,
): Promise<ExtensionRegistry> {
	const registry = new ExtensionRegistry(opts.config?.extensionSecurity);
	const projectRoot = path.resolve(opts.projectRoot);

	for (const builtin of opts.builtins ?? []) {
		registry.assertValidExtension(builtin, { builtin: true });
		await runSetup(builtin, projectRoot, {});
		registry.register(builtin, undefined, { builtin: true });
	}

	const entries: ExtensionConfigEntry[] = [];
	const entryIndexByKey = new Map<string, number>();

	const addEntry = (entry: ExtensionConfigEntry, override = false) => {
		if (typeof entry === "string" || Array.isArray(entry)) {
			const spec = Array.isArray(entry) ? entry[0] : entry;
			const key = normalizeSpecifierKey(spec, projectRoot);
			const existingIdx = entryIndexByKey.get(key);
			if (existingIdx !== undefined) {
				if (override) entries[existingIdx] = entry;
				return;
			}
			entryIndexByKey.set(key, entries.length);
		} else if (isExtensionObject(entry)) {
			const key = `obj:${entry.name.trim()}`;
			const existingIdx = entryIndexByKey.get(key);
			if (existingIdx !== undefined) {
				if (override) entries[existingIdx] = entry;
				return;
			}
			entryIndexByKey.set(key, entries.length);
		}
		entries.push(entry);
	};

	const configExts = opts.config?.extensions;
	if (Array.isArray(configExts)) {
		for (const entry of configExts) addEntry(entry);
	}
	for (const entry of opts.extra ?? []) addEntry(entry, true);

	const autoDiscover = opts.config?.autoDiscoverExtensions === true;
	if (autoDiscover) {
		for (const pkgName of discoverPackageExtensions(projectRoot)) {
			addEntry(pkgName);
		}
	}

	const clearCjsCacheUnder = (dir: string) => {
		const anchor = existsSync(path.join(dir, "package.json"))
			? path.join(dir, "package.json")
			: path.join(dir, "index.js");
		const req = createRequire(anchor);
		const realDir = existsSync(dir) ? realpathSync(dir) : dir;
		for (const cachedFile of Object.keys(req.cache)) {
			if (
				cachedFile.startsWith(`${realDir}${path.sep}`) &&
				!cachedFile.includes(`${path.sep}node_modules${path.sep}`)
			) {
				delete req.cache[cachedFile];
			}
		}
	};

	if (opts.bustCache) {
		clearCjsCacheUnder(projectRoot);
	}

	for (const entry of entries) {
		if (isExtensionObject(entry)) {
			registry.assertValidExtension(entry);
			await runSetup(entry, projectRoot, {});
			registry.register(entry);
			continue;
		}
		const [specifier, settings] = Array.isArray(entry)
			? [entry[0], entry[1] ?? {}]
			: [entry, {}];

		const { entryPath, baseDir } = resolveExtensionModule(
			specifier,
			projectRoot,
		);
		const isLocal = specifier.startsWith(".") || path.isAbsolute(specifier);
		if (opts.bustCache && isLocal) {
			if (!baseDir.includes(`${path.sep}node_modules${path.sep}`)) {
				clearCjsCacheUnder(baseDir);
			}
			const req = createRequire(entryPath);
			delete req.cache[entryPath];
			if (existsSync(entryPath)) {
				delete req.cache[realpathSync(entryPath)];
			}
		}
		const importUrl =
			opts.bustCache && isLocal
				? `${pathToFileURL(entryPath).href}?t=${Date.now()}-${++cacheBustSeq}`
				: pathToFileURL(entryPath).href;
		const mod = await import(importUrl);
		const extension = await unwrapExtensionModule(mod, specifier, settings);
		const official = isVerifiedOfficialPackage(
			specifier,
			isLocal,
			baseDir,
			extension,
		);
		registry.assertValidExtension(extension, { official });
		await runSetup(extension, projectRoot, settings);
		registry.register(extension, baseDir, { official });
		logger.info?.(`Loaded extension: ${extension.name}`);
	}

	return registry;
}
