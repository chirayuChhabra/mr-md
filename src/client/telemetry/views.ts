import type { MeasurementTone, SimulationSnapshot } from "../../types.js";
import {
	customGraphSpec,
	pairGraphSamples,
} from "../measurement/custom-graphs.js";
import {
	downloadMeasurementFile,
	measurementFilename,
} from "../measurement/files.js";
import type {
	MeasurementGraphPoint,
	MeasurementGraphWindowState,
	measurementGraphSpecs,
} from "../measurement/graphs.js";
import { bkSelectInspectorTab } from "../workspace.js";
import {
	bkResolveSimIframe,
	isSnapshotTransitioning,
	type MeasurementRuntime,
	type Preferences,
	preferenceMemory,
} from "./types.js";

export function savePreferences(r: MeasurementRuntime): void {
	const saved: Preferences = {
		...r.preferences,
		visible: [...r.preferences.visible],
		graphs: r.preferences.graphs.map((graph) => ({ ...graph })),
	};
	preferenceMemory.set(r.storageKey, saved);
	try {
		window.sessionStorage.setItem(r.storageKey, JSON.stringify(saved));
	} catch {}
}

export function readPreferences(r: MeasurementRuntime): Preferences {
	let saved: Record<string, unknown> =
		(preferenceMemory.get(r.storageKey) as unknown as Record<
			string,
			unknown
		>) || {};
	try {
		const raw = window.sessionStorage.getItem(r.storageKey);
		if (raw) {
			const parsed = JSON.parse(raw);
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
				saved = parsed as Record<string, unknown>;
		}
	} catch {}
	const hasSaved =
		saved.version === 2 ||
		(Array.isArray(saved.visible) && saved.visible.length > 0) ||
		typeof saved.graph === "string";
	const visible =
		hasSaved && Array.isArray(saved.visible)
			? (saved.visible as unknown[])
			: r.config.visible || [];
	const graphs = (
		hasSaved
			? Array.isArray(saved.graphs)
				? saved.graphs
				: typeof saved.graph === "string"
					? [
							{
								key: saved.graph,
								minimized: saved.minimized === true,
								x: saved.x,
								y: saved.y,
							},
						]
					: []
			: r.config.graphs || []
	) as MeasurementGraphWindowState[];
	const tab = saved.tab;
	return {
		version: 2,
		visible: [
			...new Set(
				visible.filter(
					(key): key is string =>
						typeof key === "string" &&
						Object.hasOwn(r.schema, key) &&
						Boolean(r.schema[key].scene),
				),
			),
		],
		graphs: Array.from(
			new Map(
				graphs
					.filter(
						(graph) =>
							graph &&
							typeof graph.key === "string" &&
							((Object.hasOwn(r.schema, graph.key) &&
								Boolean(r.schema[graph.key].graph)) ||
								(graph.axes &&
									typeof graph.axes.x === "string" &&
									typeof graph.axes.y === "string" &&
									customGraphSpec(r.schema, graph.axes.x, graph.axes.y).ok &&
									graph.key ===
										`custom:${encodeURIComponent(graph.axes.x)}:${encodeURIComponent(graph.axes.y)}`)),
					)
					.map((graph) => [graph.key, { ...graph }]),
			).values(),
		),
		tab:
			tab === "controls" ||
			tab === "telemetry" ||
			tab === "timeline" ||
			tab === "graphs"
				? tab
				: r.config.initialTab,
	};
}

export function syncVisibility(r: MeasurementRuntime): void {
	for (const button of r.figure.querySelectorAll<HTMLElement>(
		"[data-measurement-toggle]",
	)) {
		const key = button.dataset.measurementToggle || "";
		const enabled = r.preferences.visible.includes(key);
		button.setAttribute("aria-pressed", String(enabled));
		button.title = `${enabled ? "Hide" : "Show"} ${r.schema[key]?.label || key} ${enabled ? "from" : "in"} scene`;
	}
}

export function sendVisibility(r?: MeasurementRuntime): void {
	if (!r) return;
	const measurements = r.preferences.visible
		.filter((key) => Object.hasOwn(r.schema, key) && r.schema[key].scene)
		.map((key) => ({ key, scene: r.schema[key].scene || "" }));
	bkResolveSimIframe(r)?.contentWindow?.postMessage(
		{ type: "bk:measurement-visibility", measurements },
		"*",
	);
}

export function graphData(
	r: MeasurementRuntime,
): Record<string, MeasurementGraphPoint[]> {
	const data: Record<string, MeasurementGraphPoint[]> = Object.create(null);
	for (const spec of [...r.specs, ...(r.historySpecs || [])]) {
		const raw = (key: string) => {
			const sourceKey = `history:${encodeURIComponent(key)}`;
			const points = [...(r.samples[sourceKey] || [])];
			const latest = r.latest[sourceKey];
			if (latest && points.at(-1)?.time !== latest.time) points.push(latest);
			return points;
		};
		const underlying = () => {
			const ys = raw(spec.yKey || spec.key);
			return spec.xAxis.key === "time"
				? ys.map((point) => ({ ...point, x: point.time }))
				: pairGraphSamples(spec.xAxis.key, raw(spec.xAxis.key), ys);
		};
		const recorded = r.samples[spec.key] || [];
		let source = recorded;
		if (!recorded.length || spec.key.startsWith("custom:")) {
			const derived = underlying();
			if (
				derived.length &&
				(!recorded.length ||
					derived[0].time < recorded[0].time ||
					derived.length >= recorded.length)
			) {
				source = derived;
			}
		}
		const latest = r.latest[spec.key];
		const last = source.at(-1);
		data[spec.key] =
			latest &&
			(!last ||
				latest.time !== last.time ||
				latest.x !== last.x ||
				latest.y !== last.y)
				? [...source, latest]
				: [...source];
	}
	return data;
}

export function flushViews(r: MeasurementRuntime): void {
	if (r.flushTimer !== null) {
		clearTimeout(r.flushTimer);
		r.timers?.delete(r.flushTimer);
		r.flushTimer = null;
	}
	r.lastFlush = Date.now();
	r.graphs?.update(graphData(r));
	if (isSnapshotTransitioning(r) || r.timeline?.isAtPast()) return;
	r.timeline?.update(
		r.time,
		r.values,
		r.figure.classList.contains("bk-object--maximized") &&
			r.figure.getAttribute("data-bk-playback-state") !== "paused",
	);
}

export function scheduleViewUpdate(r: MeasurementRuntime, force = false): void {
	if (force || r.figure.getAttribute("data-bk-playback-state") === "paused") {
		if (r.viewRafId !== null) {
			cancelAnimationFrame(r.viewRafId);
			r.viewRafId = null;
		}
		flushViews(r);
		return;
	}
	if (r.viewRafId !== null) return;
	if (typeof requestAnimationFrame === "function") {
		r.viewRafId = requestAnimationFrame(() => {
			r.viewRafId = null;
			flushViews(r);
		});
	} else {
		flushViews(r);
	}
}

export function updateVisibility(
	r: MeasurementRuntime,
	key: string,
	ensure = false,
): void {
	if (!Object.hasOwn(r.schema, key) || !r.schema[key].scene) return;
	const index = r.preferences.visible.indexOf(key);
	if (index < 0) r.preferences.visible.push(key);
	else if (!ensure) r.preferences.visible.splice(index, 1);
	syncVisibility(r);
	savePreferences(r);
	sendVisibility(r);
	scheduleViewUpdate(r, true);
}

export function focusMeasurement(r: MeasurementRuntime, key: string): void {
	bkSelectInspectorTab(r.figure, "telemetry");
	updateVisibility(r, key, true);
	const button = Array.from(
		r.figure.querySelectorAll<HTMLElement>("[data-measurement-toggle]"),
	).find((entry) => entry.dataset.measurementToggle === key);
	button?.focus({ preventScroll: true });
	button?.scrollIntoView?.({ block: "nearest" });
}

export function appendCustomGraphChoice(
	r: MeasurementRuntime,
	spec: ReturnType<typeof measurementGraphSpecs>[number],
): void {
	const list = r.figure.querySelector(".bk-custom-graph-list");
	if (
		!list ||
		[...list.querySelectorAll<HTMLElement>("[data-measurement-graph]")].some(
			(button) => button.dataset.measurementGraph === spec.key,
		)
	) {
		return;
	}
	const button = r.figure.ownerDocument.createElement("button");
	button.type = "button";
	button.className = "bk-graph-choice";
	button.dataset.measurementGraph = spec.key;
	button.setAttribute("aria-pressed", "false");
	button.textContent = spec.label;
	const row = r.figure.ownerDocument.createElement("div");
	row.className = "bk-custom-graph-item";
	const remove = r.figure.ownerDocument.createElement("button");
	remove.type = "button";
	remove.className = "bk-custom-graph-remove";
	remove.dataset.removeCustomGraph = spec.key;
	remove.setAttribute("aria-label", `Remove plot ${spec.label}`);
	remove.title = "Remove plot";
	remove.textContent = "×";
	row.append(button, remove);
	list.append(row);
}

export function createCustomGraph(r: MeasurementRuntime): void {
	const x =
		r.figure.querySelector<HTMLSelectElement>("[data-graph-x]")?.value ||
		"time";
	const y =
		r.figure.querySelector<HTMLSelectElement>("[data-graph-y]")?.value || "";
	const status = r.figure.querySelector<HTMLElement>(
		".bk-graph-builder-status",
	);
	const result = customGraphSpec(r.schema, x, y);
	const numeric = [x, y].every(
		(key) =>
			key === "time" ||
			r.values[key] === undefined ||
			(typeof r.values[key] === "number" &&
				Number.isFinite(r.values[key] as number)),
	);
	if (!result.ok || !numeric) {
		if (status) {
			status.hidden = false;
			status.textContent = result.ok
				? "Choose numeric measurements for both axes."
				: result.message;
		}
		return;
	}
	if (status) status.hidden = true;
	const spec = result.spec;
	if (!r.specs.some((item) => item.key === spec.key)) {
		r.graphs.register(spec);
		appendCustomGraphChoice(r, spec);
	}
	r.graphs.open(spec.key);
	r.graphs.update(graphData(r));
}

export function syncGraphActions(r: MeasurementRuntime): void {
	const open = new Set(r.preferences.graphs.map((graph) => graph.key));
	for (const button of r.figure.querySelectorAll<HTMLElement>(
		"[data-measurement-graph]",
	)) {
		button.setAttribute(
			"aria-pressed",
			String(open.has(button.dataset.measurementGraph || "")),
		);
	}
}

export function syncBadge(
	r: MeasurementRuntime,
	kind: "telemetry" | "timeline",
): void {
	const badge = r.figure.querySelector<HTMLElement>(
		`[data-measurement-unread="${kind}"]`,
	);
	if (!badge) return;
	const count = kind === "telemetry" ? r.unreadValues.size : r.unreadEvents;
	badge.hidden = count === 0;
	badge.textContent = count > 99 ? "99+" : String(count);
	badge.setAttribute(
		"aria-label",
		kind === "telemetry"
			? `${count} measurement${count === 1 ? "" : "s"} updated`
			: `${count} new event${count === 1 ? "" : "s"}`,
	);
}

export function markUnread(
	r: MeasurementRuntime,
	kind: "telemetry" | "timeline",
	key?: string,
): void {
	if (
		r.figure
			.querySelector(`[role="tab"][aria-controls$="-panel-${kind}"]`)
			?.getAttribute("aria-selected") === "true"
	) {
		return;
	}
	if (kind === "telemetry" && key) {
		if (r.unreadValues.has(key)) return;
		r.unreadValues.add(key);
	}
	if (kind === "timeline") r.unreadEvents += 1;
	syncBadge(r, kind);
}

export function offerSnapshotSave(
	r: MeasurementRuntime,
	_snapshot: SimulationSnapshot,
	_imageError?: string,
): void {
	bkSelectInspectorTab(r.figure, "timeline");
}

export function exportTimeline(r: MeasurementRuntime): void {
	if (!r.timeline) return;
	const label =
		r.figure.querySelector(".bk-object-title")?.textContent || "Timeline";
	const quote = (value: unknown) => {
		const text = String(value ?? "");
		const safe = /^[=+@\t\r]/.test(text) ? `'${text}` : text;
		return `"${safe.replace(/"/g, '""')}"`;
	};
	try {
		const savedMoments = r.timeline.getSavedMoments?.() || [];
		const branchEntries = r.timeline
			.getBranches()
			.flatMap((branch) => branch.entries);
		const seenIds = new Set<string>();
		const entries: Array<{
			time: number;
			title: string;
			kind?: string;
			snapshot?: SimulationSnapshot;
		}> = [];
		for (const moment of savedMoments) {
			seenIds.add(moment.id);
			entries.push({
				time: moment.snapshot.time,
				title: moment.name,
				kind: "snapshot",
				snapshot: moment.snapshot,
			});
		}
		for (const entry of branchEntries) {
			if (entry.id && seenIds.has(entry.id)) continue;
			entries.push(entry);
		}
		entries.sort((a, b) => a.time - b.time);
		const rows = [
			["Time (s)", "Name", "Type", "Measurements"],
			...entries.map((entry) => [
				entry.time,
				entry.title,
				entry.kind || "event",
				Object.entries(entry.snapshot?.telemetry || {})
					.map(
						([key, value]) =>
							`${r.schema[key]?.label || key}: ${value}${r.schema[key]?.unit ? ` ${r.schema[key].unit}` : ""}`,
					)
					.join("; "),
			]),
		];
		const blob = new Blob(
			["\ufeff", rows.map((row) => row.map(quote).join(",")).join("\r\n")],
			{ type: "text/csv;charset=utf-8" },
		);
		downloadMeasurementFile(
			r.figure.ownerDocument,
			blob,
			measurementFilename(`${label} timeline`, "csv"),
		);
		r.timeline.showFeedback("Timeline downloaded", "success");
	} catch {
		r.timeline.showFeedback("Could not download the timeline.", "warning");
	}
}

export function positionNotifications(r: MeasurementRuntime): void {
	const overlay = r.figure.querySelector<HTMLElement>(
		".bk-measurement-notifications",
	);
	const stage = r.figure.querySelector<HTMLElement>(".bk-sim-stage");
	if (!overlay || !stage) return;
	const bounds = stage.getBoundingClientRect();
	overlay.style.top = `${bounds.top + 16}px`;
	overlay.style.right = `${Math.max(16, window.innerWidth - bounds.right + 16)}px`;
	overlay.style.width = `${Math.max(0, Math.min(360, bounds.width - 32))}px`;
}

export function showNotification(
	r: MeasurementRuntime,
	key: string,
	message: string,
	tone: MeasurementTone,
): void {
	const policy = r.config.notifications;
	const now = Date.now();
	if (
		policy?.enabled === false ||
		now - r.lastToast < (policy?.minInterval ?? 12) * 1000
	) {
		return;
	}
	const overlay = r.figure.querySelector(".bk-measurement-notifications");
	if (!overlay) return;
	positionNotifications(r);
	r.lastToast = now;
	const notice = document.createElement("div");
	notice.className = "bk-measurement-notice";
	notice.dataset.tone = tone;
	const body = document.createElement("button");
	body.type = "button";
	body.className = "bk-measurement-notice-body";
	const heading = document.createElement("span");
	heading.className = "bk-measurement-notice-header";
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	icon.setAttribute("viewBox", "0 0 20 20");
	icon.setAttribute("aria-hidden", "true");
	const path = document.createElementNS(icon.namespaceURI, "path");
	path.setAttribute(
		"d",
		tone === "success" ? "m5 10 3 3 7-7" : "M10 5v6m0 3v1",
	);
	icon.append(path);
	const title = document.createElement("span");
	title.textContent = r.schema[key]?.label || key;
	const time = document.createElement("span");
	time.className = "bk-measurement-notice-time";
	time.textContent = `${Number(r.time.toFixed(1))} s`;
	heading.append(icon, title, time);
	const content = document.createElement("span");
	content.className = "bk-measurement-notice-message";
	content.textContent = message;
	body.append(heading, content);
	body.addEventListener("click", () => {
		focusMeasurement(r, key);
		notice.remove();
	});
	const dismiss = document.createElement("button");
	dismiss.type = "button";
	dismiss.className = "bk-measurement-notice-dismiss";
	dismiss.setAttribute("aria-label", "Dismiss notification");
	dismiss.textContent = "×";
	dismiss.addEventListener("click", () => notice.remove());
	notice.append(body, dismiss);
	overlay.append(notice);
	while (overlay.children.length > (policy?.maxVisible ?? 1)) {
		overlay.firstElementChild?.remove();
	}
	const timer = setTimeout(
		() => {
			notice.remove();
			r.timers.delete(timer);
		},
		(policy?.duration ?? 5) * 1000,
	);
	r.timers.add(timer);
}
