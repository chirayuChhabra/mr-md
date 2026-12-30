import { createRequire } from "module";

const require = createRequire(import.meta.url);

import { spawn } from "node:child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as readline from "readline";
import { logger } from "./logger.js";
import { getOriginalCwd, openBrowser } from "./utils.js";

interface BunServer {
	port: number;
	stop: (closeActiveConnections?: boolean) => void;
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
const SANDBOXED_ASSET_REGEX = /\.(svg|svgz|xml|xhtml|xsl|xslt)$/i;

function isLoopbackAddress(hostname: string): boolean {
	const clean = hostname
		.trim()
		.toLowerCase()
		.replace(/^\[|\]$/g, "");
	return clean === "localhost" || clean === "127.0.0.1" || clean === "::1";
}

function isAllowedLoopbackHostHeader(hostHeader: string | null): boolean {
	if (!hostHeader) return true;
	// Parse host[:port] using URL so IPv6 bracketed hosts ([::1]:3000) work cleanly.
	try {
		const parsed = new URL(`http://${hostHeader}`);
		return isLoopbackAddress(parsed.hostname);
	} catch {
		return false;
	}
}

function isAllowedLoopbackOriginHeader(originHeader: string | null): boolean {
	if (!originHeader) return true;
	try {
		const parsed = new URL(originHeader);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
			return false;
		}
		return isLoopbackAddress(parsed.hostname);
	} catch {
		return false;
	}
}

export async function runDev(args: string[]) {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(
			"Usage: mr-md dev [file-or-directory] [options]\n\nOptions:\n  --open          Open the dev server URL in your browser\n  --host          Bind to 0.0.0.0 for LAN access\n  -d, --detach    Run the dev server in the background\n  -v, --verbose   Log static asset HTTP requests\n  -h, --help      Show this help message",
		);
		process.exit(0);
	}
	const { initHighlighter } = require("../renderer/markdown/math.js");
	await initHighlighter();
	process.env.NODE_ENV = "development";
	const isVerbose = args.includes("--verbose") || args.includes("-v");
	const shouldOpen = args.includes("--open");
	const allowHost = args.includes("--host");
	const devHostname = process.env.HOST || (allowHost ? "0.0.0.0" : "127.0.0.1");
	const isDetached = args.includes("-d") || args.includes("--detach");
	const isDetachedWorker = process.env.__MR_MD_DETACHED_WORKER === "1";
	const target = args.find((arg) => !arg.startsWith("-")) ?? ".";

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
			const { loadMrmdConfig } = require("../config.js");
			const { discoverLessons } = require("../compiler.js");
			const config = loadMrmdConfig(targetPath);
			const files = discoverLessons(targetPath, config);
			if (!files.length) {
				throw new Error(`No Markdown lessons found in ${targetPath}`);
			}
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
				if (Number.isInteger(pid) && pid > 0) {
					try {
						process.kill(pid, 0);
						alive = true;
					} catch {}
				}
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
		let settled = false;
		const startupTimer = setTimeout(() => {
			if (settled) return;
			settled = true;
			try {
				worker.kill("SIGTERM");
			} catch {}
			logger.error("Timed out waiting for background dev server to start.");
			process.exit(1);
		}, 15000);
		startupTimer.unref();

		worker.stdout?.on("data", (chunk: Buffer) => {
			stdoutBuffer += chunk.toString();
			if (stdoutBuffer.includes("\n")) {
				try {
					const line = stdoutBuffer.trim().split("\n")[0];
					const info = JSON.parse(line);
					if (info.ready && !settled) {
						settled = true;
						clearTimeout(startupTimer);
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
						process.exit(0);
					}
				} catch {}
			}
		});

		worker.on("error", (err) => {
			if (settled) return;
			settled = true;
			clearTimeout(startupTimer);
			logger.error(`Failed to start detached dev server: ${err.message}`);
			process.exit(1);
		});

		worker.on("exit", (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(startupTimer);
			logger.error(
				`Detached dev server exited unexpectedly with code ${code ?? 1}.`,
			);
			process.exit(code && code !== 0 ? code : 1);
		});

		return;
	}

	let logStream: fs.WriteStream | undefined;
	if (isDetachedWorker) {
		if (!fs.existsSync(outDir)) {
			fs.mkdirSync(outDir, { recursive: true });
		}
		const logPath = path.resolve(outDir, "dev.log");
		logStream = fs.createWriteStream(logPath, { flags: "w" });
		const writeLog = (...msgs: unknown[]) => {
			const text = msgs
				.map((m) => (typeof m === "string" ? m : JSON.stringify(m)))
				.join(" ");
			logStream?.write(`${text}\n`);
		};
		console.log = writeLog;
		console.error = writeLog;
	}

	const displayPath =
		path.relative(process.cwd(), targetPath) || path.basename(targetPath);
	logger.dev(`Preparing dev server for: ${displayPath}`);

	let server: BunServer | undefined;
	let singleFileSlug = "";
	let previousFileSlug = "";
	const projectRoot = isDirectory ? targetPath : contentBase;
	type ExtRoute = {
		prefix: string;
		handler: (req: Request) => Response | Promise<Response>;
	};
	type ExtCleanup = () => void | Promise<void>;
	let extRoutes: ExtRoute[] = [];
	let extCleanups: ExtCleanup[] = [];

	const runExtCleanups = async () => {
		const pending = extCleanups;
		extCleanups = [];
		for (const cleanup of pending) {
			try {
				await cleanup();
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : String(err);
				logger.warn(`Extension server cleanup failed: ${msg}`);
			}
		}
	};

	const configureExtensionRoutes = async (
		registry: import("../extensions/registry.js").ExtensionRegistry,
		root: string,
	): Promise<{ routes: ExtRoute[]; cleanups: ExtCleanup[] }> => {
		const routes: ExtRoute[] = [];
		const cleanups: ExtCleanup[] = [];
		try {
			await registry.configureServer({
				projectRoot: root,
				use(
					prefix: string,
					handler: (req: Request) => Response | Promise<Response>,
				) {
					const {
						normalizeExtensionRoutePrefix,
					} = require("../extensions/security.js");
					const normalized = normalizeExtensionRoutePrefix(prefix);
					routes.push({ prefix: normalized, handler });
				},
				onClose(cleanup: ExtCleanup) {
					cleanups.push(cleanup);
				},
				hot: {
					send(event: string, payload?: unknown) {
						server?.publish(
							"livereload",
							`hot:${JSON.stringify({ event, payload })}`,
						);
					},
				},
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : String(err);
			logger.warn(`Extension server setup failed: ${msg}`);
			for (const cleanup of cleanups) {
				try {
					await cleanup();
				} catch (cleanupErr: unknown) {
					const cleanupMsg =
						cleanupErr instanceof Error
							? cleanupErr.message
							: String(cleanupErr);
					logger.warn(`Extension server cleanup failed: ${cleanupMsg}`);
				}
			}
			return { routes: [], cleanups: [] };
		}
		routes.sort((a, b) => b.prefix.length - a.prefix.length);
		return { routes, cleanups };
	};

	const extraWatchers = new Map<string, fs.FSWatcher>();
	let lastBuildError: string | null = null;
	let shuttingDown = false;
	let syncExtensionWatchers: (
		registry: import("../extensions/registry.js").ExtensionRegistry,
	) => void = () => {};

	const runRebuild = async (
		opts: { reloadPage?: boolean; clearCache?: boolean } = {},
	) => {
		const reloadPage = Boolean(opts.reloadPage);
		const clearCache = Boolean(opts.clearCache) || reloadPage;
		logger.startSpinner("Rebuilding...");
		try {
			const { loadMrmdConfig } = require("../config.js");
			const { sharedExtensionBuildCache } = require("../extensions/cache.js");
			const { loadExtensionRegistry } = require("../extensions/loader.js");
			const { defaultExtensions } = require("../stdlib/index.js");
			const { buildFileAsync, buildProjectAsync } = require("../compiler.js");

			if (clearCache) {
				sharedExtensionBuildCache.clear();
			}

			const registry = await loadExtensionRegistry({
				projectRoot,
				config: loadMrmdConfig(projectRoot),
				builtins: defaultExtensions,
				bustCache: true,
				buildCache: sharedExtensionBuildCache,
			});

			if (isDirectory) {
				await buildProjectAsync(targetPath, {
					outDir,
					extensionRegistry: registry,
					isDev: true,
				});
			} else {
				const result = await buildFileAsync(filePath, {
					outDir,
					extensionRegistry: registry,
					isDev: true,
				});
				if (result.slug) {
					if (previousFileSlug && previousFileSlug !== result.slug) {
						const staleFile = path.join(outDir, `${previousFileSlug}.html`);
						if (fs.existsSync(staleFile)) fs.unlinkSync(staleFile);
					}
					singleFileSlug = result.slug;
				}
			}
			// Clean up previous server routes/resources before configuring the new instance
			// so port-binding or lock-holding extensions do not collide with themselves.
			extRoutes = [];
			await runExtCleanups();
			if (shuttingDown) return;
			const configured = await configureExtensionRoutes(registry, projectRoot);
			if (shuttingDown) {
				for (const cleanup of configured.cleanups) {
					try {
						await cleanup();
					} catch {}
				}
				return;
			}
			extRoutes = configured.routes;
			extCleanups = configured.cleanups;
			syncExtensionWatchers(registry);
			lastBuildError = null;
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
			lastBuildError = msg;
			logger.error(msg);
			server?.publish("livereload", `error:${msg}`);
		}
	};

	let rebuildInFlight: Promise<void> | null = null;
	let pendingRebuildOpts: { reloadPage: boolean; clearCache: boolean } | null =
		null;
	const rebuild = (
		opts: { reloadPage?: boolean; clearCache?: boolean } = {},
	): Promise<void> => {
		const nextOpts = {
			reloadPage: Boolean(opts.reloadPage),
			clearCache: Boolean(opts.clearCache) || Boolean(opts.reloadPage),
		};
		if (rebuildInFlight) {
			pendingRebuildOpts = {
				reloadPage:
					Boolean(pendingRebuildOpts?.reloadPage) || nextOpts.reloadPage,
				clearCache:
					Boolean(pendingRebuildOpts?.clearCache) || nextOpts.clearCache,
			};
			return rebuildInFlight;
		}
		rebuildInFlight = (async () => {
			let currentOpts: { reloadPage: boolean; clearCache: boolean } | null =
				nextOpts;
			while (currentOpts !== null && !shuttingDown) {
				const arg = currentOpts;
				pendingRebuildOpts = null;
				await runRebuild(arg);
				currentOpts = pendingRebuildOpts;
			}
		})().finally(() => {
			rebuildInFlight = null;
		});
		return rebuildInFlight;
	};

	let timeout: NodeJS.Timeout;
	let debouncedReloadPage = false;
	let debouncedClearCache = false;
	const watchRoot = fs.realpathSync(contentBase);
	const watchOutput = path.join(watchRoot, "out");
	const scheduleRebuild = (
		filename: string,
		shouldReload: boolean,
		shouldClearCache: boolean,
	) => {
		debouncedReloadPage = debouncedReloadPage || shouldReload;
		debouncedClearCache =
			debouncedClearCache || shouldClearCache || shouldReload;
		clearTimeout(timeout);
		timeout = setTimeout(() => {
			const fullReload = debouncedReloadPage;
			const clearCache = debouncedClearCache;
			debouncedReloadPage = false;
			debouncedClearCache = false;
			logger.watch(`File changed: ${filename}`);
			void rebuild({ reloadPage: fullReload, clearCache });
		}, 200);
	};

	const isExtAssetFile = (filename: string) =>
		/\.(md|mdx|[cm]?[jt]sx?|py|json|yaml|yml|toml|txt|wasm|css|png|jpg|jpeg|gif|svg|webp|ico)$/i.test(
			filename,
		);

	const shouldIgnoreWatchedPath = (baseDir: string, changedPath: string) => {
		const relativeToBase = path.relative(baseDir, changedPath);
		const segments = relativeToBase.split(path.sep);
		return (
			segments.includes("out") ||
			segments.includes("node_modules") ||
			segments.includes(".git")
		);
	};

	syncExtensionWatchers = (registry) => {
		const desired = new Set<string>();
		for (const { baseDir } of registry.getLoaded()) {
			if (!baseDir) continue;
			if (baseDir.includes(`${path.sep}node_modules${path.sep}`)) continue;
			const realBase = fs.existsSync(baseDir)
				? fs.realpathSync(baseDir)
				: baseDir;
			const relToRoot = path.relative(watchRoot, realBase);
			const insideRoot =
				relToRoot === "" ||
				(relToRoot !== ".." &&
					!relToRoot.startsWith(`..${path.sep}`) &&
					!path.isAbsolute(relToRoot));
			if (!insideRoot) desired.add(realBase);
		}
		for (const [dir, w] of extraWatchers.entries()) {
			if (!desired.has(dir)) {
				w.close();
				extraWatchers.delete(dir);
			}
		}
		for (const dir of desired) {
			if (extraWatchers.has(dir)) continue;
			try {
				const w = fs.watch(dir, { recursive: true }, (_eventType, filename) => {
					if (!filename || !isExtAssetFile(filename)) return;
					if (shouldIgnoreWatchedPath(dir, path.resolve(dir, filename))) return;
					const shouldReload = /\.(?:[cm]?[jt]sx?|json)$/.test(filename);
					const shouldClearCache = !/\.(?:md|mdx)$/i.test(filename);
					scheduleRebuild(filename, shouldReload, shouldClearCache);
				});
				extraWatchers.set(dir, w);
			} catch {
				// Ignore unreadable external extension directories
			}
		}
	};

	await rebuild();

	const watcher = fs.watch(
		watchRoot,
		{ recursive: true },
		(_eventType, filename) => {
			if (!filename || !isExtAssetFile(filename)) {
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

			const shouldReload =
				relativeToRoot === "mrmd.config.json" ||
				relativeToRoot === "package.json" ||
				/\.(?:[cm]?[jt]sx?)$/.test(relativeToRoot);
			const shouldClearCache = !/\.(?:md|mdx)$/i.test(relativeToRoot);
			scheduleRebuild(filename, shouldReload, shouldClearCache);
		},
	);
	logger.watch(
		`Watching ${path.relative(process.cwd(), contentBase) || path.basename(contentBase)} for changes...`,
	);

	const parsedEnvPort = process.env.PORT
		? Number.parseInt(process.env.PORT, 10)
		: 3000;
	const basePort =
		Number.isInteger(parsedEnvPort) && parsedEnvPort >= 0
			? parsedEnvPort
			: 3000;
	let port = basePort;
	const maxPort = basePort + 10;

	const isLoopbackHost = isLoopbackAddress(devHostname);

	const fetchHandler = async (req: Request, srv: BunServer) => {
		const start = Date.now();
		const clientIp = srv.requestIP(req)?.address || "::1";
		if (
			isLoopbackHost &&
			!isAllowedLoopbackHostHeader(req.headers.get("host"))
		) {
			return new Response("Forbidden", { status: 403 });
		}
		const url = new URL(req.url);
		const method = req.method;
		let decodedPath: string;
		try {
			decodedPath = decodeURIComponent(url.pathname);
		} catch {
			return new Response("Bad Request", { status: 400 });
		}
		if (
			decodedPath.includes("\0") ||
			decodedPath.includes("\\") ||
			decodedPath.split("/").some((seg) => seg === "..")
		) {
			return new Response("Bad Request", { status: 400 });
		}

		const matchedExtRoute = extRoutes.find(
			(route) =>
				route.prefix === "/" ||
				decodedPath === route.prefix ||
				decodedPath.startsWith(`${route.prefix}/`),
		);
		let isUpgrade = false;
		if (!matchedExtRoute) {
			const isWsRequest =
				req.headers.get("upgrade")?.toLowerCase() === "websocket";
			if (
				isWsRequest &&
				isLoopbackHost &&
				!isAllowedLoopbackOriginHeader(req.headers.get("origin"))
			) {
				return new Response("Forbidden", { status: 403 });
			}
			isUpgrade = srv.upgrade(req);
		}

		const handle = async () => {
			if (isUpgrade) return null;

			if (matchedExtRoute) {
				try {
					return await matchedExtRoute.handler(req);
				} catch (err: unknown) {
					const msg = err instanceof Error ? err.message : String(err);
					logger.error(
						`Extension route error (${matchedExtRoute.prefix}): ${msg}`,
					);
					return new Response(`Extension route error: ${msg}`, {
						status: 500,
					});
				}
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

			const pathSegments = decodedPath.split("/").filter(Boolean);
			if (
				pathSegments.some((seg) => seg.startsWith(".")) ||
				(pathSegments.length === 1 && pathSegments[0] === "dev.log")
			) {
				return new Response("Not found", { status: 404 });
			}

			let outFilePath = path.resolve(outDir, `.${decodedPath}`);
			if (decodedPath.endsWith("/")) {
				outFilePath = path.join(outFilePath, "index.html");
			}

			const normalizedOutDir = outDir.endsWith(path.sep)
				? outDir
				: outDir + path.sep;
			if (!outFilePath.startsWith(normalizedOutDir) && outFilePath !== outDir) {
				return new Response("Forbidden", { status: 403 });
			}

			if (!fs.existsSync(outFilePath) && fs.existsSync(`${outFilePath}.html`)) {
				outFilePath += ".html";
			}

			if (fs.existsSync(outFilePath) && fs.statSync(outFilePath).isFile()) {
				const realOutDir = fs.realpathSync(outDir);
				const realOutFile = fs.realpathSync(outFilePath);
				const realRel = path.relative(realOutDir, realOutFile);
				if (
					realRel === ".." ||
					realRel.startsWith(`..${path.sep}`) ||
					path.isAbsolute(realRel)
				) {
					return new Response("Forbidden", { status: 403 });
				}
				if (outFilePath.endsWith(".html")) {
					const file = Bun.file(outFilePath);
					let text = await file.text();

					const script = `<script>
						(function() {
							const wsProtocol = location.protocol === "https:" ? "wss" : "ws";
							let reloadVersion = 0;
							let retryMs = 300;
							function showDevError(msg) {
								console.error("Build Error:", msg);
								let overlay = document.getElementById("bk-dev-error");
								if (!overlay) {
									overlay = document.createElement("div");
									overlay.id = "bk-dev-error";
									overlay.setAttribute("role", "alertdialog");
									overlay.style.cssText = "position:fixed;inset:0;background:rgba(12,12,14,0.92);color:#ff6b6b;padding:2rem;z-index:99999;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;backdrop-filter:blur(4px);";
									const bar = document.createElement("div");
									bar.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;padding-bottom:0.75rem;border-bottom:1px solid rgba(255,107,107,0.3);";
									const title = document.createElement("strong");
									title.textContent = "Mr. Markdown Build Error";
									const close = document.createElement("button");
									close.type = "button";
									close.textContent = "Dismiss (Esc)";
									close.style.cssText = "background:transparent;color:#fff;border:1px solid rgba(255,255,255,0.28);border-radius:6px;padding:4px 10px;cursor:pointer;font:inherit;font-size:12px;";
									const onEsc = (ev) => {
										if (!overlay.isConnected) {
											document.removeEventListener("keydown", onEsc);
											return;
										}
										if (ev.key === "Escape") {
											dismiss();
										}
									};
									const dismiss = () => {
										overlay.remove();
										document.removeEventListener("keydown", onEsc);
									};
									close.onclick = dismiss;
									bar.append(title, close);
									const pre = document.createElement("pre");
									pre.className = "bk-dev-error-body";
									pre.style.cssText = "margin:0;white-space:pre-wrap;line-height:1.5;";
									overlay.append(bar, pre);
									document.body.appendChild(overlay);
									document.addEventListener("keydown", onEsc);
								}
								const body = overlay.querySelector(".bk-dev-error-body");
								if (body) body.textContent = msg;
							}
							function connect() {
								const ws = new WebSocket(\`\${wsProtocol}://\${location.host}/\`);
								ws.onopen = () => { retryMs = 300; };
								ws.onclose = () => {
									setTimeout(connect, retryMs);
									retryMs = Math.min(retryMs * 1.8, 5000);
								};
								ws.onmessage = async (e) => {
									if (typeof e.data !== "string") return;
									if (e.data.startsWith("hot:")) {
										try {
											const detail = JSON.parse(e.data.slice(4));
											window.dispatchEvent(new CustomEvent("mrmd:hot", { detail }));
										} catch (err) {
											console.error("Invalid HMR message:", err);
										}
										return;
									}
									if (e.data.startsWith("error:")) {
										showDevError(e.data.slice(6));
										return;
									}
									const version = ++reloadVersion;
									if (e.data.startsWith("redirect:")) {
										window.location.href = e.data.slice(9);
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
									}
								};
							}
							connect();
						})();
					</script>`;

					const lastBodyIndex = text.toLowerCase().lastIndexOf("</body>");
					if (lastBodyIndex !== -1) {
						text =
							text.slice(0, lastBodyIndex) + script + text.slice(lastBodyIndex);
					} else {
						text += script;
					}
					return new Response(text, {
						headers: {
							"Content-Type": "text/html",
							"Cache-Control": "no-store",
							"X-Content-Type-Options": "nosniff",
						},
					});
				}
				const staticHeaders: Record<string, string> = {
					"Cache-Control": url.searchParams.has("v")
						? "public, max-age=31536000, immutable"
						: "no-cache",
					"X-Content-Type-Options": "nosniff",
				};
				if (SANDBOXED_ASSET_REGEX.test(outFilePath)) {
					staticHeaders["Content-Security-Policy"] = "sandbox";
				}
				return new Response(Bun.file(outFilePath), {
					headers: staticHeaders,
				});
			}

			if (
				lastBuildError &&
				(decodedPath === "/" || decodedPath.endsWith(".html"))
			) {
				const safeErr = lastBuildError
					.replace(/&/g, "&amp;")
					.replace(/</g, "&lt;")
					.replace(/>/g, "&gt;");
				return new Response(
					`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Build Error</title></head><body style="margin:0;background:#0c0c0e;color:#ff6b6b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:2rem;"><h1 style="font-size:16px;margin-top:0;">Mr. Markdown Build Error</h1><pre style="white-space:pre-wrap;">${safeErr}</pre><script>const p=location.protocol==="https:"?"wss":"ws";const ws=new WebSocket(p+"://"+location.host+"/");ws.onmessage=(e)=>{if(e.data==="reload"||e.data==="reload-config")location.reload();};</script></body></html>`,
					{
						status: 500,
						headers: {
							"Content-Type": "text/html",
							"Cache-Control": "no-store",
						},
					},
				);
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
		open(ws: {
			subscribe: (topic: string) => void;
			send: (msg: string) => void;
		}) {
			ws.subscribe("livereload");
			if (lastBuildError) {
				ws.send(`error:${lastBuildError}`);
			}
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
		!isLoopbackHost && networkHost
			? `http://${networkHost}:${server?.port ?? port}${getUrlSuffix()}`
			: null;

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
			server.stop(true);
		}
		watcher.close();
		for (const w of extraWatchers.values()) w.close();
		extraWatchers.clear();
		clearTimeout(timeout);
		const exitTimer = setTimeout(() => process.exit(0), 3000);
		exitTimer.unref();
		const waitRebuild = rebuildInFlight
			? rebuildInFlight.catch(() => {})
			: Promise.resolve();
		void waitRebuild
			.then(() => runExtCleanups())
			.finally(() => {
				clearTimeout(exitTimer);
				if (logStream) {
					logStream.end(() => process.exit(0));
				} else {
					process.exit(0);
				}
			});
	};

	process.on("SIGINT", shutdown);
	process.on("SIGTERM", shutdown);

	while (port <= maxPort) {
		try {
			server = Bun.serve({
				port,
				hostname: devHostname,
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
				logger.serveBox(getLocalUrl(), getNetworkUrl(), basePort, server.port);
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
				watcher.close();
				for (const w of extraWatchers.values()) w.close();
				extraWatchers.clear();
				await runExtCleanups();
				logStream?.end();
				throw err;
			}
		}
	}

	if (!server) {
		watcher.close();
		for (const w of extraWatchers.values()) w.close();
		extraWatchers.clear();
		await runExtCleanups();
		logStream?.end();
		logger.error(
			`Could not find an open port between ${basePort} and ${maxPort}.`,
		);
		process.exit(1);
	}
}
