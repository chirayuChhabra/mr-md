import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { logger } from "../cli/logger.js";
import type { MrmdConfig } from "../config.js";
import type { ExtensionBuildCache } from "./cache.js";
import { orderExtensions } from "./order.js";
import { ExtensionRegistry } from "./registry.js";
import { formatSchemaIssues, validateSchema } from "./schema.js";
import { OFFICIAL_EXTENSION_NAMES } from "./security.js";
import type { MrmdExtension } from "./types.js";

export type ExtensionConfigEntry =
	| string
	| [string, Record<string, unknown>]
	| MrmdExtension
	| [MrmdExtension, Record<string, unknown>];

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
			throw new Error(
				`Local extension "${specifier}" not found at ${resolved}. Check "extensions" in mrmd.config.json.`,
			);
		}
		return resolveLocalExtensionEntry(resolved);
	}

	const anchor = existsSync(path.join(projectRoot, "package.json"))
		? path.join(projectRoot, "package.json")
		: path.join(projectRoot, "index.js");
	const req = createRequire(anchor);
	let entryPath: string;
	try {
		entryPath = req.resolve(specifier);
	} catch (error) {
		throw new Error(
			`Extension "${specifier}" not found. Install it (e.g. \`bun add ${specifier}\`) or check "extensions" in mrmd.config.json.`,
			{ cause: error },
		);
	}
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
	/** Built-in extensions (e.g. stdlib) registered first. */
	builtins?: MrmdExtension[];
	/** Extra runtime extensions passed programmatically. */
	extra?: ExtensionConfigEntry[];
	/** Bust ESM module cache for local extensions (used by dev server rebuilds). */
	bustCache?: boolean;
	/** Suppress per-extension load logs (used by `--json` CLI commands and tests). */
	silent?: boolean;
	/** Allow official `@mr-md/*` names on inline object extensions passed via `extra` (test harness only). */
	allowOfficialExtra?: boolean;
	/** Optional shared build cache persisted across incremental dev rebuilds. */
	buildCache?: ExtensionBuildCache;
}

function validateExtensionSettings(
	extension: MrmdExtension,
	rawSettings: Record<string, unknown>,
): Record<string, unknown> {
	if (!extension.settings) return rawSettings;
	const result = validateSchema(extension.settings, rawSettings);
	if (!result.success) {
		throw new Error(
			`Extension "${extension.name}" received invalid settings: ${formatSchemaIssues(result.issues)}`,
		);
	}
	return result.data as Record<string, unknown>;
}

async function runSetup(
	extension: MrmdExtension,
	projectRoot: string,
	rawSettings: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	const validatedSettings = validateExtensionSettings(extension, rawSettings);
	try {
		await extension.setup?.({ projectRoot, settings: validatedSettings });
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Extension "${extension.name}" failed in setup: ${detail}`,
			{ cause: error },
		);
	}
	return validatedSettings;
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

interface PendingExtension {
	extension: MrmdExtension;
	baseDir?: string;
	settings: Record<string, unknown>;
	builtin: boolean;
	official: boolean;
}

export async function loadExtensionRegistry(
	opts: LoadExtensionsOptions,
): Promise<ExtensionRegistry> {
	const registry = new ExtensionRegistry(
		opts.config?.extensionSecurity,
		opts.buildCache,
	);
	const projectRoot = path.resolve(opts.projectRoot);
	const pending: PendingExtension[] = [];
	const seenPendingNames = new Set<string>();

	const recordPending = (item: PendingExtension) => {
		const trimmed = registry.assertValidExtension(item.extension, {
			builtin: item.builtin,
			official: item.official,
		});
		if (seenPendingNames.has(trimmed)) {
			throw new Error(`Duplicate extension name: "${trimmed}"`);
		}
		seenPendingNames.add(trimmed);
		pending.push(item);
	};

	for (const builtin of opts.builtins ?? []) {
		recordPending({
			extension: builtin,
			settings: {},
			builtin: true,
			official: false,
		});
	}

	const entries: ExtensionConfigEntry[] = [];
	const entryIndexByKey = new Map<string, number>();

	const addEntry = (entry: ExtensionConfigEntry, override = false) => {
		if (typeof entry === "string") {
			const key = normalizeSpecifierKey(entry, projectRoot);
			const existingIdx = entryIndexByKey.get(key);
			if (existingIdx !== undefined) {
				if (override) entries[existingIdx] = entry;
				return;
			}
			entryIndexByKey.set(key, entries.length);
		} else if (Array.isArray(entry)) {
			const first = entry[0];
			const key =
				typeof first === "string"
					? normalizeSpecifierKey(first, projectRoot)
					: `obj:${first.name.trim()}`;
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
			recordPending({
				extension: entry,
				settings: {},
				builtin: false,
				official: Boolean(
					opts.allowOfficialExtra &&
						OFFICIAL_EXTENSION_NAMES.has(entry.name.trim()),
				),
			});
			continue;
		}
		if (Array.isArray(entry) && isExtensionObject(entry[0])) {
			recordPending({
				extension: entry[0],
				settings: entry[1] ?? {},
				builtin: false,
				official: Boolean(
					opts.allowOfficialExtra &&
						OFFICIAL_EXTENSION_NAMES.has(entry[0].name.trim()),
				),
			});
			continue;
		}
		const [specifier, settings] = Array.isArray(entry)
			? [entry[0] as string, entry[1] ?? {}]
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
		recordPending({
			extension,
			baseDir,
			settings,
			builtin: false,
			official,
		});
	}

	// Order by `enforce` + `dependsOn` before running setup() and registering.
	const ordered = orderExtensions(pending);
	const securityPolicy = opts.config?.extensionSecurity;
	for (const item of ordered) {
		if (!item.builtin && securityPolicy?.mode === "strict") {
			const extName = item.extension.name.trim();
			const allowed =
				securityPolicy.allow && Object.hasOwn(securityPolicy.allow, extName)
					? (securityPolicy.allow[extName] ?? [])
					: [];
			if (allowed.length === 0 && item.extension.setup) {
				throw new Error(
					`Extension "${extName}" denied setup() in strict security mode (no capabilities listed in extensionSecurity.allow["${extName}"]).`,
				);
			}
		}
		const validatedSettings = await runSetup(
			item.extension,
			projectRoot,
			item.settings,
		);
		registry.register(item.extension, item.baseDir, {
			builtin: item.builtin,
			official: item.official,
			settings: validatedSettings,
			projectRoot,
		});
		if (!item.builtin && !opts.silent) {
			logger.info?.(`Loaded extension: ${item.extension.name}`);
		}
	}

	return registry;
}
