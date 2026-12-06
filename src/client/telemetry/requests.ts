import {
	isSnapshotTransitioning,
	type MeasurementRuntime,
	type PendingSnapshotRequestEntry,
	type RestoreSettlement,
	type SnapshotSettlement,
} from "./types.js";

export function syncCaptureButtonState(r: MeasurementRuntime): void {
	const isUnsupported = r.supportsExactSnapshot !== true;
	const isPending = Boolean(r.inFlightManualCapture);
	const disabled = isUnsupported || isPending || isSnapshotTransitioning(r);

	const buttons = r.figure.querySelectorAll<HTMLButtonElement>(
		"[data-bk-capture-snapshot]",
	);
	for (const btn of buttons) {
		btn.hidden = isUnsupported;
		btn.disabled = disabled;
		if (isPending) {
			btn.setAttribute("aria-busy", "true");
			btn.title = "Capturing snapshot...";
		} else {
			btn.removeAttribute("aria-busy");
			btn.title = isUnsupported
				? "Exact snapshot capture requires simulation opt-in (window.bkRegisterSnapshot)"
				: "Save moment";
		}
	}
}

export function ensureCaptureButton(r: MeasurementRuntime): void {
	const timelineCfg =
		typeof r.config.timeline === "object" ? r.config.timeline : undefined;
	if (!r.timeline || timelineCfg?.capture === false) return;
	const nav = r.figure.querySelector<HTMLElement>(
		".bk-sim-playback, .bk-sim-stage > .bk-steps-controls, .bk-sim-stage",
	);
	if (nav && !r.figure.querySelector("[data-bk-capture-snapshot]")) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "bk-steps-btn bk-sim-capture-btn";
		btn.setAttribute("data-bk-capture-snapshot", "");
		btn.setAttribute("aria-label", "Save moment");
		btn.title = "Save moment";
		btn.disabled = true;
		btn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg><span class="bk-sr-only">Save moment</span>`;
		nav.append(btn);
	}
	syncCaptureButtonState(r);
}

export function settleSnapshotRequest(
	r: MeasurementRuntime,
	id: string,
	settlement: SnapshotSettlement,
): void {
	const entry = r.pendingSnapshotRequests.get(id);
	if (!entry) return;
	if (entry.timer) {
		clearTimeout(entry.timer);
		r.timers.delete(entry.timer);
	}
	r.pendingSnapshotRequests.delete(id);
	if (entry.kind === "capture" && r.inFlightManualCapture) {
		r.inFlightManualCapture = false;
		syncCaptureButtonState(r);
	}
	try {
		entry.resolve(settlement);
	} catch {}
}

export function settleRestoreRequest(
	r: MeasurementRuntime,
	id: string,
	settlement: RestoreSettlement,
): void {
	const entry = r.pendingRestoreRequests.get(id);
	if (!entry) return;
	if (entry.timer) {
		clearTimeout(entry.timer);
		r.timers.delete(entry.timer);
	}
	r.pendingRestoreRequests.delete(id);
	try {
		entry.resolve(settlement);
	} catch {}
}

export function cancelAllPendingRequests(
	r: MeasurementRuntime,
	reason = "cancelled",
): void {
	for (const id of Array.from(r.pendingSnapshotRequests.keys())) {
		settleSnapshotRequest(r, id, {
			success: false,
			isExact: false,
			cancelled: true,
			error: reason,
		});
	}
	for (const id of Array.from(r.pendingRestoreRequests.keys())) {
		settleRestoreRequest(r, id, {
			success: false,
			isExact: false,
			cancelled: true,
			error: reason,
		});
	}
	r.inFlightManualCapture = false;
	delete r.activeRestoreSeq;
	syncCaptureButtonState(r);
}

export function addPendingSnapshotRequest(
	r: MeasurementRuntime,
	id: string,
	cb: (data: SnapshotSettlement) => void,
	options?: {
		kind?: "capture" | "preserve" | "event";
		branchId?: string;
		timer?: ReturnType<typeof setTimeout>;
	},
): void {
	const gen = r.generation || 0;
	if (r.pendingSnapshotRequests.size >= 25) {
		const oldestId = r.pendingSnapshotRequests.keys().next().value;
		if (oldestId) {
			settleSnapshotRequest(r, oldestId, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "Evicted due to bound limit",
			});
		}
	}
	const entry: PendingSnapshotRequestEntry = {
		id,
		generation: gen,
		branchId: options?.branchId ?? r.timeline?.getActiveBranchId?.() ?? "main",
		kind: options?.kind ?? "event",
		resolve: cb,
		timer: options?.timer,
	};
	r.pendingSnapshotRequests.set(id, entry);
}
