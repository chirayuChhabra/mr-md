import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { logger } from "../cli/logger.js";
import type { MrmdConfig } from "../config.js";
import { ExtensionRegistry } from "./registry.js";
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

function unwrapExtensionModule(mod: unknown, specifier: string): MrmdExtension {
	const candidate =
		(mod as { default?: unknown })?.default ??
		(mod as { extension?: unknown })?.extension ??
		mod;
	if (typeof candidate === "function") {
		const result = candidate();
		if (isExtensionObject(result)) return result;
	}
	if (isExtensionObject(candidate)) return candidate;
	throw new Error(
		`Extension "${specifier}" must default-export an MrmdExtension object (use defineExtension({...}))`,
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
		return { entryPath: resolved, baseDir: path.dirname(resolved) };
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

export async function loadExtensionRegistry(
	opts: LoadExtensionsOptions,
): Promise<ExtensionRegistry> {
	const registry = new ExtensionRegistry();
	const projectRoot = path.resolve(opts.projectRoot);

	for (const builtin of opts.builtins ?? []) {
		await builtin.setup?.({ projectRoot, settings: {} });
		registry.register(builtin);
	}

	const entries: ExtensionConfigEntry[] = [];
	const seenSpecifiers = new Set<string>();

	const addEntry = (entry: ExtensionConfigEntry) => {
		if (typeof entry === "string") {
			if (seenSpecifiers.has(entry)) return;
			seenSpecifiers.add(entry);
		} else if (Array.isArray(entry)) {
			if (seenSpecifiers.has(entry[0])) return;
			seenSpecifiers.add(entry[0]);
		}
		entries.push(entry);
	};

	const configExts = (opts.config as { extensions?: ExtensionConfigEntry[] })
		?.extensions;
	if (Array.isArray(configExts)) {
		for (const entry of configExts) addEntry(entry);
	}
	for (const entry of opts.extra ?? []) addEntry(entry);

	const autoDiscover =
		(opts.config as { autoDiscoverExtensions?: boolean })
			?.autoDiscoverExtensions !== false;
	if (autoDiscover) {
		for (const pkgName of discoverPackageExtensions(projectRoot)) {
			addEntry(pkgName);
		}
	}

	if (opts.bustCache) {
		const req = createRequire(
			existsSync(path.join(projectRoot, "package.json"))
				? path.join(projectRoot, "package.json")
				: path.join(projectRoot, "index.js"),
		);
		const realRoot = existsSync(projectRoot)
			? realpathSync(projectRoot)
			: projectRoot;
		for (const cachedFile of Object.keys(req.cache)) {
			if (
				cachedFile.startsWith(`${realRoot}${path.sep}`) &&
				!cachedFile.includes(`${path.sep}node_modules${path.sep}`)
			) {
				delete req.cache[cachedFile];
			}
		}
	}

	for (const entry of entries) {
		if (isExtensionObject(entry)) {
			await entry.setup?.({ projectRoot, settings: {} });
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
			const req = createRequire(entryPath);
			delete req.cache[entryPath];
			if (existsSync(entryPath)) {
				delete req.cache[realpathSync(entryPath)];
			}
		}
		const importUrl =
			opts.bustCache && isLocal
				? `${pathToFileURL(entryPath).href}?t=${Date.now()}`
				: pathToFileURL(entryPath).href;
		const mod = await import(importUrl);
		const extension = unwrapExtensionModule(mod, specifier);
		await extension.setup?.({ projectRoot, settings });
		registry.register(extension, baseDir);
		logger.info?.(`Loaded extension: ${extension.name}`);
	}

	return registry;
}
