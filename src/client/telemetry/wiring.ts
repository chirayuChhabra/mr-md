import type {
	SimulationMeasurementsConfig,
	SimulationTelemetry,
} from "../../types.js";
import { customGraphSpec } from "../measurement/custom-graphs.js";
import { validSnapshotImage } from "../measurement/files.js";
import {
	createMeasurementGraphWorkspace,
	measurementGraphSpecs,
} from "../measurement/graphs.js";
import { measurementInteractionSchema } from "../measurement/store.js";
import { createMeasurementTimeline } from "../measurement/timeline.js";
import type { SimulationFigureElement } from "../shared/contracts.js";
import { bkSelectInspectorTab, bkWireWorkspace } from "../workspace.js";
import { readControl, seedControls } from "./controls.js";
import {
	cancelAllPendingRequests,
	ensureCaptureButton,
	settleRestoreRequest,
	settleSnapshotRequest,
	syncCaptureButtonState,
} from "./requests.js";
import {
	bkResetTelemetry,
	clearRuntime,
	findSimIdForWindow,
	queueTelemetryUpdate,
	resetRuntime,
} from "./runtime.js";
import {
	captureManualSnapshot,
	handleBranchingInteraction,
	preserveLiveSnapshot,
	rememberBranchSamples,
	restoreSimulationSnapshot,
} from "./snapshots.js";
import {
	arePropsEqual,
	bkResolveSimIframe,
	isSnapshotTransitioning,
	type MeasurementRuntime,
	markUserChange,
	readScript,
	runtime,
	simRegistry,
	snapshotRequestId,
} from "./types.js";
import {
	appendCustomGraphChoice,
	createCustomGraph,
	exportTimeline,
	flushViews,
	focusMeasurement,
	graphData,
	positionNotifications,
	readPreferences,
	savePreferences,
	sendVisibility,
	syncBadge,
	syncGraphActions,
	syncVisibility,
	updateVisibility,
} from "./views.js";

let wiredWindow: Window | null = null;

export function bkWireTelemetry(): void {
	bkWireWorkspace();
	if (wiredWindow === window) return;
	wiredWindow = window;

	window.addEventListener("message", (event: MessageEvent) => {
		if (!event.data || typeof event.data !== "object") return;
		const msg = event.data as Record<string, unknown>;
		if (
			msg.type !== "bk:telemetry" &&
			msg.type !== "bk:telemetry-reset" &&
			msg.type !== "bk:runtime-ready" &&
			msg.type !== "bk:simulation-ready" &&
			msg.type !== "bk:snapshot-capabilities" &&
			msg.type !== "bk:snapshot-data" &&
			msg.type !== "bk:snapshot-restored" &&
			msg.type !== "bk:scene-interaction"
		) {
			return;
		}

		const sourceWindow = event.source;
		if (!sourceWindow) return;

		const simId = findSimIdForWindow(sourceWindow as Window);
		if (!simId) return;

		const r = runtime.get(simId);

		if (msg.type === "bk:scene-interaction") {
			if (!r || isSnapshotTransitioning(r)) return;
			if (msg.phase === "end") {
				const id = typeof msg.id === "string" ? msg.id : "";
				const prior = r.userInteractions?.get(id);
				r.userInteractions?.delete(id);
				if (prior) r.pendingInteraction = prior;
				return;
			}
			handleBranchingInteraction(r, "Moved in scene", false);
			const parsed = measurementInteractionSchema.safeParse({
				id: msg.id || snapshotRequestId(),
				label: msg.label || "Scene interaction",
			});
			if (!parsed.success) return;
			if (msg.phase === "start") {
				r.userInteractions ??= new Map();
				r.userInteractions.set(parsed.data.id, parsed.data);
			} else {
				r.pendingInteraction = parsed.data;
			}
			return;
		}

		if (msg.type === "bk:runtime-ready" || msg.type === "bk:simulation-ready") {
			sendVisibility(r);
			try {
				const readyTarget = r ? bkResolveSimIframe(r)?.contentWindow : null;
				readyTarget?.postMessage(
					{ type: "bk:snapshot-query-capabilities" },
					"*",
				);
			} catch {}
			return;
		}

		if (msg.type === "bk:snapshot-capabilities") {
			if (r) {
				r.supportsExactSnapshot = Boolean(
					msg.supported ?? msg.canRestoreExactState,
				);
				r.timeline?.setCapability(
					r.supportsExactSnapshot,
					typeof msg.reason === "string" ? msg.reason : undefined,
				);
				ensureCaptureButton(r);
			}
			return;
		}

		if (msg.type === "bk:snapshot-data") {
			if (r && typeof msg.id === "string") {
				const entry = r.pendingSnapshotRequests.get(msg.id);
				if (entry) {
					if (entry.generation !== (r.generation || 0)) {
						settleSnapshotRequest(r, msg.id, {
							success: false,
							isExact: false,
							cancelled: true,
							error: "Stale generation",
						});
						return;
					}
					settleSnapshotRequest(r, msg.id, {
						success: Boolean(msg.success),
						isExact: Boolean(msg.isExact),
						state: msg.state,
						telemetry: msg.telemetry as Record<string, unknown> | undefined,
						time: typeof msg.time === "number" ? msg.time : undefined,
						props: msg.props as Record<string, unknown> | undefined,
						imageDataUrl: validSnapshotImage(msg.imageDataUrl)
							? (msg.imageDataUrl as string)
							: undefined,
						imageError:
							typeof msg.imageError === "string"
								? msg.imageError.slice(0, 300)
								: undefined,
						error: typeof msg.error === "string" ? msg.error : undefined,
					});
				}
			}
			return;
		}

		if (msg.type === "bk:snapshot-restored") {
			if (r && typeof msg.id === "string") {
				const entry = r.pendingRestoreRequests.get(msg.id);
				if (entry) {
					if (
						entry.generation !== (r.generation || 0) ||
						entry.restoreSeq !== r.activeRestoreSeq
					) {
						settleRestoreRequest(r, msg.id, {
							success: false,
							isExact: false,
							cancelled: true,
							error: "Stale generation or superseded sequence",
						});
						return;
					}
					settleRestoreRequest(r, msg.id, {
						success: Boolean(msg.success && msg.isExact),
						isExact: Boolean(msg.isExact),
						time: typeof msg.time === "number" ? msg.time : undefined,
						props: msg.props as Record<string, unknown> | undefined,
						error: typeof msg.error === "string" ? msg.error : undefined,
					});
				}
			}
			return;
		}

		if (msg.type === "bk:telemetry-reset") {
			bkResetTelemetry(simId);
			return;
		}

		if (!msg.data || typeof msg.data !== "object") return;
		if (r && (isSnapshotTransitioning(r) || r.timeline?.isAtPast())) return;
		queueTelemetryUpdate(simId, msg.data as Record<string, unknown>);
	});

	document.addEventListener("bk:simulation-reset", (event) => {
		const id = (event as CustomEvent<{ id: string }>).detail?.id;
		if (id) bkResetTelemetry(id);
	});
}

export function bkInitTelemetry(): void {
	for (const id of runtime.keys()) clearRuntime(id);
	for (const state of simRegistry.values()) {
		if (state.rafId !== null) cancelAnimationFrame(state.rafId);
	}
	simRegistry.clear();
	const elements = Array.from(
		document.querySelectorAll(".bk-sim-telemetry-schema"),
	);
	elements.forEach((element, index) => {
		const figure = element.closest<SimulationFigureElement>(".bk-object");
		if (!figure) return;
		const schema = readScript<SimulationTelemetry>(
			figure,
			".bk-sim-telemetry-schema",
			{},
		);
		if (!Object.keys(schema).length) return;
		const id =
			figure.id || figure.getAttribute("data-telemetry-id") || `sim-${index}`;
		const title =
			figure.getAttribute("data-telemetry-title") ||
			figure.querySelector(".bk-object-title")?.textContent?.trim() ||
			"Interactive simulation";
		simRegistry.set(id, {
			id,
			title,
			figure,
			schema,
			pending: Object.create(null),
			values: Object.create(null),
			rafId: null,
		});
		const historySpecs = Object.keys(schema)
			.map((key) => {
				const result = customGraphSpec(schema, "time", key);
				return result.ok
					? { ...result.spec, key: `history:${encodeURIComponent(key)}` }
					: null;
			})
			.filter((item): item is NonNullable<typeof item> => Boolean(item));
		const r = {
			figure,
			schema,
			config: readScript<SimulationMeasurementsConfig>(
				figure,
				".bk-measurements-config",
				{},
			),
			iframe: figure.querySelector<HTMLIFrameElement>(
				".bk-embed-frame iframe, .bk-sim-preview iframe, iframe",
			),
			storageKey: `bk:measurements:${window.location.pathname}:${id}`,
			timers: new Set(),
			specs: measurementGraphSpecs(schema),
			historySpecs,
			lastToast: -Infinity,
			unreadValues: new Set(),
			unreadEvents: 0,
			controlValues: new Map(),
			pendingControls: new Map(),
			pendingSnapshotRequests: new Map(),
			pendingRestoreRequests: new Map(),
			flushTimer: null,
			viewRafId: null,
			lastFlush: 0,
		} as unknown as MeasurementRuntime;
		seedControls(r);
		r.preferences = readPreferences(r);
		for (const win of r.preferences.graphs) {
			if (!win.axes) continue;
			const result = customGraphSpec(schema, win.axes.x, win.axes.y);
			if (result.ok) {
				r.specs.push(result.spec);
				appendCustomGraphChoice(r, result.spec);
			}
		}
		savePreferences(r);
		const history = figure.querySelector<HTMLElement>(
			".bk-measurement-history",
		);
		if (history && r.config.timeline) {
			r.timeline = createMeasurementTimeline(history, {
				schema,
				storageKey: `${r.storageKey}:saved`,
				config:
					typeof r.config.timeline === "object" ? r.config.timeline : undefined,
				getVisibleKeys: () => r.preferences.visible,
				onSelect: (key) => focusMeasurement(r, key),
				onCompareBranch: (branchId) => {
					rememberBranchSamples(r);
					const branch = r.timeline
						?.getBranches()
						.find((entry) => entry.id === branchId);
					const data = r.branchSamples?.get(branchId);
					if (!branch || !data) return;
					r.graphs.setComparison({ label: branch.name, data });
					if (!r.graphs.getWindows().length && r.specs[0])
						r.graphs.open(r.specs[0].key);
				},
				onPreserveLive: () => preserveLiveSnapshot(r),
				onRestoreSnapshot: (snapshot) => restoreSimulationSnapshot(r, snapshot),
				onTransitionPendingChange: (pending) => {
					if (pending) figure.dataset.bkSnapshotTransition = "true";
					else delete figure.dataset.bkSnapshotTransition;
					syncCaptureButtonState(r);
				},
				canRestoreSnapshot: () => r.supportsExactSnapshot === true,
				getPlaybackState: () => r.figure.dataset.bkPlaybackState !== "paused",
			});
		}
		const notices = figure.querySelector(".bk-measurement-notifications");
		if (notices) figure.append(notices);
		r.resize = () => positionNotifications(r);
		window.addEventListener("resize", r.resize);
		figure.querySelector(".bk-measurement-graph-panel")?.remove();
		r.graphs = createMeasurementGraphWorkspace({
			figure,
			simId: id,
			specs: r.specs,
			initialWindows: r.preferences.graphs,
			onWindowsChange: (states) => {
				r.preferences.graphs = states;
				savePreferences(r);
				syncGraphActions(r);
			},
		});
		syncVisibility(r);
		syncGraphActions(r);
		ensureCaptureButton(r);
		r.load = () => {
			cancelAllPendingRequests(r, "Iframe reloaded");
			bkResetTelemetry(id);
			try {
				bkResolveSimIframe(r)?.contentWindow?.postMessage(
					{ type: "bk:snapshot-query-capabilities" },
					"*",
				);
			} catch {}
		};
		bkResolveSimIframe(r)?.addEventListener("load", r.load);
		r.graphs.onCursorChange((time) => r.timeline?.setInspectedTime(time));
		r.click = (event: Event) => {
			if ((event.target as Element).closest("[data-bk-back-live]")) {
				void r.timeline?.returnToPresent();
				return;
			}
			const action = (event.target as Element).closest<HTMLElement>(
				"[data-bk-action], [data-bk-preset]",
			);
			if (action && figure.contains(action)) {
				const isButton =
					(typeof HTMLButtonElement !== "undefined" &&
						action instanceof HTMLButtonElement) ||
					action.tagName === "BUTTON";
				const isDisabled =
					(isButton && (action as HTMLButtonElement).disabled) ||
					action.getAttribute("aria-disabled") === "true";
				if (action.hasAttribute("data-bk-preset")) {
					let presetProps: Record<string, unknown> = {};
					if (action.dataset.bkPresetProps) {
						try {
							presetProps = JSON.parse(action.dataset.bkPresetProps);
						} catch {}
					}
					if (!isDisabled && !arePropsEqual(r.controlValues, presetProps)) {
						handleBranchingInteraction(
							r,
							action.textContent?.trim() || "Preset changed",
						);
						markUserChange(r, action.textContent?.trim() || "Preset changed");
						for (const [key, value] of Object.entries(presetProps))
							r.controlValues.set(key, value);
					}
				} else if (!isDisabled) {
					handleBranchingInteraction(r, action.textContent?.trim() || "Action");
					markUserChange(r, action.textContent?.trim() || "Action");
				}
			}
			const removePlot = (event.target as Element).closest<HTMLElement>(
				"[data-remove-custom-graph]",
			);
			if (removePlot) {
				const key = removePlot.dataset.removeCustomGraph || "";
				if (!key.startsWith("custom:")) return;
				r.graphs.remove(key);
				delete r.samples[key];
				delete r.latest[key];
				for (const data of r.branchSamples?.values() || []) delete data[key];
				removePlot.closest(".bk-custom-graph-item")?.remove();
				r.figure
					.querySelector<HTMLElement>("[data-create-graph]")
					?.focus({ preventScroll: true });
				return;
			}
			if ((event.target as Element).closest("[data-export-timeline]")) {
				exportTimeline(r);
				return;
			}
			if ((event.target as Element).closest("[data-create-graph]")) {
				createCustomGraph(r);
				return;
			}
			const button = (event.target as Element).closest<HTMLElement>(
				"[data-measurement-toggle], [data-measurement-graph], .bk-timeline-return-btn, [data-bk-capture-snapshot], [data-bk-continue-snapshot], .bk-timeline-continue-btn",
			);
			if (!button || !figure.contains(button)) return;
			if (
				button.matches(
					"[data-bk-capture-snapshot], [data-bk-capture-snapshot] *",
				)
			) {
				if (!(button as HTMLButtonElement).disabled) {
					captureManualSnapshot(r);
				}
				return;
			}
			if (
				button.matches(
					"[data-bk-continue-snapshot], .bk-timeline-continue-btn, [data-bk-continue-snapshot] *, .bk-timeline-continue-btn *",
				)
			) {
				handleBranchingInteraction(r, "Continuation");
				return;
			}
			if (button.classList.contains("bk-timeline-return-btn")) return;
			const key = button.dataset.measurementToggle;
			if (key) updateVisibility(r, key);
			const graph = button.dataset.measurementGraph;
			if (graph && r.specs.some((spec) => spec.key === graph)) {
				if (r.preferences.graphs.some((win) => win.key === graph))
					r.graphs.close(graph);
				else r.graphs.open(graph);
			}
		};
		r.input = (event: Event) => {
			const input = (event.target as Element).closest<
				HTMLInputElement | HTMLSelectElement
			>("[data-bk-prop], [data-bk-sync]");
			if (input && figure.contains(input)) {
				const key = input.dataset.bkProp || input.dataset.bkSync || "";
				const val = readControl(input);
				const prevVal = r.controlValues.get(key);
				if (prevVal !== val && String(prevVal) !== String(val)) {
					const label =
						input
							.closest("label, .bk-sim-segmented")
							?.querySelector("span")
							?.textContent?.trim() || key;
					handleBranchingInteraction(r, `${label} changed`);
					markUserChange(r, `${label} changed`);
				}
				r.controlValues.set(key, val);
			} else {
				const presetSelect = (
					event.target as Element
				).closest<HTMLSelectElement>("[data-bk-preset-select]");
				if (
					presetSelect &&
					figure.contains(presetSelect) &&
					presetSelect.value
				) {
					const opt =
						presetSelect.selectedOptions?.[0] ||
						presetSelect.options[presetSelect.selectedIndex];
					let presetProps: Record<string, unknown> = {};
					if (opt?.dataset.bkPresetProps) {
						try {
							presetProps = JSON.parse(opt.dataset.bkPresetProps);
						} catch {}
					}
					if (!arePropsEqual(r.controlValues, presetProps)) {
						presetSelect.dataset.bkCurrentPreset = presetSelect.value;
						handleBranchingInteraction(r, "Preset changed");
						markUserChange(r, "Preset changed");
						for (const [key, value] of Object.entries(presetProps))
							r.controlValues.set(key, value);
					}
				}
			}
		};
		figure.addEventListener("click", r.click);
		figure.addEventListener("input", r.input);
		figure.addEventListener("change", r.input);
		r.snapshotViewListener = (event: Event) => {
			const detail = (event as CustomEvent<{ viewing: boolean; time?: number }>)
				.detail;
			if (typeof detail?.viewing !== "boolean") return;
			const { viewing, time } = detail;
			if (viewing) {
				r.figure.querySelector<HTMLFormElement>(".bk-capture-name")?.remove();
			} else {
				delete r.figure.dataset.bkPausedSnapshot;
				r.started = Date.now() - r.time * 1000;
			}
			r.graphs.reset();
			r.graphs.update(graphData(r));
			r.graphs.setCursor(viewing ? (time ?? null) : null);
		};
		figure.addEventListener("bk:snapshot-view-change", r.snapshotViewListener);
		r.continueListener = () => {
			delete r.figure.dataset.bkPausedSnapshot;
			r.timeline?.continueFromSnapshot();
		};
		figure.addEventListener("bk:snapshot-continue", r.continueListener);
		r.captureRequestListener = () => {
			captureManualSnapshot(r);
		};
		figure.addEventListener(
			"bk:capture-snapshot-request",
			r.captureRequestListener,
		);
		r.observer = new MutationObserver((entries) => {
			if (
				figure.dataset.bkPlaybackState === "playing" &&
				entries.some(
					(entry) =>
						entry.target === figure &&
						entry.attributeName === "data-bk-playback-state",
				)
			) {
				r.started = Date.now() - r.time * 1000;
			}
			if (
				!entries.some(
					(entry) =>
						entry.target === figure || entry.attributeName === "aria-selected",
				)
			) {
				return;
			}
			for (const kind of ["telemetry", "timeline"] as const) {
				if (
					figure
						.querySelector(`[role="tab"][aria-controls$="-panel-${kind}"]`)
						?.getAttribute("aria-selected") === "true"
				) {
					if (kind === "telemetry") r.unreadValues.clear();
					else r.unreadEvents = 0;
					syncBadge(r, kind);
				}
			}
			const selected = figure
				.querySelector('[role="tab"][aria-selected="true"]')
				?.getAttribute("aria-controls");
			const tab = selected?.endsWith("-timeline")
				? "timeline"
				: selected?.endsWith("-telemetry")
					? "telemetry"
					: selected?.endsWith("-graphs")
						? "graphs"
						: selected?.endsWith("-controls")
							? "controls"
							: undefined;
			if (tab && r.preferences.tab !== tab) {
				r.preferences.tab = tab;
				savePreferences(r);
			}
			positionNotifications(r);
			flushViews(r);
		});
		r.observer.observe(figure, {
			subtree: true,
			attributes: true,
			attributeFilter: ["aria-selected", "class", "data-bk-playback-state"],
		});
		runtime.set(id, r);
		resetRuntime(id);
		if (r.preferences.tab) bkSelectInspectorTab(figure, r.preferences.tab);
	});
	const docButton = document.getElementById("bk-doc-telemetry-btn");
	if (docButton && simRegistry.size === 0) docButton.hidden = true;
}
