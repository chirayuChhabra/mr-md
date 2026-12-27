import type { SimulationSnapshot } from "../../types.js";
import { matchesMeasurementCondition } from "../measurement/rules.js";
import { seedControls } from "./controls.js";
import {
	addPendingSnapshotRequest,
	cancelAllPendingRequests,
	settleSnapshotRequest,
	syncCaptureButtonState,
} from "./requests.js";
import {
	captureManualSnapshot,
	captureMeasurementHistory,
	recordEvent,
} from "./snapshots.js";
import {
	bkResolveSimIframe,
	currentInteraction,
	formatTelemetryValue,
	getSafeCssSelectorKey,
	type MeasurementRuntime,
	runtime,
	type SimulationState,
	simRegistry,
} from "./types.js";
import {
	markUnread,
	scheduleViewUpdate,
	sendVisibility,
	showNotification,
	syncBadge,
} from "./views.js";

export function resetRuntime(id: string): void {
	const r = runtime.get(id);
	if (!r) return;
	r.generation = (r.generation || 0) + 1;
	r.figure.querySelector(".bk-capture-name")?.remove();
	for (const timer of r.timers) clearTimeout(timer);
	r.timers.clear();
	if (r.viewRafId !== null) {
		cancelAnimationFrame(r.viewRafId);
		r.viewRafId = null;
	}
	delete r.figure.dataset.bkPausedSnapshot;
	cancelAllPendingRequests(r, "Runtime reset");
	for (const pending of r.pendingControls.values()) {
		clearTimeout(pending.timer);
	}
	r.pendingControls.clear();
	r.flushTimer = null;
	r.started = Date.now();
	r.hasStarted = false;
	r.sampleSequence = 0;
	r.userInteractions?.clear();
	delete r.pendingInteraction;
	r.time = 0;
	r.values = Object.create(null);
	r.previous = Object.create(null);
	r.rules = Object.create(null);
	r.samples = Object.create(null);
	r.branchSamples = new Map();
	r.sampleBranchId = "main";
	r.latest = Object.create(null);
	r.lastFlush = 0;
	r.unreadValues.clear();
	r.unreadEvents = 0;
	for (const row of r.figure.querySelectorAll(".bk-telemetry-row")) {
		row.removeAttribute("data-measurement-tone");
		const label = row.querySelector<HTMLElement>(".bk-telemetry-state");
		if (label) {
			label.textContent = "";
			label.hidden = true;
		}
	}
	r.figure.querySelector(".bk-measurement-notifications")?.replaceChildren();
	if (r.timeline) r.timeline.reset();
	else r.graphs?.reset();
	try {
		bkResolveSimIframe(r)?.contentWindow?.postMessage(
			{ type: "bk:telemetry-reset" },
			"*",
		);
	} catch {}
	seedControls(r);
	syncBadge(r, "telemetry");
	syncBadge(r, "timeline");
	sendVisibility(r);
	syncCaptureButtonState(r);
}

export function clearRuntime(id: string): void {
	const r = runtime.get(id);
	if (!r) return;
	r.generation = (r.generation || 0) + 1;
	delete r.figure.dataset.bkPausedSnapshot;
	delete r.figure.dataset.bkSnapshotTransition;
	cancelAllPendingRequests(r, "Runtime cleared/disposed");
	if (r.flushTimer !== null) {
		clearTimeout(r.flushTimer);
		r.timers.delete(r.flushTimer);
		r.flushTimer = null;
	}
	for (const pending of r.pendingControls.values()) {
		clearTimeout(pending.timer);
	}
	r.pendingControls.clear();
	if (r.viewRafId !== null) {
		cancelAnimationFrame(r.viewRafId);
		r.viewRafId = null;
	}
	r.observer?.disconnect();
	if (r.resize) window.removeEventListener("resize", r.resize);
	r.graphs?.dispose();
	r.timeline?.dispose();
	if (r.click) r.figure.removeEventListener("click", r.click);
	if (r.input) {
		r.figure.removeEventListener("input", r.input);
		r.figure.removeEventListener("change", r.input);
	}
	if (r.branchListener)
		r.figure.removeEventListener("bk:interaction-branch", r.branchListener);
	if (r.snapshotViewListener)
		r.figure.removeEventListener(
			"bk:snapshot-view-change",
			r.snapshotViewListener,
		);
	if (r.continueListener)
		r.figure.removeEventListener("bk:snapshot-continue", r.continueListener);
	if (r.captureRequestListener)
		r.figure.removeEventListener(
			"bk:capture-snapshot-request",
			r.captureRequestListener,
		);
	if (r.load) r.iframe?.removeEventListener("load", r.load);
	for (const timer of r.timers) clearTimeout(timer);
	r.timers.clear();
	runtime.delete(id);
}

export function processMeasurements(
	state: SimulationState,
	data: Record<string, unknown>,
): void {
	const r = runtime.get(state.id);
	if (!r) return;
	Object.assign(r.values, data);
	r.time =
		typeof r.values.time === "number" && Number.isFinite(r.values.time)
			? r.values.time
			: r.figure.dataset.bkPlaybackState === "paused"
				? r.time
				: (Date.now() - r.started) / 1000;
	if (
		!r.hasStarted &&
		Object.keys(data).some((key) => Object.hasOwn(r.schema, key))
	) {
		r.hasStarted = true;
		const startSnapshot: SimulationSnapshot = {
			id: `snap-${r.figure.id || "sim"}-start-${Date.now()}`,
			simId: r.figure.id,
			time: r.time,
			timestamp: Date.now(),
			label: "Start",
			props: Object.fromEntries(r.controlValues),
			telemetry: { ...r.values },
			measurementHistory: captureMeasurementHistory(r),
			isExact: false,
		};
		const startTarget = bkResolveSimIframe(r)?.contentWindow;
		if (startTarget) {
			const timer = setTimeout(() => {
				settleSnapshotRequest(r, startSnapshot.id, {
					success: false,
					isExact: false,
					cancelled: true,
					error: "Start snapshot timeout",
				});
			}, 3000);
			r.timers.add(timer);
			addPendingSnapshotRequest(
				r,
				startSnapshot.id,
				(response) => {
					if (response.success && response.isExact) {
						startSnapshot.state = response.state;
						if (response.telemetry && typeof response.telemetry === "object")
							startSnapshot.telemetry = { ...response.telemetry };
						startSnapshot.isExact = true;
						if (
							typeof response.time === "number" &&
							Number.isFinite(response.time)
						) {
							startSnapshot.time = response.time;
						}
						if (response.props && typeof response.props === "object") {
							startSnapshot.props = { ...response.props };
						}
						startSnapshot.measurementHistory = captureMeasurementHistory(
							r,
							startSnapshot.time,
							startSnapshot.telemetry,
						);
						r.timeline?.start(
							startSnapshot.time,
							startSnapshot.telemetry,
							startSnapshot,
						);
					}
				},
				{ timer },
			);
			try {
				startTarget.postMessage(
					{
						type: "bk:snapshot-capture",
						id: startSnapshot.id,
						time: r.time,
						label: "Start",
						initial: true,
					},
					"*",
				);
			} catch {
				settleSnapshotRequest(r, startSnapshot.id, {
					success: false,
					isExact: false,
					cancelled: true,
					error: "PostMessage failed",
				});
			}
		}
		r.timeline?.start(r.time, { ...r.values }, startSnapshot);
	}
	for (const [key, value] of Object.entries(data)) {
		const item = Object.hasOwn(r.schema, key) ? r.schema[key] : null;
		if (!item) continue;
		const previous = r.previous[key];
		const had = Object.hasOwn(r.previous, key);
		const changed =
			had &&
			(typeof value === "number" && typeof previous === "number"
				? Math.abs(value - previous) > (item.changeThreshold ?? 0)
				: value !== previous);
		if (!had || changed) r.previous[key] = value;
		if (item.states?.length) {
			const active = item.states.find((entry) =>
				matchesMeasurementCondition(value, entry.when),
			);
			const safeKey = getSafeCssSelectorKey(key);
			for (const row of r.figure.querySelectorAll<HTMLElement>(
				`[data-telemetry-key="${safeKey}"]`,
			)) {
				if (active && row.dataset.measurementTone !== active.tone) {
					row.dataset.measurementTone = active.tone;
				} else if (!active && row.hasAttribute("data-measurement-tone")) {
					row.removeAttribute("data-measurement-tone");
				}
				const label = row.querySelector<HTMLElement>(".bk-telemetry-state");
				const text = active?.label || "";
				if (label && label.textContent !== text) label.textContent = text;
				if (label && label.hidden !== !text) label.hidden = !text;
			}
		}
		if (changed) markUnread(r, "telemetry", key);
		for (const rule of item.saveStates || []) {
			const ruleKey = `saved\0${key}\0${rule.id}`;
			r.rules[ruleKey] ||= { match: false, fired: false, last: -Infinity };
			const prior = r.rules[ruleKey];
			const match = matchesMeasurementCondition(value, rule.when);
			if (!match) {
				prior.match = false;
				continue;
			}
			if (
				!prior.match &&
				(!prior.fired || rule.once === false) &&
				Date.now() - prior.last >= (rule.cooldown ?? 0) * 1000
			) {
				if (captureManualSnapshot(r, { name: rule.name, automatic: true })) {
					prior.match = true;
					prior.fired = true;
					prior.last = Date.now();
				}
			}
		}
		for (const rule of item.notifications || []) {
			const ruleKey = `${key}\0${rule.id}`;
			const match = matchesMeasurementCondition(value, rule.when);
			const prior = r.rules[ruleKey];
			const now = Date.now();
			if (!prior) {
				r.rules[ruleKey] = { match, fired: false, last: -Infinity };
				continue;
			}
			if (
				match &&
				!prior.match &&
				(!prior.fired || rule.once === false) &&
				now - prior.last >= (rule.cooldown ?? 0) * 1000
			) {
				prior.fired = true;
				prior.last = now;
				recordEvent(r, {
					key,
					title: rule.message,
					detail: `${item.label || key}: ${formatTelemetryValue(value, item)}${item.unit ? ` ${item.unit}` : ""}`,
					time: r.time,
					tone: rule.tone || "neutral",
					kind: "event",
				});
				if (rule.toast !== false)
					showNotification(r, key, rule.message, rule.tone || "neutral");
			}
			prior.match = match;
		}
	}
	const interaction = currentInteraction(r);
	r.sampleSequence = (r.sampleSequence || 0) + 1;
	const sampleId = r.sampleSequence;
	for (const spec of [...r.specs, ...(r.historySpecs || [])]) {
		const y = r.values[spec.yKey || spec.key];
		const x = spec.xAxis.key === "time" ? r.time : r.values[spec.xAxis.key];
		if (
			typeof x !== "number" ||
			!Number.isFinite(x) ||
			typeof y !== "number" ||
			!Number.isFinite(y)
		) {
			continue;
		}
		const point = {
			time: r.time,
			x,
			y,
			sampleId,
			branchId: r.timeline?.getActiveBranchId() || "main",
			...(interaction ? { interaction: { ...interaction } } : {}),
		};
		r.latest[spec.key] = point;
		r.samples[spec.key] ||= [];
		const samples = r.samples[spec.key];
		const last = samples.at(-1);
		const changed = last && (last.x !== x || last.y !== y);
		const boundary = last?.interaction?.id !== interaction?.id;
		if (
			!last ||
			r.time - last.time >= 0.05 ||
			boundary ||
			interaction ||
			(changed && last.time === r.time)
		) {
			samples.push(point);
		} else if (last.time === r.time && !last.interaction) {
			samples[samples.length - 1] = point;
		}
	}
	delete r.pendingInteraction;
	scheduleViewUpdate(r);
}

export function bkResetTelemetry(target?: string | Element): void {
	if (typeof target === "string") {
		const state = simRegistry.get(target);
		if (state) {
			resetRuntime(target);
			if (state.rafId !== null) {
				cancelAnimationFrame(state.rafId);
				state.rafId = null;
			}
			state.pending = Object.create(null);
			state.values = Object.create(null);
			for (const numEl of state.figure.querySelectorAll(".bk-telemetry-num")) {
				if (numEl.textContent !== "—") numEl.textContent = "—";
			}
		}
		const views = document.querySelectorAll(
			`[data-sim-id="${getSafeCssSelectorKey(target)}"] .bk-telemetry-num`,
		);
		for (const numEl of views) {
			if (numEl.textContent !== "—") numEl.textContent = "—";
		}
		return;
	}

	if (target && typeof Element !== "undefined" && target instanceof Element) {
		const figure = target.closest(".bk-object") || target;
		const id = figure.id || figure.getAttribute("data-telemetry-id");
		if (id) {
			bkResetTelemetry(id);
			return;
		}
	}

	for (const [id, state] of simRegistry.entries()) {
		if (state.rafId !== null) {
			cancelAnimationFrame(state.rafId);
			state.rafId = null;
		}
		state.pending = Object.create(null);
		state.values = Object.create(null);
		resetRuntime(id);
	}
	for (const numEl of document.querySelectorAll(".bk-telemetry-num")) {
		if (numEl.textContent !== "—") numEl.textContent = "—";
	}
}

export function applyTelemetryUpdate(simId: string): void {
	const state = simRegistry.get(simId);
	if (!state) return;

	const rowSelector = ".bk-telemetry-row[data-telemetry-key]";
	const formatted = new Map<string, string>();
	const updateRow = (row: HTMLElement, setType: boolean) => {
		const key = row.dataset.telemetryKey;
		if (key === undefined || !Object.hasOwn(state.pending, key)) return;
		const rawValue = state.pending[key];
		if (setType) {
			const type = typeof rawValue === "number" ? "number" : "status";
			if (row.dataset.valueType !== type) row.dataset.valueType = type;
		}
		const numEl = row.querySelector(".bk-telemetry-num");
		if (!numEl) return;
		let value = formatted.get(key);
		if (value === undefined) {
			value = formatTelemetryValue(rawValue, state.schema?.[key]);
			formatted.set(key, value);
		}
		if (numEl.textContent !== value) numEl.textContent = value;
	};
	for (const row of state.figure.querySelectorAll<HTMLElement>(rowSelector)) {
		updateRow(row, true);
	}
	const safeId = getSafeCssSelectorKey(simId);
	for (const row of document.querySelectorAll<HTMLElement>(
		`[data-sim-id="${safeId}"] ${rowSelector}`,
	)) {
		if (!state.figure.contains(row)) updateRow(row, false);
	}
}

export function queueTelemetryUpdate(
	simId: string,
	data: Record<string, unknown>,
): void {
	if (!data || typeof data !== "object" || Array.isArray(data)) return;
	const state = simRegistry.get(simId);
	if (!state) return;

	const safeData = Object.fromEntries(
		Object.entries(data).filter(
			([key, value]) =>
				(Object.hasOwn(state.schema || {}, key) || key === "time") &&
				(value === null ||
					typeof value === "string" ||
					typeof value === "boolean" ||
					(typeof value === "number" && Number.isFinite(value))),
		),
	);
	processMeasurements(state, safeData);
	Object.assign(state.values, safeData);
	Object.assign(state.pending, safeData);

	if (state.rafId === null) {
		state.rafId = requestAnimationFrame(() => {
			state.rafId = null;
			applyTelemetryUpdate(simId);
			state.pending = Object.create(null);
		});
	}
}

export function findSimIdForWindow(sourceWindow: Window): string | null {
	for (const [id, state] of simRegistry.entries()) {
		const iframe = state.figure.querySelector<HTMLIFrameElement>(
			".bk-embed-frame iframe, .bk-sim-preview iframe, iframe",
		);
		if (iframe) {
			try {
				if (iframe.contentWindow === sourceWindow) {
					return id;
				}
			} catch {}
		}
	}
	return null;
}

export function getMeasurementRuntime(
	id: string,
): MeasurementRuntime | undefined {
	return runtime.get(id);
}
