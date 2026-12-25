import type {
	CodeRunnerRemoteInput,
	CodeRunnerRequest,
	CodeRunnerResponse,
	ResolvedCodeRunnerRemote,
	ResultPath,
} from "./schema.js";

const WANDBOX_URL = "https://wandbox.org/api/compile.json";

const WANDBOX_COMPILERS: Record<
	string,
	{ compiler: string; options?: string }
> = {
	cpp: { compiler: "gcc-head", options: "c++23,warning" },
	"c++": { compiler: "gcc-head", options: "c++23,warning" },
	c: { compiler: "gcc-head-c", options: "warning" },
	rust: { compiler: "rust-head" },
	rs: { compiler: "rust-head" },
	go: { compiler: "go-head" },
	golang: { compiler: "go-head" },
	java: { compiler: "openjdk-head" },
	csharp: { compiler: "mono-head" },
	cs: { compiler: "mono-head" },
	"c#": { compiler: "mono-head" },
	ruby: { compiler: "ruby-head" },
	rb: { compiler: "ruby-head" },
	bash: { compiler: "bash" },
	sh: { compiler: "bash" },
	shell: { compiler: "bash" },
	php: { compiler: "php-head" },
	lua: { compiler: "lua-5.4.6" },
	perl: { compiler: "perl-head" },
	haskell: { compiler: "ghc-head" },
	hs: { compiler: "ghc-head" },
	swift: { compiler: "swift-head" },
	zig: { compiler: "zig-head" },
};

export function resolveRemoteConfig(
	remote?: CodeRunnerRemoteInput,
): ResolvedCodeRunnerRemote | undefined {
	if (!remote) return undefined;
	if (remote === "wandbox") {
		return {
			preset: "wandbox",
			url: WANDBOX_URL,
			result: {
				stdout: "program_output",
				stderr: ["compiler_error", "program_error"],
				exitCode: "status",
			},
		};
	}
	if (typeof remote === "string") {
		return { url: remote };
	}
	return remote;
}

function applyBodyTemplate(
	value: unknown,
	vars: CodeRunnerRequest,
): unknown {
	if (typeof value === "string") {
		return value
			.replace(/\{\{language\}\}/g, vars.language)
			.replace(/\{\{code\}\}/g, vars.code)
			.replace(/\{\{stdin\}\}/g, vars.stdin);
	}
	if (Array.isArray(value)) {
		return value.map((item) => applyBodyTemplate(item, vars));
	}
	if (value && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) {
			out[k] = applyBodyTemplate(v, vars);
		}
		return out;
	}
	return value;
}

export function buildRemotePayload(
	remote: ResolvedCodeRunnerRemote,
	request: CodeRunnerRequest,
): Record<string, unknown> {
	const lang = request.language.toLowerCase();
	if (remote.preset === "wandbox") {
		const target = WANDBOX_COMPILERS[lang];
		if (!target) {
			throw new Error(
				`Wandbox preset does not have a default compiler for "${request.language}".`,
			);
		}
		return {
			compiler: target.compiler,
			...(target.options ? { options: target.options } : {}),
			code: request.code,
			stdin: request.stdin,
		};
	}

	const template = remote.body ?? {
		language: "{{language}}",
		code: "{{code}}",
		stdin: "{{stdin}}",
	};
	return applyBodyTemplate(template, {
		language: lang,
		code: request.code,
		stdin: request.stdin,
	}) as Record<string, unknown>;
}

function readSinglePath(obj: unknown, path: string): unknown {
	if (!path || obj == null || typeof obj !== "object") return undefined;
	let current: unknown = obj;
	for (const part of path.split(".")) {
		if (current == null || typeof current !== "object") return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

function readTextPath(obj: unknown, path: ResultPath): string {
	const paths = Array.isArray(path) ? path : [path];
	const parts: string[] = [];
	for (const p of paths) {
		const val = readSinglePath(obj, p);
		if (typeof val === "string" && val.length > 0) {
			parts.push(val);
		}
	}
	return parts.join("\n");
}

export function parseRemoteResponse(
	remote: ResolvedCodeRunnerRemote,
	data: unknown,
): CodeRunnerResponse {
	const map = remote.result ?? {};
	const stdout = readTextPath(data, map.stdout ?? "stdout");
	const stderr = readTextPath(data, map.stderr ?? "stderr");
	const rawExitCode = readSinglePath(data, map.exitCode ?? "exitCode");
	const exitCode =
		rawExitCode === undefined || rawExitCode === null
			? 0
			: Number(rawExitCode);

	return { stdout, stderr, exitCode };
}
