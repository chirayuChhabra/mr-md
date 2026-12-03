import { createRequire } from "module";

const require = createRequire(import.meta.url);

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as readline from "readline";
import {
	MARIMO_SERVICE_WORKER_JS,
	MARIMO_SW_FILENAME,
} from "../renderer/markdown/marimo-sw.js";
import { MARIMO_ISLANDS_VERSION } from "../renderer/markdown/marimo-theme.js";
import { logger } from "./logger.js";
import { getOriginalCwd, openBrowser } from "./utils.js";

const marimoAssetMemCache = new Map<
	string,
	{ body: Uint8Array; contentType: string }
>();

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

async function serveCachedMarimoAsset(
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
	const memHit = marimoAssetMemCache.get(memCacheKey);
	if (memHit) {
		return new Response(new Uint8Array(memHit.body), {
			headers: headers(memHit.contentType),
		});
	}

	const cacheRoot = path.join(os.tmpdir(), "mr-md-marimo-cache", namespace);
	const querySuffix = query
		? `.q-${createHash("sha256").update(query).digest("hex").slice(0, 12)}`
		: "";
	const diskPath = path.resolve(cacheRoot, `${subpath}${querySuffix}`);
	const expectedBase = path.resolve(cacheRoot) + path.sep;
	if (!diskPath.startsWith(expectedBase)) {
		return new Response("Forbidden", { status: 403 });
	}

	const contentType = contentTypeForMarimoAsset(subpath);
	const lowerSubpath = subpath.toLowerCase();
	const shouldMemCache =
		lowerSubpath.endsWith(".js") ||
		lowerSubpath.endsWith(".mjs") ||
		lowerSubpath.endsWith(".css") ||
		lowerSubpath.endsWith(".json");
	if (fs.existsSync(diskPath) && fs.statSync(diskPath).isFile()) {
		if (!shouldMemCache) {
			// Stream .wasm/.zip/.whl from disk so large Pyodide binaries aren't duplicated in Bun RAM.
			return new Response(Bun.file(diskPath), {
				headers: headers(contentType),
			});
		}
		const body = new Uint8Array(fs.readFileSync(diskPath));
		const out = rewriteMarimoProxyPayload(namespace, subpath, body, origin);
		marimoAssetMemCache.set(memCacheKey, { body: out, contentType });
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
		fs.mkdirSync(path.dirname(diskPath), { recursive: true });
		fs.writeFileSync(diskPath, body);
		const out = rewriteMarimoProxyPayload(namespace, subpath, body, origin);
		if (shouldMemCache) {
			marimoAssetMemCache.set(memCacheKey, { body: out, contentType });
		}
		return new Response(new Uint8Array(out), {
			headers: headers(contentType),
		});
	} catch {
		return new Response("Bad Gateway", { status: 502 });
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
};
const STATIC_ASSET_REGEX =
	/\.(css|js|mjs|map|png|jpg|jpeg|gif|svg|webp|ico|woff|woff2|ttf|eot)$/i;

export async function runDev(args: string[]) {
	const { initHighlighter } = require("../renderer/markdown/math.js");
	await initHighlighter();
	process.env.NODE_ENV = "development";
	const isVerbose = args.includes("--verbose") || args.includes("-v");
	const shouldOpen = args.includes("--open");
	const isDetached = args.includes("-d") || args.includes("--detach");
	const isDetachedWorker = process.env.__MR_MD_DETACHED_WORKER === "1";
	const target = args.find((arg) => !arg.startsWith("-"));

	if (!target) {
		logger.error("Usage: mr-md dev <file-or-directory>");
		process.exit(1);
	}

	let isDirectory = false;
	let filePath = "";
	const targetPath = path.resolve(getOriginalCwd(), target);
	if (!fs.existsSync(targetPath)) {
		logger.error(`File or directory not found: ${target}`);
		process.exit(1);
	}

	if (fs.statSync(targetPath).isDirectory()) {
		isDirectory = true;
		try {
			const { compileProject } = require("../compiler.js");
			compileProject(targetPath);
		} catch (err: unknown) {
			logger.error(err instanceof Error ? err.message : String(err));
			process.exit(1);
		}
	} else {
		filePath = targetPath;
		if (!filePath.endsWith(".md")) {
			logger.error(`Not a markdown file: ${target}`);
			process.exit(1);
		}
	}

	const contentBase = isDirectory ? targetPath : path.dirname(filePath);
	const outDir = path.resolve(contentBase, "out");
	const pidFile = path.resolve(outDir, ".dev.pid");

	if (isDetached && !isDetachedWorker) {
		if (fs.existsSync(pidFile)) {
			try {
				const data = JSON.parse(fs.readFileSync(pidFile, "utf-8"));
				const pid = Number(data.pid);
				let alive = false;
				try {
					process.kill(pid, 0);
					alive = true;
				} catch {}
				if (alive) {
					logger.warn(
						`Dev server is already running in background (PID ${pid}${data.localUrl ? ` at ${data.localUrl}` : ""}).`,
					);
					logger.info(`Run 'mr-md stop ${target}' to stop it.`);
					process.exit(0);
				}
			} catch {}
			try {
				fs.unlinkSync(pidFile);
			} catch {}
		}

		if (!fs.existsSync(outDir)) {
			fs.mkdirSync(outDir, { recursive: true });
		}

		const workerArgs = process.argv
			.slice(1)
			.filter((a) => a !== "-d" && a !== "--detach");

		const worker = spawn(process.execPath, workerArgs, {
			detached: true,
			cwd: process.cwd(),
			env: { ...process.env, __MR_MD_DETACHED_WORKER: "1" },
			stdio: ["ignore", "pipe", "ignore"],
		});

		let stdoutBuffer = "";
		worker.stdout?.on("data", (chunk: Buffer) => {
			stdoutBuffer += chunk.toString();
			if (stdoutBuffer.includes("\n")) {
				try {
					const line = stdoutBuffer.trim().split("\n")[0];
					const info = JSON.parse(line);
					if (info.ready) {
						const logFileRel =
							path.relative(process.cwd(), path.resolve(outDir, "dev.log")) ||
							"out/dev.log";
						logger.serveBox(
							info.localUrl,
							info.networkUrl,
							info.basePort,
							info.port,
							false,
						);
						logger.info(`Logs: tail -f ${logFileRel}`);

						worker.unref();
						worker.stdout?.destroy();
						process.exit(0);
					}
				} catch {}
			}
		});

		worker.on("error", (err) => {
			logger.error(`Failed to start detached dev server: ${err.message}`);
			process.exit(1);
		});

		worker.on("exit", (code) => {
			if (code !== 0 && code !== null) {
				logger.error(
					`Detached dev server exited unexpectedly with code ${code}.`,
				);
				process.exit(code);
			}
		});

		setTimeout(() => {
			logger.error("Timed out waiting for background dev server to start.");
			process.exit(1);
		}, 15000).unref();

		return;
	}

	if (isDetachedWorker) {
		if (!fs.existsSync(outDir)) {
			fs.mkdirSync(outDir, { recursive: true });
		}
		const logPath = path.resolve(outDir, "dev.log");
		const logStream = fs.createWriteStream(logPath, { flags: "w" });
		const writeLog = (...msgs: unknown[]) => {
			const text = msgs
				.map((m) => (typeof m === "string" ? m : JSON.stringify(m)))
				.join(" ");
			logStream.write(`${text}\n`);
		};
		console.log = writeLog;
		console.error = writeLog;
	}

	const displayPath =
		path.relative(process.cwd(), targetPath) || path.basename(targetPath);
	logger.dev(`Preparing dev server for: ${displayPath}`);

	const watchRoot = fs.realpathSync(contentBase);
	const watchOutput = path.join(watchRoot, "out");

	let server: BunServer | undefined;
	let singleFileSlug = "";
	let previousFileSlug = "";
	let cachedProjectDoc: {
		chapter: {
			meta: { slug: string; title: string };
			presentation?: unknown;
			lessons: Array<{
				meta: { slug: string; title: string; contentBase?: string };
				blocks: Array<{
					type: string;
					src?: string;
					code?: boolean;
				}>;
			}>;
		};
	} | null = null;
	let cachedSingleLesson: {
		lesson: {
			meta: { slug: string; title: string; contentBase?: string };
			blocks: Array<{ type: string; src?: string; code?: boolean }>;
		};
		engineSettings: unknown;
		presentation: unknown;
	} | null = null;

	const safeRealpath = (targetFile: string) => {
		try {
			return fs.realpathSync(targetFile);
		} catch {
			return path.resolve(targetFile);
		}
	};

	const tryIncrementalPyRebuild = async (
		dirtyFiles: string[],
	): Promise<boolean> => {
		if (
			dirtyFiles.length === 0 ||
			!dirtyFiles.every((f) => f.toLowerCase().endsWith(".py"))
		) {
			return false;
		}
		const projectDoc = isDirectory ? cachedProjectDoc : null;
		const singleLesson = isDirectory ? null : cachedSingleLesson;
		if (isDirectory && !projectDoc) return false;
		if (!isDirectory && !singleLesson) return false;

		const changedAbs = new Set(
			dirtyFiles.map((f) => safeRealpath(path.resolve(watchRoot, f))),
		);
		const { buildLesson } = require("../parser/mdx.js");
		const {
			extractMarimoCells,
			hashMarimoCells,
			renderMarimoSourceBody,
			ensureLanguageLoaded,
		} = require("../renderer/markdown/index.js");

		const lessonsToCheck = projectDoc
			? projectDoc.chapter.lessons
			: singleLesson
				? [singleLesson.lesson]
				: [];
		const affectedLessons: typeof lessonsToCheck = [];
		const updatesByAbs = new Map<
			string,
			{ srcs: Set<string>; needsHighlight: boolean }
		>();

		for (const lesson of lessonsToCheck) {
			const lessonBase = lesson.meta.contentBase || contentBase;
			let lessonAffected = false;
			for (const block of lesson.blocks) {
				if (block.type !== "marimo" || typeof block.src !== "string") continue;
				const resolved = safeRealpath(path.resolve(lessonBase, block.src));
				if (!changedAbs.has(resolved)) continue;
				lessonAffected = true;
				let entry = updatesByAbs.get(resolved);
				if (!entry) {
					entry = { srcs: new Set(), needsHighlight: false };
					updatesByAbs.set(resolved, entry);
				}
				entry.srcs.add(block.src);
				if (block.code) entry.needsHighlight = true;
			}
			if (lessonAffected) {
				affectedLessons.push(lesson);
			}
		}

		if (affectedLessons.length === 0) {
			return true;
		}

		const updates: Array<{
			srcs: string[];
			cells: string[];
			hash: string;
			highlightedHtml?: string;
			sourceStats?: string;
		}> = [];

		for (const [absPath, info] of updatesByAbs.entries()) {
			if (!fs.existsSync(absPath)) return false;
			const rawPython = fs.readFileSync(absPath, "utf-8");
			const cells = extractMarimoCells(rawPython);
			const hash = hashMarimoCells(cells);
			let highlightedHtml: string | undefined;
			let sourceStats: string | undefined;
			if (info.needsHighlight) {
				await ensureLanguageLoaded("python");
				const rendered = renderMarimoSourceBody(rawPython);
				highlightedHtml = rendered.bodyHtml;
				sourceStats = rendered.statsText;
			}
			updates.push({
				srcs: Array.from(info.srcs),
				cells,
				hash,
				highlightedHtml,
				sourceStats,
			});
		}

		const extractModes = (html: string): string[] =>
			html.match(/data-marimo-mode="[^"]+"/g) ?? [];
		let modeChanged = false;
		const builtHtmlByLesson: string[] = [];
		for (const lesson of affectedLessons) {
			const expectedOutPath = path.join(outDir, `${lesson.meta.slug}.html`);
			const prevModes = fs.existsSync(expectedOutPath)
				? extractModes(fs.readFileSync(expectedOutPath, "utf-8"))
				: null;
			if (projectDoc) {
				const outPath = buildLesson(lesson, {
					outDir,
					contentBase,
					presentation: projectDoc.chapter.presentation,
					standalone: false,
				});
				const nextHtml = fs.readFileSync(outPath, "utf-8");
				if (
					prevModes &&
					prevModes.join("|") !== extractModes(nextHtml).join("|")
				) {
					modeChanged = true;
				}
				builtHtmlByLesson.push(nextHtml);
				const phoneJsonPath = path.join(outDir, "assets/phone-app.json");
				if (fs.existsSync(phoneJsonPath)) {
					try {
						const { phoneRouteFromHtml } = require("../renderer/phone-app.js");
						const phoneData = JSON.parse(
							fs.readFileSync(phoneJsonPath, "utf-8"),
						);
						if (phoneData?.routes) {
							phoneData.routes[`${lesson.meta.slug}.html`] = phoneRouteFromHtml(
								builtHtmlByLesson[builtHtmlByLesson.length - 1],
								lesson.meta.title,
								false,
							);
							fs.writeFileSync(phoneJsonPath, JSON.stringify(phoneData));
						}
					} catch {
						// Best-effort phone route sync during incremental Python updates.
					}
				}
			} else if (singleLesson) {
				const outPath = buildLesson(
					{
						...lesson,
						engineSettings: singleLesson.engineSettings,
					},
					{
						outDir,
						contentBase,
						presentation: singleLesson.presentation,
					},
				);
				const nextHtml = fs.readFileSync(outPath, "utf-8");
				if (
					prevModes &&
					prevModes.join("|") !== extractModes(nextHtml).join("|")
				) {
					modeChanged = true;
				}
				builtHtmlByLesson.push(nextHtml);
			}
		}

		if (modeChanged) {
			logger.succeedSpinner(
				`Build successful for ${path.relative(process.cwd(), targetPath) || path.basename(targetPath)}.`,
			);
			server?.publish("livereload", "reload");
			return true;
		}

		// Sync coordinated cells/hashes (e.g. deduplicated imports) from freshly built HTML.
		const { escAttr } = require("../renderer/blocks/utils.js");
		for (const update of updates) {
			for (const src of update.srcs) {
				const marker = `data-bk-src="${escAttr(src)}"`;
				for (const html of builtHtmlByLesson) {
					const idx = html.indexOf(marker);
					if (idx === -1) continue;
					const snippet = html.slice(idx, idx + 250000);
					const hashMatch = snippet.match(/data-marimo-hash="([^"]+)"/);
					const scriptMatch = snippet.match(
						/<script type="application\/json" class="bk-marimo-cells-data">([\s\S]*?)<\/script>/,
					);
					if (hashMatch && scriptMatch) {
						try {
							const parsed = JSON.parse(scriptMatch[1]);
							if (Array.isArray(parsed)) {
								update.cells = parsed;
								update.hash = hashMatch[1];
							}
						} catch {
							// Keep raw extracted cells on parse error.
						}
						break;
					}
				}
			}
		}

		logger.succeedSpinner(
			`Build successful for ${path.relative(process.cwd(), targetPath) || path.basename(targetPath)}.`,
		);
		server?.publish(
			"livereload",
			`marimo-update:${JSON.stringify({ updates })}`,
		);
		return true;
	};

	const rebuild = async (reloadPage = false, dirtyFiles: string[] = []) => {
		logger.startSpinner("Rebuilding...");
		try {
			if (!reloadPage && (await tryIncrementalPyRebuild(dirtyFiles))) {
				return;
			}

			const {
				parseChapter,
				parseLesson,
				buildChapter,
				buildLesson,
			} = require("../parser/mdx.js");
			const {
				preloadLanguagesFromMarkdown,
			} = require("../renderer/markdown/index.js");

			if (isDirectory) {
				const { compileProject } = require("../compiler.js");
				const document = compileProject(targetPath);
				cachedProjectDoc = document;
				const changedMdAbs =
					dirtyFiles.length > 0
						? new Set(
								dirtyFiles
									.filter((f) => f.toLowerCase().endsWith(".md"))
									.map((f) => safeRealpath(path.resolve(watchRoot, f))),
							)
						: null;
				for (const lesson of document.chapter.lessons) {
					const lessonDir = lesson.meta.contentBase || contentBase;
					for (const block of lesson.blocks) {
						if (block.type !== "markdown") continue;
						if (
							changedMdAbs &&
							changedMdAbs.size > 0 &&
							!block.src.includes("\n")
						) {
							const absMd = safeRealpath(path.resolve(lessonDir, block.src));
							if (!changedMdAbs.has(absMd)) continue;
						}
						await preloadLanguagesFromMarkdown(block.src);
					}
				}
				buildChapter(document.chapter, { outDir, contentBase });
			} else {
				const { loadMrmdConfig, lessonConfiguration } = require("../config.js");
				const { presentation, engineSettings } = lessonConfiguration(
					loadMrmdConfig(contentBase),
					path.basename(filePath),
				);
				const content = fs.readFileSync(filePath, "utf-8");
				await preloadLanguagesFromMarkdown(content);
				const parsed = require("@11ty/gray-matter")(content);
				const isChapter =
					parsed.data.chapter === true || parsed.data.type === "chapter";

				if (isChapter) {
					const chapter = parseChapter(
						content,
						{ outDir, contentBase },
						contentBase,
					);
					cachedSingleLesson = null;
					buildChapter(chapter, { outDir, contentBase, presentation });
				} else {
					const lesson = parseLesson(
						content,
						{ outDir, contentBase },
						contentBase,
						undefined,
						path.basename(filePath),
					);
					const newSlug = lesson.meta.slug;
					if (previousFileSlug && previousFileSlug !== newSlug) {
						const staleFile = path.join(outDir, `${previousFileSlug}.html`);
						if (fs.existsSync(staleFile)) fs.unlinkSync(staleFile);
					}
					singleFileSlug = newSlug;
					cachedSingleLesson = { lesson, engineSettings, presentation };
					buildLesson(
						{ ...lesson, engineSettings },
						{ outDir, contentBase, presentation },
					);
				}
			}
			logger.succeedSpinner(
				`Build successful for ${path.relative(process.cwd(), targetPath) || path.basename(targetPath)}.`,
			);
			if (previousFileSlug && previousFileSlug !== singleFileSlug) {
				server?.publish("livereload", `redirect:/${singleFileSlug}.html`);
			} else {
				server?.publish("livereload", reloadPage ? "reload-config" : "reload");
			}
			previousFileSlug = singleFileSlug;
		} catch (err: unknown) {
			logger.failSpinner(`Build failed`);
			const msg = err instanceof Error ? err.message : String(err);
			logger.error(msg);
			server?.publish("livereload", `error:${msg}`);
		}
	};

	await rebuild();

	let timeout: NodeJS.Timeout;
	const pendingDirtyFiles = new Set<string>();
	const watcher = fs.watch(
		watchRoot,
		{ recursive: true },
		(_eventType, filename) => {
			if (
				!filename ||
				!/\.(md|mdx|[cm]?js|ts|jsx|tsx|py|json|css|png|jpg|jpeg|gif|svg|webp|ico)$/i.test(
					filename,
				)
			) {
				return;
			}

			const changedPath = path.resolve(watchRoot, filename);
			const relativeToOutput = path.relative(watchOutput, changedPath);
			const isGenerated =
				relativeToOutput === "" ||
				(relativeToOutput !== ".." &&
					!relativeToOutput.startsWith(`..${path.sep}`) &&
					!path.isAbsolute(relativeToOutput));
			const relativeToRoot = path.relative(watchRoot, changedPath);
			const segments = relativeToRoot.split(path.sep);
			if (
				isGenerated ||
				segments.includes("node_modules") ||
				segments.includes(".git")
			)
				return;

			pendingDirtyFiles.add(relativeToRoot);
			clearTimeout(timeout);
			timeout = setTimeout(() => {
				const dirty = Array.from(pendingDirtyFiles);
				pendingDirtyFiles.clear();
				logger.watch(`File changed: ${filename}`);
				const needsConfigReload = dirty.some(
					(f) => f === "mrmd.config.json" || /\.(?:[cm]?js|ts)$/.test(f),
				);
				rebuild(needsConfigReload, dirty);
			}, 200);
		},
	);
	logger.watch(
		`Watching ${path.relative(process.cwd(), contentBase) || path.basename(contentBase)} for changes...`,
	);

	const basePort = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
	let port = basePort;
	const maxPort = basePort + 10;

	const fetchHandler = async (req: Request, srv: BunServer) => {
		const start = Date.now();
		const clientIp = srv.requestIP(req)?.address || "::1";
		const url = new URL(req.url);
		const method = req.method;
		const decodedPath = decodeURIComponent(url.pathname);

		const isUpgrade = srv.upgrade(req);

		const handle = async () => {
			if (isUpgrade) return null;

			if (decodedPath === `/${MARIMO_SW_FILENAME}`) {
				return new Response(MARIMO_SERVICE_WORKER_JS, {
					headers: {
						"Content-Type": "application/javascript; charset=utf-8",
						"Service-Worker-Allowed": "/",
						"Cache-Control": "no-cache",
					},
				});
			}

			if (decodedPath.startsWith("/__bk_marimo/")) {
				return serveCachedMarimoAsset(
					decodedPath.slice("/__bk_marimo/".length),
					url.search,
					url.origin,
				);
			}

			if (
				!isDirectory &&
				(decodedPath === "/" || decodedPath === "/index.html") &&
				singleFileSlug
			) {
				return new Response(null, {
					status: 302,
					headers: { Location: `/${singleFileSlug}.html` },
				});
			}

			let outFilePath = path.resolve(outDir, `.${decodedPath}`);

			if (decodedPath.endsWith("/")) {
				outFilePath = path.join(outDir, "index.html");
			} else if (
				!fs.existsSync(outFilePath) &&
				fs.existsSync(`${outFilePath}.html`)
			) {
				outFilePath += ".html";
			}

			const normalizedOutDir = outDir.endsWith(path.sep)
				? outDir
				: outDir + path.sep;
			if (!outFilePath.startsWith(normalizedOutDir) && outFilePath !== outDir) {
				return new Response("Forbidden", { status: 403 });
			}

			if (fs.existsSync(outFilePath) && fs.statSync(outFilePath).isFile()) {
				if (outFilePath.endsWith(".html")) {
					const file = Bun.file(outFilePath);
					let text = await file.text();
					const marimoCdnPrefix = `https://cdn.jsdelivr.net/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}/`;
					const marimoLocalPrefix = `${url.origin}/__bk_marimo/npm/@marimo-team/islands@${MARIMO_ISLANDS_VERSION}/`;
					const hasMarimo = text.includes("bk-marimo-island");
					if (hasMarimo) {
						text = text.replaceAll(marimoCdnPrefix, marimoLocalPrefix);
					}

					const script = `<script>
						const ws = new WebSocket(\`ws://\${location.host}/\`);
							let reloadVersion = 0;
						ws.onmessage = async (e) => { 
								const version = ++reloadVersion;
							if (typeof e.data === "string" && e.data.startsWith("redirect:")) {
								window.location.href = e.data.slice(9);
							} else if (typeof e.data === "string" && e.data.startsWith("marimo-update:")) {
								try {
									const payload = JSON.parse(e.data.slice(14));
									window.dispatchEvent(new CustomEvent("bk-marimo-update", { detail: payload }));
								} catch (err) {
									console.error("Marimo live update failed:", err);
								}
							} else if (e.data === "reload-config") {
                                location.reload();
                            } else if (e.data === "reload") {
                                const url = location.href;
                                try {
                                    const response = await fetch(url);
                                    if (!response.ok) throw new Error("Could not fetch the rebuilt lesson");
                                    const next = new DOMParser().parseFromString(await response.text(), "text/html");
                                    if (version !== reloadVersion || url !== location.href) return;
                                    let update;
                                    window.dispatchEvent(new CustomEvent("bk-dev-reload", {
                                        detail: { document: next, complete: (result) => { update = result; } },
                                    }));
                                    if (!(await update) && version === reloadVersion && url === location.href) location.reload();
                                } catch (error) {
                                    if (version !== reloadVersion || url !== location.href) return;
                                    console.error("Live reload failed:", error);
                                    location.reload();
                                }
                            } else if (e.data.startsWith("error:")) {
								const msg = e.data.slice(6);
								console.error("Build Error:", msg);
								let overlay = document.getElementById("bk-dev-error");
								if (!overlay) {
									overlay = document.createElement("div");
									overlay.id = "bk-dev-error";
									overlay.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.85);color:#ff5555;padding:2rem;z-index:99999;font-family:monospace;white-space:pre-wrap;overflow:auto;backdrop-filter:blur(4px);";
									document.body.appendChild(overlay);
								}
								overlay.textContent = "Build Error\\n\\n" + msg;
							}
						};
					</script>`;

					// Capture only styles from the HTML, before runtime libraries inject their own.
					const headEnd = text.toLowerCase().indexOf("</head>");
					if (headEnd !== -1) {
						const marimoBaseMeta = `<meta name="bk-marimo-cdn-base" content="${marimoLocalPrefix.slice(0, -1)}">`;
						text =
							text.slice(0, headEnd) +
							marimoBaseMeta +
							`<script>window.__bkPageStyles = Array.from(document.head.querySelectorAll('link[rel="stylesheet"], style'));</script>` +
							text.slice(headEnd);
					}
					const lastBodyIndex = text.toLowerCase().lastIndexOf("</body>");
					if (lastBodyIndex !== -1) {
						text =
							text.slice(0, lastBodyIndex) + script + text.slice(lastBodyIndex);
					} else {
						text += script;
					}
					return new Response(text, {
						headers: { "Content-Type": "text/html" },
					});
				}
				return new Response(Bun.file(outFilePath), {
					headers: { "Access-Control-Allow-Origin": "*" },
				});
			}

			return new Response("Not found", { status: 404 });
		};

		const res = await handle();
		if (res) {
			const isStaticAsset = STATIC_ASSET_REGEX.test(decodedPath);
			if (isVerbose || res.status >= 400 || !isStaticAsset) {
				logger.http(
					clientIp,
					method,
					decodedPath,
					res.status,
					Date.now() - start,
				);
			}
			return res;
		}
	};

	const wsHandler = {
		message() {},
		open(ws: { subscribe: (topic: string) => void }) {
			ws.subscribe("livereload");
		},
	};

	const interfaces = os.networkInterfaces();
	let networkHost: string | null = null;
	for (const name of Object.keys(interfaces)) {
		for (const iface of interfaces[name] || []) {
			if (iface.family === "IPv4" && !iface.internal) {
				networkHost = iface.address;
				break;
			}
		}
		if (networkHost) break;
	}

	const getUrlSuffix = () =>
		!isDirectory && singleFileSlug ? `/${singleFileSlug}.html` : "";
	const getLocalUrl = () =>
		`http://localhost:${server?.port ?? port}${getUrlSuffix()}`;
	const getNetworkUrl = () =>
		networkHost
			? `http://${networkHost}:${server?.port ?? port}${getUrlSuffix()}`
			: null;

	let shuttingDown = false;
	const shutdown = () => {
		if (shuttingDown) return; // Ignore any extra Ctrl+C or duplicate signals
		shuttingDown = true;

		if (fs.existsSync(pidFile)) {
			try {
				fs.unlinkSync(pidFile);
			} catch {}
		}

		if (process.stdin.isTTY) {
			try {
				process.stdin.setRawMode(false);
				process.stdin.pause();
			} catch {}
		}

		console.log(); // Add a newline so it doesn't print on the same line as ^C
		logger.info("Gracefully shutting down. Please wait...");

		process.once("exit", (code) => {
			if (code === 0) {
				if (server) {
					logger.info(`Shutdown complete. Port ${server.port} is now free.`);
				} else {
					logger.info("Shutdown complete.");
				}
			}
		});

		if (server) {
			server.stop();
		}
		watcher.close();
		clearTimeout(timeout);
		setTimeout(() => process.exit(0), 3000).unref();
	};

	process.on("SIGINT", shutdown);
	process.on("SIGTERM", shutdown);

	while (port <= maxPort) {
		try {
			server = Bun.serve({
				port,
				fetch: fetchHandler,
				websocket: wsHandler,
			});

			if (isDetachedWorker) {
				fs.writeFileSync(
					pidFile,
					JSON.stringify({
						pid: process.pid,
						port: server.port,
						localUrl: getLocalUrl(),
						targetPath,
						startedAt: Date.now(),
					}),
				);
				process.stdout.write(
					`${JSON.stringify({
						ready: true,
						port: server.port,
						localUrl: getLocalUrl(),
						networkUrl: getNetworkUrl(),
						basePort,
					})}\n`,
				);
			} else {
				logger.serveBox(getLocalUrl(), getNetworkUrl(), basePort, port);
			}

			if (shouldOpen) {
				openBrowser(getLocalUrl());
			}

			if (process.stdin.isTTY && !isDetachedWorker) {
				readline.emitKeypressEvents(process.stdin);
				process.stdin.setRawMode(true);
				process.stdin.resume();

				process.stdin.on("keypress", (_str, key: readline.Key) => {
					if (key.ctrl && (key.name === "c" || key.name === "d")) {
						shutdown();
						return;
					}

					switch (key.name) {
						case "u":
							logger.serveBox(
								getLocalUrl(),
								getNetworkUrl(),
								basePort,
								server?.port ?? port,
							);
							break;
						case "o":
							logger.info(`Opening ${getLocalUrl()} in browser...`);
							openBrowser(getLocalUrl());
							break;
						case "c":
							console.clear();
							logger.serveBox(
								getLocalUrl(),
								getNetworkUrl(),
								basePort,
								server?.port ?? port,
							);
							break;

						case "q":
							shutdown();
							break;
						case "h":
							logger.info(
								"Dev shortcuts: [u] Show URL  [o] Open browser  [c] Clear console  [q] Quit",
							);
							break;
					}
				});
			}

			break;
		} catch (err: unknown) {
			if (
				err instanceof Error &&
				(err as Error & { code?: string }).code === "EADDRINUSE"
			) {
				logger.warn(`Port ${port} is in use, trying ${port + 1}...`);
				port++;
			} else {
				throw err;
			}
		}
	}

	if (!server) {
		logger.error(
			`Could not find an open port between ${basePort} and ${maxPort}.`,
		);
		process.exit(1);
	}
}
