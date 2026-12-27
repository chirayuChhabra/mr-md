export interface RunnerElement extends HTMLElement {
	__bk_cm_view?: unknown;
	__bk_binary_ready?: boolean;
	__bk_compiled_cache?: unknown;
	__bk_last_line_count?: number;
}

export interface RunnerTextAreaElement extends HTMLTextAreaElement {
	__bk_runner_wired?: boolean;
	__bk_autocomplete?: {
		handleInput: () => void;
		handleKeyDown: (e: KeyboardEvent) => boolean;
		close: () => void;
		isOpen: boolean;
	};
}

export function resolveClientAssetHref(file: string): string {
	if (typeof document === "undefined") return `assets/${file}`;
	const baseEl = document.querySelector<HTMLBaseElement>(
		"base[data-bk-course-root]",
	);
	const baseHref = baseEl?.getAttribute("href") || "";
	return `${baseHref}assets/${file}`;
}

export interface MrMdWindow extends Window {
	__bk_wired_once?: boolean;
}
