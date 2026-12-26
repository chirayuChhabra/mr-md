import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { rewriteMarimoWorkerScript } from "./accel.js";
import { MARIMO_ISLANDS_VERSION } from "./theme.js";

const MARIMO_MEM_CACHE_MAX_ENTRIES = 128;
const MARIMO_MEM_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const MARIMO_DISK_CACHE_MAX_BYTES = 512 * 1024 * 1024;
const marimoAssetMemCache = new Map<
	string,
	{ body: Uint8Array; contentType: string }
>();
let marimoAssetMemBytes = 0;
let marimoDiskWriteCount = 0;

function getMemCachedAsset(
	key: string,
): { body: Uint8Array; contentType: string } | undefined {
	const hit = marimoAssetMemCache.get(key);
	if (!hit) return undefined;
	// Refresh LRU position.
	marimoAssetMemCache.delete(key);
	marimoAssetMemCache.set(key, hit);
	return hit;
}

function setMemCachedAsset(
	key: string,
	value: { body: Uint8Array; contentType: string },
): void {
	if (value.body.byteLength > MARIMO_MEM_CACHE_MAX_BYTES / 4) return;
	const existing = marimoAssetMemCache.get(key);
	if (existing) {
		marimoAssetMemBytes -= existing.body.byteLength;
		marimoAssetMemCache.delete(key);
	}
	marimoAssetMemCache.set(key, value);
	marimoAssetMemBytes += value.body.byteLength;
	while (
		marimoAssetMemCache.size > MARIMO_MEM_CACHE_MAX_ENTRIES ||
		marimoAssetMemBytes > MARIMO_MEM_CACHE_MAX_BYTES
	) {
		const oldestKey = marimoAssetMemCache.keys().next().value;
		if (!oldestKey) break;
		const oldest = marimoAssetMemCache.get(oldestKey);
		if (oldest) marimoAssetMemBytes -= oldest.body.byteLength;
		marimoAssetMemCache.delete(oldestKey);
	}
}

function pruneDiskCacheIfNeeded(cacheBaseDir: string): void {
	marimoDiskWriteCount++;
	if (marimoDiskWriteCount % 20 !== 0) return;
	try {
		const entries: { file: string; size: number; mtimeMs: number }[] = [];
		let totalBytes = 0;
		const walk = (dir: string) => {
			for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
				const full = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					walk(full);
				} else if (entry.isFile() && !entry.name.includes(".tmp-")) {
					const st = fs.statSync(full);
					totalBytes += st.size;
					entries.push({ file: full, size: st.size, mtimeMs: st.mtimeMs });
				}
			}
		};
		walk(cacheBaseDir);
		if (totalBytes <= MARIMO_DISK_CACHE_MAX_BYTES) return;
		entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
		for (const item of entries) {
			if (totalBytes <= MARIMO_DISK_CACHE_MAX_BYTES * 0.8) break;
			try {
				fs.unlinkSync(item.file);
				totalBytes -= item.size;
			} catch {}
		}
	} catch {}
}

const MARIMO_PROXY_UPSTREAMS: Record<string, string> = {
	npm: "https://cdn.jsdelivr.net/npm/",
	pyodide: "https://cdn.jsdelivr.net/pyodide/",
	wasm: "https://wasm.marimo.app/",
	pypi: "https://files.pythonhosted.org/",
	"pypi-api": "https://pypi.org/",
	cdn: "https://cdn.jsdelivr.net/",
};

function contentTypeForMarimoAsset(assetPath: string): string {
	const lower = assetPath.toLowerCase();
	if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
		return "application/javascript; charset=utf-8";
	}
	if (lower.endsWith(".css")) return "text/css; charset=utf-8";
	if (lower.endsWith(".html") || lower.endsWith(".htm")) {
		return "text/html; charset=utf-8";
	}
	if (lower.endsWith(".json") || lower.endsWith(".map")) {
		return "application/json; charset=utf-8";
	}
	if (lower.endsWith(".wasm")) return "application/wasm";
	if (lower.endsWith(".zip") || lower.endsWith(".whl")) {
		return "application/octet-stream";
	}
	if (lower.endsWith(".svg")) return "image/svg+xml";
	if (lower.endsWith(".png")) return "image/png";
	if (lower.endsWith(".woff2")) return "font/woff2";
	return "application/octet-stream";
}

function resolveMarimoProxyContentType(
	namespace: string,
	assetPath: string,
	body?: Uint8Array,
): string {
	if (namespace === "pypi-api") {
		const lower = assetPath.toLowerCase();
		if (lower.endsWith("/json") || lower.endsWith(".json")) {
			return "application/json; charset=utf-8";
		}
		if (body) {
			for (let i = 0; i < Math.min(body.length, 64); i++) {
				const ch = body[i];
				if (ch === 32 || ch === 9 || ch === 10 || ch === 13) continue;
				if (ch === 123 || ch === 91) {
					return lower.startsWith("simple/")
						? "application/vnd.pypi.simple.v1+json; charset=utf-8"
						: "application/json; charset=utf-8";
				}
				if (ch === 60) {
					return "text/html; charset=utf-8";
				}
				break;
			}
		}
		if (lower.startsWith("simple/")) {
			return "text/html; charset=utf-8";
		}
	}
	return contentTypeForMarimoAsset(assetPath);
}

function rewriteMarimoProxyPayload(
	namespace: string,
	assetPath: string,
	body: Uint8Array,
	origin: string,
): Uint8Array {
	const lower = assetPath.toLowerCase();
	const isJs = lower.endsWith(".js") || lower.endsWith(".mjs");
	const isJson = lower.endsWith(".json");
	if (
		!(
			(namespace === "npm" && isJs) ||
			(namespace === "pyodide" && (isJs || isJson)) ||
			(namespace === "wasm" && isJson) ||
			namespace === "pypi-api"
		)
	) {
		return body;
	}

	let text = Buffer.from(body).toString("utf-8");
	if (
		namespace === "npm" &&
		assetPath.includes("/assets/worker-") &&
		lower.endsWith(".js")
	) {
		text = rewriteMarimoWorkerScript(text);
	}
	if (namespace === "npm" || namespace === "pyodide") {
		text = text
			.replaceAll(
				"https://cdn.jsdelivr.net/pyodide/",
				`${origin}/__bk_marimo/pyodide/`,
			)
			.replaceAll("https://wasm.marimo.app/", `${origin}/__bk_marimo/wasm/`);
	}
	if (
		namespace === "wasm" ||
		namespace === "pyodide" ||
		namespace === "pypi-api"
	) {
		text = text
			.replaceAll(
				"https://files.pythonhosted.org/",
				`${origin}/__bk_marimo/pypi/`,
			)
			.replaceAll("https://cdn.jsdelivr.net/", `${origin}/__bk_marimo/cdn/`);
	}
	return new Uint8Array(Buffer.from(text, "utf-8"));
}

export async function serveCachedMarimoAsset(
	restPath: string,
	search: string,
	origin: string,
): Promise<Response> {
	const slashIdx = restPath.indexOf("/");
	if (slashIdx <= 0) return new Response("Forbidden", { status: 403 });
	const namespace = restPath.slice(0, slashIdx);
	const subpath = restPath.slice(slashIdx + 1);
	const upstreamBase = MARIMO_PROXY_UPSTREAMS[namespace];
	if (
		!upstreamBase ||
		!subpath ||
		subpath.includes("..") ||
		subpath.includes("\\") ||
		subpath.includes("#")
	) {
		return new Response("Forbidden", { status: 403 });
	}
	if (
		namespace === "npm" &&
		!subpath.startsWith(`@marimo-team/islands@${MARIMO_ISLANDS_VERSION}/`)
	) {
		return new Response("Forbidden", { status: 403 });
	}

	const query = namespace === "wasm" ? search : "";
	const cacheKey = `${namespace}/${subpath}${query}`;
	const headers = (contentType: string) => ({
		"Content-Type": contentType,
		"Cache-Control": "public, max-age=31536000, immutable",
		"Access-Control-Allow-Origin": "*",
	});

	const memCacheKey = `${cacheKey}::${origin}`;
	const memHit = getMemCachedAsset(memCacheKey);
	if (memHit) {
		return new Response(new Uint8Array(memHit.body), {
			headers: headers(memHit.contentType),
		});
	}

	const marimoCacheBase = path.join(os.tmpdir(), "mr-md-marimo-cache");
	const cacheRoot = path.join(marimoCacheBase, namespace);
	const cacheSubpath = subpath.endsWith("/") ? `${subpath}__index__` : subpath;
	const querySuffix = query
		? `.q-${createHash("sha256").update(query).digest("hex").slice(0, 12)}`
		: "";
	const diskPath = path.resolve(cacheRoot, `${cacheSubpath}${querySuffix}`);
	const expectedBase = path.resolve(cacheRoot) + path.sep;
	if (!diskPath.startsWith(expectedBase)) {
		return new Response("Forbidden", { status: 403 });
	}

	const lowerSubpath = subpath.toLowerCase();
	const isIslandsMainEntry =
		namespace === "npm" &&
		subpath === `@marimo-team/islands@${MARIMO_ISLANDS_VERSION}/dist/main.js`;
	const bundledMainPath = `${diskPath}.bundled.v1.js`;
	if (
		isIslandsMainEntry &&
		fs.existsSync(bundledMainPath) &&
		fs.statSync(bundledMainPath).isFile()
	) {
		const body = new Uint8Array(fs.readFileSync(bundledMainPath));
		const out = rewriteMarimoProxyPayload(namespace, subpath, body, origin);
		const contentType = "application/javascript; charset=utf-8";
		setMemCachedAsset(memCacheKey, { body: out, contentType });
		return new Response(new Uint8Array(out), {
			headers: headers(contentType),
		});
	}

	const shouldMemCache =
		lowerSubpath.endsWith(".js") ||
		lowerSubpath.endsWith(".mjs") ||
		lowerSubpath.endsWith(".css") ||
		lowerSubpath.endsWith(".json") ||
		namespace === "pypi-api";
	if (fs.existsSync(diskPath) && fs.statSync(diskPath).isFile()) {
		if (isIslandsMainEntry) {
			const bundled = await tryBundleIslandsMain(diskPath, bundledMainPath, upstreamBase, subpath);
			if (bundled) {
				const out = rewriteMarimoProxyPayload(namespace, subpath, bundled, origin);
				const contentType = "application/javascript; charset=utf-8";
				setMemCachedAsset(memCacheKey, { body: out, contentType });
				return new Response(new Uint8Array(out), {
					headers: headers(contentType),
				});
			}
		}
		if (!shouldMemCache) {
			const contentType = resolveMarimoProxyContentType(namespace, subpath);
			// Stream .wasm/.zip/.whl from disk so large Pyodide binaries aren't duplicated in Bun RAM.
			return new Response(Bun.file(diskPath), {
				headers: headers(contentType),
			});
		}
		const body = new Uint8Array(fs.readFileSync(diskPath));
		const out = rewriteMarimoProxyPayload(namespace, subpath, body, origin);
		const contentType = resolveMarimoProxyContentType(namespace, subpath, out);
		setMemCachedAsset(memCacheKey, { body: out, contentType });
		return new Response(new Uint8Array(out), {
			headers: headers(contentType),
		});
	}

	try {
		const upstreamUrl = `${upstreamBase}${subpath}${query}`;
		const upstream = await fetch(upstreamUrl);
		if (!upstream.ok) {
			return new Response("Upstream error", { status: upstream.status });
		}
		const body = new Uint8Array(await upstream.arrayBuffer());
		const parentDir = path.dirname(diskPath);
		if (fs.existsSync(parentDir) && fs.statSync(parentDir).isFile()) {
			fs.rmSync(parentDir, { force: true });
		}
		fs.mkdirSync(parentDir, { recursive: true });
		const tmpPath = `${diskPath}.tmp-${process.pid}-${Date.now()}`;
		fs.writeFileSync(tmpPath, body);
		fs.renameSync(tmpPath, diskPath);
		pruneDiskCacheIfNeeded(marimoCacheBase);
		if (isIslandsMainEntry) {
			const bundled = await tryBundleIslandsMain(diskPath, bundledMainPath, upstreamBase, subpath);
			if (bundled) {
				const out = rewriteMarimoProxyPayload(namespace, subpath, bundled, origin);
				const contentType = "application/javascript; charset=utf-8";
				setMemCachedAsset(memCacheKey, { body: out, contentType });
				return new Response(new Uint8Array(out), {
					headers: headers(contentType),
				});
			}
		}
		const out = rewriteMarimoProxyPayload(namespace, subpath, body, origin);
		const contentType = resolveMarimoProxyContentType(namespace, subpath, out);
		if (shouldMemCache) {
			setMemCachedAsset(memCacheKey, { body: out, contentType });
		}
		return new Response(new Uint8Array(out), {
			headers: headers(contentType),
		});
	} catch {
		return new Response("Bad Gateway", { status: 502 });
	}
}

async function tryBundleIslandsMain(
	entryDiskPath: string,
	bundledDiskPath: string,
	upstreamBase: string,
	entrySubpath: string,
): Promise<Uint8Array | null> {
	if (typeof Bun?.build !== "function") return null;
	try {
		const distDiskDir = path.dirname(entryDiskPath);
		const distSubpathDir = path.posix.dirname(entrySubpath);
		const visited = new Set<string>(["main.js"]);
		let frontier: string[] = ["main.js"];

		const extractStaticRelImports = (code: string): string[] => {
			const out: string[] = [];
			const stmtRe =
				/(?:^|[;\n])\s*(?:import|export)\s+(?:[^"';\n]*?\s+from\s+)?["'](\.[^"']+)["']/gm;
			for (const match of code.matchAll(stmtRe)) {
				out.push(match[1]);
			}
			return out;
		};

		while (frontier.length > 0) {
			const nextSet = new Set<string>();
			for (const relFile of frontier) {
				const abs = path.join(distDiskDir, relFile);
				if (!fs.existsSync(abs)) continue;
				const text = fs.readFileSync(abs, "utf8");
				for (const imp of extractStaticRelImports(text)) {
					const norm = path.posix.normalize(
						path.posix.join(path.posix.dirname(relFile), imp),
					);
					if (
						norm.startsWith("..") ||
						norm.includes("/assets/worker-") ||
						norm.startsWith("assets/worker-")
					) {
						continue;
					}
					if (!visited.has(norm)) {
						visited.add(norm);
						nextSet.add(norm);
					}
				}
			}
			const missing = Array.from(nextSet).filter(
				(rel) => !fs.existsSync(path.join(distDiskDir, rel)),
			);
			if (missing.length > 0) {
				await Promise.all(
					missing.map(async (rel) => {
						const url = `${upstreamBase}${distSubpathDir}/${rel}`;
						const res = await fetch(url);
						if (!res.ok) throw new Error(`Failed ${url}: ${res.status}`);
						const buf = new Uint8Array(await res.arrayBuffer());
						const dest = path.join(distDiskDir, rel);
						fs.mkdirSync(path.dirname(dest), { recursive: true });
						const tmp = `${dest}.tmp-${process.pid}-${Date.now()}`;
						fs.writeFileSync(tmp, buf);
						fs.renameSync(tmp, dest);
					}),
				);
			}
			frontier = Array.from(nextSet);
		}

		const result = await Bun.build({
			entrypoints: [entryDiskPath],
			splitting: false,
			format: "esm",
			target: "browser",
			minify: true,
			plugins: [
				{
					name: "keep-lazy-external",
					setup(build: {
						onResolve: (
							opts: { filter: RegExp },
							cb: (args: {
								path: string;
								importer: string;
								kind: string;
							}) => { path: string; external: boolean } | undefined,
						) => void;
					}) {
						build.onResolve({ filter: /^\.\// }, (args) => {
							const resolved = path.resolve(
								path.dirname(args.importer),
								args.path,
							);
							if (args.kind === "dynamic-import" || !fs.existsSync(resolved)) {
								return { path: args.path, external: true };
							}
							return undefined;
						});
					},
				},
			],
		});
		if (!result.success || result.outputs.length === 0) return null;
		const bundledText = await result.outputs[0].text();
		const bytes = new Uint8Array(Buffer.from(bundledText, "utf8"));
		const tmp = `${bundledDiskPath}.tmp-${process.pid}-${Date.now()}`;
		fs.writeFileSync(tmp, bytes);
		fs.renameSync(tmp, bundledDiskPath);
		return bytes;
	} catch {
		return null;
	}
}

interface BunServer {
	port: number;
	stop: () => void;
	publish: (topic: string, data: string) => void;
	requestIP: (req: Request) => { address: string } | null;
	upgrade: (req: Request) => boolean;
}

declare const Bun: {
	serve: (options: unknown) => BunServer;
	file: (path: string) => Blob & { text: () => Promise<string> };
	build?: (options: unknown) => Promise<{
		success: boolean;
		outputs: Array<{ text: () => Promise<string> }>;
	}>;
};
const STATIC_ASSET_REGEX =
	/\.(css|js|mjs|map|png|jpg|jpeg|gif|svg|webp|ico|woff|woff2|ttf|eot)$/i;
