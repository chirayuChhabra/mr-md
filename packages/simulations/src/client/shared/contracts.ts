export interface SimulationFigureElement extends HTMLElement {
	__bkCurrentProps?: Record<string, unknown>;
}

export interface MrMdWindow extends Window {
	__bk_wired_once?: boolean;
	__bk_sims_ext_wired?: boolean;
	__bkActiveWorldFigure?: HTMLElement | null;
	__bk_world_wired?: boolean;
	__bk_world_resize_wired?: boolean;
	__bk_telemetry_wired?: boolean;
	__bk_steps_wired?: boolean;
	__bk_workspace_wired?: boolean;
	__measurementRuntime?: unknown;
	bkTelemetry?: (data: Record<string, unknown>) => void;
	MrMarkdown?: {
		registerExtension?: (
			name: string,
			lifecycle: {
				beforeSwap?: (
					nextDocument: Document,
					reason: "navigation" | "reload",
				) => void | Promise<void>;
			},
		) => void;
		history?: {
			openTransient: (view: {
				kind: "lab" | "world";
				close: (reason: "back" | "navigation") => void;
			}) => void;
			dismissTransient: (kind: "lab" | "world") => void;
			forgetTransient: (kind: "lab" | "world") => void;
		};
	};
}
