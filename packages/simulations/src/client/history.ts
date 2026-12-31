import type {
	MrmdClientSdk,
	MrmdTransientCloseReason,
	MrmdTransientView,
} from "mr-md/kit/client";

export type TransientKind = "lab" | "world";
export type CloseReason = MrmdTransientCloseReason;

export interface TransientView extends MrmdTransientView {
	kind: TransientKind;
	close: (reason: CloseReason) => void;
}

export type HistoryAdapter = MrmdClientSdk["history"];

const noopHistory: HistoryAdapter = {
	openTransient() {},
	dismissTransient() {},
	forgetTransient() {},
};

export function lessonHistory(win?: Window): HistoryAdapter {
	const scope = win ?? (typeof window !== "undefined" ? window : undefined);
	const coreHistory = scope?.MrMarkdown?.history;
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
