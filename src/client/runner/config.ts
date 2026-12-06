import type {
	RunnerElement,
	RunnerTextAreaElement,
} from "../shared/contracts.js";

export type RunnerEl = RunnerElement & {
	__bk_exec_start?: number;
	__bk_autorun_done?: boolean;
	__bk_cm_view?: {
		state: { doc: { toString(): string; length: number } };
		dispatch(spec: {
			changes: { from: number; to: number; insert: string };
		}): void;
		requestMeasure(): void;
		destroy?: () => void;
	};
	__bk_compiled_cache?: {
		success: boolean;
		duration: number;
		entries: Array<{ level: string; text: string }>;
	};
};

export type RunnerTextAreaEl = RunnerTextAreaElement;

export const WANDBOX_COMPILERS: Record<string, string> = {
	cpp: "gcc-head",
	"c++": "gcc-head",
	c: "gcc-head-c",
	rust: "rust-1.82.0",
	rs: "rust-1.82.0",
	go: "go-head",
	golang: "go-head",
	java: "openjdk-head",
	csharp: "dotnetcore-head",
	cs: "dotnetcore-head",
	"c#": "dotnetcore-head",
	bash: "bash",
	sh: "bash",
	shell: "bash",
	zsh: "bash",
	ruby: "ruby-head",
	rb: "ruby-head",
	php: "php-head",
	lua: "lua-5.4.0",
	zig: "zig-head",
	swift: "swift-head",
	r: "r-head",
	haskell: "ghc-head",
	hs: "ghc-head",
	perl: "perl-head",
};

export const WANDBOX_OPTIONS: Record<string, string> = {
	cpp: "c++23,warning",
	"c++": "c++23,warning",
	c: "c11,warning",
};

export const COMMENT_TOKENS: Record<string, string> = {
	javascript: "//",
	js: "//",
	typescript: "//",
	ts: "//",
	mjs: "//",
	node: "//",
	c: "//",
	cpp: "//",
	"c++": "//",
	csharp: "//",
	cs: "//",
	"c#": "//",
	java: "//",
	rust: "//",
	rs: "//",
	go: "//",
	golang: "//",
	swift: "//",
	zig: "//",
	php: "//",
	python: "#",
	py: "#",
	py3: "#",
	python3: "#",
	bash: "#",
	sh: "#",
	shell: "#",
	zsh: "#",
	ruby: "#",
	rb: "#",
	perl: "#",
	r: "#",
	sql: "--",
	lua: "--",
};

export interface ActiveExecution {
	abort: () => void;
}

export const activeExecutions = new WeakMap<HTMLElement, ActiveExecution>();
