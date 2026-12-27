export type TransientKind = "lab" | "world";
export type CloseReason = "back" | "navigation";

export interface TransientView {
	kind: TransientKind;
	close: (reason: CloseReason) => void;
}

export interface HistoryAdapter {
	openTransient(view: TransientView): void;
	dismissTransient(kind: TransientKind): void;
	forgetTransient(kind: TransientKind): void;
}

const noopHistory: HistoryAdapter = {
	openTransient() {},
	dismissTransient() {},
	forgetTransient() {},
};

export function lessonHistory(win?: Window): HistoryAdapter {
	const scope = win ?? (typeof window !== "undefined" ? window : undefined);
	const coreHistory = (
		scope as { MrMarkdown?: { history?: HistoryAdapter } } | undefined
	)?.MrMarkdown?.history;
	if (
		coreHistory &&
		typeof coreHistory.openTransient === "function" &&
		typeof coreHistory.dismissTransient === "function" &&
		typeof coreHistory.forgetTransient === "function"
	) {
		return coreHistory;
	}
	return noopHistory;
}
