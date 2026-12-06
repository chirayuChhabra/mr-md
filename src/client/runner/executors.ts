import { WANDBOX_COMPILERS, WANDBOX_OPTIONS } from "./config.js";

export interface RunResult {
	success: boolean;
	duration: number;
	error?: string;
}

export type LogEntryCallback = (entry: { level: string; text: string }) => void;

interface SkulptGlobal {
	Sk?: {
		configure(opts: Record<string, unknown>): void;
		timeoutMsg?: () => string;
		builtinFiles?: { files: Record<string, string> };
		misceval: { asyncToPromise(fn: () => unknown): Promise<unknown> };
		importMainWithBody(
			name: string,
			dump: boolean,
			body: string,
			canSuspend: boolean,
		): unknown;
	};
}

let skulptPromise: Promise<void> | null = null;

function getSkulpt(): Promise<void> {
	const win =
		typeof window !== "undefined" ? (window as unknown as SkulptGlobal) : null;
	if (win?.Sk !== undefined) return Promise.resolve();
	if (skulptPromise) return skulptPromise;

	skulptPromise = (async () => {
		const loadScript = (src: string) =>
			new Promise<void>((res, rej) => {
				const s = document.createElement("script");
				s.src = src;
				s.onload = () => res();
				s.onerror = () => rej(new Error(`Failed to load script: ${src}`));
				document.head.appendChild(s);
			});

		await loadScript(
			"https://cdn.jsdelivr.net/npm/skulpt@1.2.0/dist/skulpt.min.js",
		);
		await loadScript(
			"https://cdn.jsdelivr.net/npm/skulpt@1.2.0/dist/skulpt-stdlib.js",
		);
	})().catch((e) => {
		skulptPromise = null;
		throw e;
	});

	return skulptPromise;
}

function formatCleanJsError(err: unknown): string {
	const errorObj = err as { message?: string; name?: string; stack?: string };
	const message = errorObj?.message || String(err);
	const name = errorObj?.name || "Error";
	const stack = errorObj?.stack || "";

	const lines = stack.split("\n");
	let lineSuffix = "";
	for (let i = 1; i < lines.length; i++) {
		const match =
			lines[i].match(/:(\d+):(\d+)\)?$/) || lines[i].match(/:(\d+):(\d+)/);
		if (match) {
			const rawLine = parseInt(match[1], 10);
			const userLine = Math.max(1, rawLine - 2);
			lineSuffix = ` on line ${userLine}`;
			break;
		}
	}
	return `${name}: ${message}${lineSuffix}`;
}

export function stripTypeScript(code: string): string {
	return code
		.replace(/interface\s+[A-Za-z0-9_<>,\s]+\{[\s\S]*?\}/g, "")
		.replace(/type\s+[A-Za-z0-9_<>,\s]+=\s*[\s\S]*?;/g, "")
		.replace(/:\s*([A-Za-z0-9_<>[\]]+|\{[^}]*\})(?=\s*[,=);])/g, "")
		.replace(/\s+as\s+[A-Za-z0-9_<>[\]]+/g, "")
		.replace(/([a-zA-Z0-9_$])<[A-Za-z0-9_,\s]+>(?=\()/g, "$1");
}

const JS_WORKER_CODE = `
self.onmessage = async function(e) {
  const { code } = e.data;
  function serialize(val) {
    if (val === null) return "null";
    if (val === undefined) return "undefined";
    if (typeof val === "string") return val;
    if (typeof val === "number" || typeof val === "boolean" || typeof val === "bigint") return String(val);
    if (typeof val === "function") return val.toString();
    if (val instanceof Error) return (val.name || "Error") + ": " + val.message;
    try { return JSON.stringify(val, null, 2); }
    catch (_err) { return Object.prototype.toString.call(val); }
  }
  const customConsole = {
    log: (...args) => self.postMessage({ type: "log", level: "info", text: args.map(serialize).join(" ") }),
    info: (...args) => self.postMessage({ type: "log", level: "info", text: args.map(serialize).join(" ") }),
    warn: (...args) => self.postMessage({ type: "log", level: "warn", text: args.map(serialize).join(" ") }),
    error: (...args) => self.postMessage({ type: "log", level: "error", text: args.map(serialize).join(" ") })
  };
  try {
    const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
    const fn = new AsyncFunction("console", code);
    const result = await fn(customConsole);
    if (result !== undefined) self.postMessage({ type: "return", text: serialize(result) });
    self.postMessage({ type: "done", success: true });
  } catch (err) {
    self.postMessage({ type: "error", name: err ? err.name : "Error", message: err ? err.message : String(err), stack: err ? err.stack : "" });
    self.postMessage({ type: "done", success: false });
  }
};
`;

export function runJavaScript(
	code: string,
	timeoutMs: number,
	onLog: LogEntryCallback,
	onRegisterAbort: (abortFn: () => void) => void,
): Promise<RunResult> {
	return new Promise((resolve) => {
		const startTime = performance.now();
		const blob = new Blob([JS_WORKER_CODE], {
			type: "application/javascript",
		});
		const workerUrl = URL.createObjectURL(blob);
		const worker = new Worker(workerUrl);

		let resolved = false;
		const cleanup = () => {
			if (!resolved) {
				resolved = true;
				worker.terminate();
				URL.revokeObjectURL(workerUrl);
			}
		};

		onRegisterAbort(() => {
			if (!resolved) {
				cleanup();
				const duration = Math.round(performance.now() - startTime);
				onLog({ level: "warn", text: "Execution stopped by user." });
				resolve({ success: false, duration, error: "Execution cancelled" });
			}
		});

		const timeoutId = setTimeout(() => {
			if (!resolved) {
				cleanup();
				const duration = Math.round(performance.now() - startTime);
				onLog({
					level: "error",
					text: `Execution timed out after ${timeoutMs}ms. Infinite loop detected?`,
				});
				resolve({ success: false, duration, error: "Execution timed out" });
			}
		}, timeoutMs);

		worker.onmessage = (e) => {
			const data = e.data;
			if (!data) return;
			if (data.type === "log") {
				onLog({ level: data.level, text: data.text });
			} else if (data.type === "return") {
				onLog({ level: "return", text: `=> ${data.text}` });
			} else if (data.type === "error") {
				onLog({ level: "error", text: formatCleanJsError(data) });
			} else if (data.type === "done") {
				clearTimeout(timeoutId);
				const duration = Math.round(performance.now() - startTime);
				cleanup();
				resolve({ success: data.success, duration });
			}
		};

		worker.onerror = (err) => {
			clearTimeout(timeoutId);
			const duration = Math.round(performance.now() - startTime);
			const message = err.message || "An unhandled script error occurred.";
			onLog({ level: "error", text: message });
			cleanup();
			resolve({ success: false, duration, error: message });
		};

		worker.postMessage({ code });
	});
}

export async function runPython(
	code: string,
	timeoutMs: number,
	onLog: LogEntryCallback,
	onRegisterAbort: (abortFn: () => void) => void,
): Promise<RunResult> {
	const safeTimeout =
		Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 3000;
	const startTime = performance.now();
	let isAborted = false;
	let rejectAbort: (() => void) | null = null;
	const abortPromise = new Promise<never>((_res, rej) => {
		rejectAbort = () => rej(new Error("Execution stopped by user."));
	});
	onRegisterAbort(() => {
		isAborted = true;
		rejectAbort?.();
	});

	try {
		await Promise.race([getSkulpt(), abortPromise]);
		if (isAborted) {
			const duration = Math.round(performance.now() - startTime);
			onLog({ level: "warn", text: "Execution stopped by user." });
			return { success: false, duration, error: "Execution cancelled" };
		}

		const sk = (window as unknown as SkulptGlobal).Sk;
		if (!sk) throw new Error("Python runtime failed to initialize.");

		let buffer = "";
		sk.configure({
			output: (str: string) => {
				buffer += str;
				if (str.endsWith("\n")) {
					onLog({ level: "info", text: buffer.replace(/\n$/, "") });
					buffer = "";
				}
			},
			read: (file: string) => {
				if (!sk.builtinFiles?.files[file]) {
					throw new Error(`File not found: '${file}'`);
				}
				return sk.builtinFiles.files[file];
			},
			yieldLimit: 100,
			execLimit: safeTimeout,
		});
		sk.timeoutMsg = () =>
			`Execution timed out after ${safeTimeout}ms. Infinite loop detected?`;

		await sk.misceval.asyncToPromise(() => {
			if (isAborted) throw new Error("Execution cancelled by user");
			return sk.importMainWithBody("<stdin>", false, code, true);
		});

		if (buffer.length > 0) onLog({ level: "info", text: buffer.trimEnd() });
		return {
			success: true,
			duration: Math.round(performance.now() - startTime),
		};
	} catch (err: unknown) {
		const duration = Math.round(performance.now() - startTime);
		const errorObj = err as { toString?: () => string };
		const rawError = errorObj?.toString ? errorObj.toString() : String(err);
		const errorText = isAborted ? "Execution stopped by user." : rawError;
		onLog({ level: isAborted ? "warn" : "error", text: errorText });
		return { success: false, duration, error: errorText };
	}
}

export async function runCompiled(
	lang: string,
	code: string,
	stdin: string,
	timeoutMs: number,
	onLog: LogEntryCallback,
	onRegisterAbort: (abortFn: () => void) => void,
): Promise<RunResult> {
	const startTime = performance.now();
	const langKey = lang.toLowerCase();
	const compiler = WANDBOX_COMPILERS[langKey] || "gcc-head";
	const options = WANDBOX_OPTIONS[langKey] || "";
	const controller = new AbortController();

	let abortedByUser = false;
	let timedOut = false;

	onRegisterAbort(() => {
		abortedByUser = true;
		controller.abort();
	});

	const safeTimeout =
		Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 3000;
	const timeoutLimit = Math.max(safeTimeout, 35000);
	const timeoutId = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, timeoutLimit);

	try {
		onLog({
			level: "status",
			text: `Compiling and running ${lang.toUpperCase()} via ${compiler}...`,
		});

		const requestBody: Record<string, string> = {
			compiler,
			code,
			stdin: stdin || "",
		};
		if (options) requestBody.options = options;

		const response = await fetch("https://wandbox.org/api/compile.json", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			signal: controller.signal,
			body: JSON.stringify(requestBody),
		});
		clearTimeout(timeoutId);

		if (!response.ok) {
			throw new Error(`Compilation server returned HTTP ${response.status}`);
		}

		const data = (await response.json()) as {
			status?: string;
			compiler_error?: string;
			program_output?: string;
			program_error?: string;
		};
		const duration = Math.round(performance.now() - startTime);

		if (data.compiler_error?.trim()) {
			onLog({ level: "error", text: data.compiler_error.trim() });
			if (data.status !== "0") {
				return { success: false, duration, error: "Compilation failed" };
			}
		}
		if (data.program_output?.trimEnd()) {
			onLog({ level: "info", text: data.program_output.trimEnd() });
		}
		if (data.program_error?.trimEnd()) {
			onLog({ level: "warn", text: data.program_error.trimEnd() });
		}
		return { success: data.status === "0", duration };
	} catch (err: unknown) {
		clearTimeout(timeoutId);
		const duration = Math.round(performance.now() - startTime);
		if (abortedByUser) {
			onLog({ level: "warn", text: "Execution stopped by user." });
			return { success: false, duration, error: "Execution cancelled" };
		}
		if (timedOut) {
			onLog({
				level: "error",
				text: `Compilation timed out after ${Math.round(timeoutLimit / 1000)}s. Remote compiler may be under heavy load. Please try again.`,
			});
			return { success: false, duration, error: "Compilation timed out" };
		}
		const msg = err instanceof Error ? err.message : String(err);
		onLog({
			level: "error",
			text: `Network error: ${msg}\nPlease check your internet connection.`,
		});
		return { success: false, duration, error: msg };
	}
}
