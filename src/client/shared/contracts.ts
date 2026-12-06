export interface SimulationFigureElement extends HTMLElement {
	__bkCurrentProps?: Record<string, unknown>;
}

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
	__bkActiveWorldFigure?: HTMLElement | null;
	__bk_world_wired?: boolean;
	__bk_world_resize_wired?: boolean;
	__bk_telemetry_wired?: boolean;
	__bk_steps_wired?: boolean;
	__bk_workspace_wired?: boolean;
	__measurementRuntime?: unknown;
	bkTelemetry?: (data: Record<string, unknown>) => void;
}
