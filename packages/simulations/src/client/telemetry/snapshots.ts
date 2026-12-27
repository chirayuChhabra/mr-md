import type { SimulationSnapshot } from "../../types.js";
import { validSnapshotImage } from "../measurement/files.js";
import type { MeasurementGraphPoint } from "../measurement/graphs.js";
import type { MeasurementTimelineEntry } from "../measurement/timeline.js";
import { bkApplyPropsToControls } from "../simulation.js";
import { bkSetLabPlayback } from "../workspace.js";
import {
	addPendingSnapshotRequest,
	settleRestoreRequest,
	settleSnapshotRequest,
	syncCaptureButtonState,
} from "./requests.js";
import {
	arePropsEqual,
	bkResolveSimIframe,
	currentInteraction,
	formatTelemetryValue,
	getSafeCssSelectorKey,
	isSnapshotTransitioning,
	type MeasurementRuntime,
	type PendingRestoreRequestEntry,
	simRegistry,
	snapshotRequestId,
} from "./types.js";
import { graphData, markUnread, offerSnapshotSave } from "./views.js";

export function captureMeasurementHistory(
	r: MeasurementRuntime,
	time = r.time,
	values = r.values,
): Record<string, MeasurementGraphPoint[]> {
	r.sampleSequence = (r.sampleSequence || 0) + 1;
	const sampleId = r.sampleSequence;
	const history: Record<string, MeasurementGraphPoint[]> = Object.fromEntries(
		Object.entries(r.samples || {}).map(([key, points]) => [
			key,
			points
				.filter((point) => point.time <= time)
				.map((point) => ({ ...point })),
		]),
	);
	for (const spec of [...(r.specs || []), ...(r.historySpecs || [])]) {
		const x = spec.xAxis.key === "time" ? time : values[spec.xAxis.key];
		const y = values[spec.yKey || spec.key];
		if (
			typeof x !== "number" ||
			!Number.isFinite(x) ||
			typeof y !== "number" ||
			!Number.isFinite(y)
		) {
			continue;
		}
		history[spec.key] ||= [];
		const points = history[spec.key];
		const last = points.at(-1);
		if (last?.time === time && last.x === x && last.y === y) continue;
		const interaction =
			currentInteraction(r) ||
			(r.latest[spec.key]?.time === time
				? r.latest[spec.key]?.interaction
				: undefined);
		points.push({
			time,
			x,
			y,
			sampleId,
			branchId: r.timeline?.getActiveBranchId() || "main",
			...(interaction ? { interaction: { ...interaction } } : {}),
		});
	}
	return history;
}

export function captureManualSnapshot(
	r: MeasurementRuntime,
	options: { name?: string; automatic?: boolean } = {},
): boolean {
	const timelineCfg =
		typeof r.config.timeline === "object" ? r.config.timeline : undefined;
	if (
		!r.timeline ||
		(!options.automatic && timelineCfg?.capture === false) ||
		r.supportsExactSnapshot !== true
	) {
		return false;
	}
	if (r.inFlightManualCapture || isSnapshotTransitioning(r)) return false;

	const target = bkResolveSimIframe(r)?.contentWindow;
	if (!target) return false;

	r.inFlightManualCapture = true;
	syncCaptureButtonState(r);

	const captureTime = r.time;
	const originatingBranchId = r.timeline.getActiveBranchId?.() || "main";
	const snapshotId = `snap-${r.figure.id || "sim"}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
	const snapshot: SimulationSnapshot = {
		id: snapshotId,
		simId: r.figure.id,
		time: captureTime,
		timestamp: Date.now(),
		label:
			options.name ||
			`Saved state ${Math.max(0, ...(r.timeline?.getSavedMoments() || []).map((moment) => Number(/^Saved state (\d+)$/.exec(moment.name)?.[1]) || 0)) + 1}`,
		props: r.controlValues ? Object.fromEntries(r.controlValues) : {},
		telemetry: { ...r.values },
		measurementHistory: captureMeasurementHistory(r),
		isExact: false,
	};
	const entry: MeasurementTimelineEntry = {
		title: snapshot.label,
		nameOnSave: !options.automatic,
		time: captureTime,
		kind: "snapshot",
		tone: "neutral",
		snapshot,
	};

	const reqId = snapshotId;
	const timer = setTimeout(() => {
		settleSnapshotRequest(r, reqId, {
			success: false,
			isExact: false,
			cancelled: true,
			error: "Capture timeout",
		});
	}, 3000);
	r.timers.add(timer);

	addPendingSnapshotRequest(
		r,
		reqId,
		(response) => {
			r.inFlightManualCapture = false;
			syncCaptureButtonState(r);
			if (response.cancelled) return;
			if (response.success && response.isExact) {
				snapshot.isExact = true;
				snapshot.state = response.state;
				if (validSnapshotImage(response.imageDataUrl))
					snapshot.imageDataUrl = response.imageDataUrl;
				if (response.telemetry && typeof response.telemetry === "object") {
					snapshot.telemetry = { ...response.telemetry };
				}
				if (
					typeof response.time === "number" &&
					Number.isFinite(response.time)
				) {
					snapshot.time = response.time;
					entry.time = response.time;
				}
				if (response.props && typeof response.props === "object") {
					snapshot.props = { ...response.props };
				}
				snapshot.measurementHistory = captureMeasurementHistory(
					r,
					snapshot.time,
					snapshot.telemetry,
				);
				const currentActiveBranchId = r.timeline?.getActiveBranchId?.();
				if (currentActiveBranchId === originatingBranchId) {
					r.timeline?.record(entry);
					markUnread(r, "timeline");
					if (!options.automatic)
						offerSnapshotSave(r, snapshot, response.imageError);
				} else {
					const allBranches = r.timeline?.getBranches?.() || [];
					const origBranch = allBranches.find(
						(branch) => branch.id === originatingBranchId,
					);
					if (origBranch && Array.isArray(origBranch.entries)) {
						origBranch.entries.push({
							...entry,
							id:
								entry.id ||
								`entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
							branchId: originatingBranchId,
						});
						r.timeline?.refreshLayout();
						if (!options.automatic)
							offerSnapshotSave(r, snapshot, response.imageError);
						r.timeline?.showFeedback?.(
							"Snapshot recorded to originating branch",
							"neutral",
						);
					} else {
						r.timeline?.showFeedback?.(
							"Snapshot discarded: originating branch not active",
							"warning",
						);
					}
				}
			} else {
				r.timeline?.showFeedback?.("Failed to capture snapshot", "danger");
			}
		},
		{ kind: "capture", branchId: originatingBranchId, timer },
	);

	try {
		target.postMessage(
			{
				type: "bk:snapshot-capture",
				id: reqId,
				time: captureTime,
				label: entry.title,
				includeImage: true,
			},
			"*",
		);
	} catch {
		settleSnapshotRequest(r, reqId, {
			success: false,
			isExact: false,
			cancelled: true,
			error: "PostMessage failed",
		});
	}
	return true;
}

export function rememberBranchSamples(r: MeasurementRuntime): void {
	r.branchSamples ??= new Map();
	r.sampleBranchId ??= r.timeline?.getActiveBranchId() || "main";
	if (!r.timeline?.isAtPast()) {
		r.branchSamples.set(r.sampleBranchId, graphData(r));
	}
}

export function restoreBranchSamples(
	r: MeasurementRuntime,
	branchId: string,
): void {
	rememberBranchSamples(r);
	const saved = r.branchSamples?.get(branchId);
	r.samples = Object.fromEntries(
		Object.entries(saved || {}).map(([key, points]) => [
			key,
			points.map((point) => ({ ...point })),
		]),
	);
	r.sampleBranchId = branchId;
}

export function handleBranchingInteraction(
	r: MeasurementRuntime,
	reason?: string,
	resumePlayback = true,
): void {
	if (isSnapshotTransitioning(r) || !r.timeline?.isAtPast()) return;
	if (resumePlayback) {
		bkSetLabPlayback(r.figure, true);
	} else {
		r.figure.dispatchEvent(
			new CustomEvent("bk:snapshot-continue", {
				bubbles: true,
				detail: { reason },
			}),
		);
	}
}

export function recordEvent(
	r: MeasurementRuntime,
	entry: MeasurementTimelineEntry,
): void {
	if (entry.kind !== "snapshot") return;
	const snapshotId = `snap-${r.figure.id || "sim"}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
	const snapshot: SimulationSnapshot = {
		id: snapshotId,
		simId: r.figure.id,
		time: entry.time,
		timestamp: Date.now(),
		label: entry.title,
		props: Object.fromEntries(r.controlValues),
		telemetry: { ...r.values },
		measurementHistory: captureMeasurementHistory(r),
		isExact: false,
	};
	entry.snapshot = snapshot;

	const eventTarget = r.supportsExactSnapshot
		? bkResolveSimIframe(r)?.contentWindow
		: null;
	if (eventTarget) {
		const reqId = snapshotId;
		const timer = setTimeout(() => {
			settleSnapshotRequest(r, reqId, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "Event snapshot timeout",
			});
		}, 3000);
		r.timers.add(timer);
		addPendingSnapshotRequest(
			r,
			reqId,
			(response) => {
				if (response.success && response.isExact) {
					snapshot.isExact = true;
					snapshot.state = response.state;
					if (response.telemetry && typeof response.telemetry === "object")
						snapshot.telemetry = { ...response.telemetry };
					if (
						typeof response.time === "number" &&
						Number.isFinite(response.time)
					) {
						snapshot.time = response.time;
					}
					if (response.props && typeof response.props === "object") {
						snapshot.props = { ...response.props };
					}
				}
			},
			{ kind: "event", timer },
		);
		try {
			eventTarget.postMessage(
				{
					type: "bk:snapshot-capture",
					id: reqId,
					time: entry.time,
					label: entry.title,
				},
				"*",
			);
		} catch {
			settleSnapshotRequest(r, reqId, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "PostMessage failed",
			});
		}
	}

	r.timeline?.record(entry);
	markUnread(r, "timeline");
}

export function preserveLiveSnapshot(
	r: MeasurementRuntime,
): Promise<SimulationSnapshot | null> {
	const target = bkResolveSimIframe(r)?.contentWindow;
	if (!target) return Promise.resolve(null);

	bkSetLabPlayback(r.figure, false);
	return new Promise<SimulationSnapshot | null>((resolve) => {
		const id = `preserve-${snapshotRequestId()}`;
		const timer = setTimeout(() => {
			settleSnapshotRequest(r, id, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "Preserve timeout",
			});
		}, 3000);
		r.timers.add(timer);

		addPendingSnapshotRequest(
			r,
			id,
			(response) => {
				if (response.cancelled || !response.success || !response.isExact) {
					resolve(null);
					return;
				}
				const time =
					typeof response.time === "number" && Number.isFinite(response.time)
						? response.time
						: r.time;
				const telemetry = response.telemetry ?? { ...r.values };
				resolve({
					id,
					simId: r.figure.id,
					label: "Present",
					measurementHistory: captureMeasurementHistory(r, time, telemetry),
					timestamp: Date.now(),
					time,
					props: response.props ?? Object.fromEntries(r.controlValues),
					telemetry,
					state: response.state,
					isExact: true,
				});
			},
			{ kind: "preserve", timer },
		);

		try {
			target.postMessage(
				{ type: "bk:snapshot-capture", id, time: r.time, label: "Present" },
				"*",
			);
		} catch {
			settleSnapshotRequest(r, id, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "PostMessage failed",
			});
		}
	});
}

export async function restoreSimulationSnapshot(
	r: MeasurementRuntime,
	snapshot: SimulationSnapshot,
): Promise<boolean> {
	if (!snapshot) return false;

	if (r.supportsExactSnapshot !== true || !snapshot.isExact) {
		r.timeline?.showFeedback(
			"Cannot restore exact simulation state: simulation has not opted in to snapshot lifecycle (window.bkRegisterSnapshot).",
			"warning",
			6000,
		);
		return false;
	}

	const target = bkResolveSimIframe(r)?.contentWindow;
	if (!target) return false;

	r.restoreSequence = (r.restoreSequence || 0) + 1;
	const restoreSeq = r.restoreSequence;
	r.activeRestoreSeq = restoreSeq;
	const restoreGen = r.generation || 0;

	for (const [id, req] of Array.from(r.pendingRestoreRequests.entries())) {
		if (req.restoreSeq < restoreSeq) {
			settleRestoreRequest(r, id, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "Superseded by newer restore",
			});
		}
	}
	bkSetLabPlayback(r.figure, false);

	const restored = await new Promise<boolean>((resolve) => {
		const restoreId = `restore-${snapshotRequestId()}`;
		const timer = setTimeout(() => {
			settleRestoreRequest(r, restoreId, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "Restore timeout",
			});
		}, 3000);
		r.timers.add(timer);

		const entry: PendingRestoreRequestEntry = {
			id: restoreId,
			generation: restoreGen,
			restoreSeq,
			timer,
			resolve: (response) => {
				if (response.cancelled) {
					resolve(false);
					return;
				}
				resolve(response.success === true && response.isExact === true);
			},
		};
		r.pendingRestoreRequests.set(restoreId, entry);

		try {
			target.postMessage(
				{
					type: "bk:snapshot-restore",
					id: restoreId,
					snapshot,
					resumePlayback: false,
				},
				"*",
			);
		} catch {
			settleRestoreRequest(r, restoreId, {
				success: false,
				isExact: false,
				cancelled: true,
				error: "PostMessage failed",
			});
		}
	});

	if ((r.generation || 0) !== restoreGen || r.activeRestoreSeq !== restoreSeq) {
		return false;
	}
	delete r.activeRestoreSeq;
	if (!restored) return false;

	r.figure.dataset.bkPausedSnapshot = "true";
	r.userInteractions?.clear();
	delete r.pendingInteraction;

	const state = simRegistry.get(r.figure.id || "");
	if (state) {
		if (state.rafId !== null) {
			cancelAnimationFrame(state.rafId);
			state.rafId = null;
		}
		state.pending = Object.create(null);
		state.values = snapshot.telemetry
			? JSON.parse(JSON.stringify(snapshot.telemetry))
			: {};
	}

	for (const pending of r.pendingControls.values()) {
		clearTimeout(pending.timer);
		r.timers.delete(pending.timer);
	}
	r.pendingControls.clear();

	r.samples = Object.fromEntries(
		Object.entries(snapshot.measurementHistory || {}).map(([key, points]) => [
			key,
			points
				.filter((point) => point.time <= snapshot.time)
				.map((point) => ({ ...point })),
		]),
	);
	r.sampleSequence = Object.values(r.samples).reduce(
		(max, points) =>
			points.reduce(
				(value, point) => Math.max(value, point.sampleId || 0),
				max,
			),
		0,
	);
	r.sampleBranchId = "main";

	r.time = snapshot.time;
	r.values = snapshot.telemetry
		? JSON.parse(JSON.stringify(snapshot.telemetry))
		: {};
	r.latest = {};
	for (const spec of [...(r.specs || []), ...(r.historySpecs || [])]) {
		const y = r.values[spec.yKey || spec.key];
		const x =
			spec.xAxis.key === "time" ? snapshot.time : r.values[spec.xAxis.key];
		if (
			typeof x === "number" &&
			Number.isFinite(x) &&
			typeof y === "number" &&
			Number.isFinite(y)
		) {
			r.latest[spec.key] = {
				time: snapshot.time,
				x,
				y,
				branchId: r.sampleBranchId,
			};
		}
	}
	const restoredGraphs = graphData(r);
	for (const spec of r.specs || []) {
		if (!r.samples[spec.key]?.length && restoredGraphs[spec.key]?.length) {
			r.samples[spec.key] = restoredGraphs[spec.key].map((point) => ({
				...point,
			}));
		}
	}
	if (snapshot.props && typeof snapshot.props === "object") {
		const clonedProps = JSON.parse(JSON.stringify(snapshot.props)) as Record<
			string,
			unknown
		>;
		r.controlValues.clear();
		r.figure.__bkCurrentProps = { ...clonedProps };
		bkApplyPropsToControls(r.figure, clonedProps);
		for (const [key, val] of Object.entries(clonedProps)) {
			r.controlValues.set(key, val);
		}

		for (const btn of r.figure.querySelectorAll<HTMLElement>(
			"[data-bk-preset]",
		)) {
			let presetProps: Record<string, unknown> = {};
			if (btn.dataset.bkPresetProps) {
				try {
					presetProps = JSON.parse(btn.dataset.bkPresetProps);
				} catch {}
			}
			btn.classList.toggle(
				"is-active",
				arePropsEqual(clonedProps, presetProps),
			);
		}
		for (const sel of r.figure.querySelectorAll<HTMLSelectElement>(
			"select[data-bk-preset-select]",
		)) {
			let matchedVal = "";
			for (const opt of Array.from(sel.options)) {
				if (!opt.value) continue;
				let presetProps: Record<string, unknown> = {};
				if (opt.dataset.bkPresetProps) {
					try {
						presetProps = JSON.parse(opt.dataset.bkPresetProps);
					} catch {}
				}
				if (arePropsEqual(clonedProps, presetProps)) {
					matchedVal = opt.value;
					break;
				}
			}
			sel.value = matchedVal;
		}
	}

	for (const key of Object.keys(r.schema)) {
		const safeKey = getSafeCssSelectorKey(key);
		const rows = r.figure.querySelectorAll(
			`.bk-telemetry-row[data-telemetry-key="${safeKey}"]`,
		);
		const formatted = formatTelemetryValue(r.values[key], r.schema[key]);
		for (const row of rows) {
			const numEl = row.querySelector(".bk-telemetry-num");
			if (numEl && numEl.textContent !== formatted) {
				numEl.textContent = formatted;
			}
		}
	}

	return true;
}
