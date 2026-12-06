import type {
	SimulationMeasurementsConfig,
	SimulationTelemetry,
	SimulationTelemetryItem,
} from "../../types.js";
import type {
	createMeasurementGraphWorkspace,
	MeasurementGraphPoint,
	MeasurementGraphWindowState,
	measurementGraphSpecs,
} from "../measurement/graphs.js";
import type { createMeasurementTimeline } from "../measurement/timeline.js";
import type { SimulationFigureElement } from "../shared/contracts.js";

export interface SimulationState {
	id: string;
	title: string;
	figure: Element;
	schema: SimulationTelemetry;
	pending: Record<string, unknown>;
	values: Record<string, unknown>;
	rafId: number | null;
}

export interface Preferences {
	version: 2;
	visible: string[];
	graphs: MeasurementGraphWindowState[];
	tab?: "controls" | "telemetry" | "timeline" | "graphs";
}

export interface PendingControl {
	from: unknown;
	to: unknown;
	time: number;
	label: string;
	unit: string;
	timer: ReturnType<typeof setTimeout>;
}

export interface SnapshotSettlement {
	imageDataUrl?: string;
	imageError?: string;
	success: boolean;
	isExact?: boolean;
	cancelled?: boolean;
	error?: string;
	state?: unknown;
	telemetry?: Record<string, unknown>;
	time?: number;
	props?: Record<string, unknown>;
}

export interface RestoreSettlement {
	success: boolean;
	isExact?: boolean;
	cancelled?: boolean;
	error?: string;
	time?: number;
	props?: Record<string, unknown>;
}

export interface PendingSnapshotRequestEntry {
	id: string;
	generation: number;
	branchId?: string;
	kind: "capture" | "preserve" | "event";
	resolve: (data: SnapshotSettlement) => void;
	timer?: ReturnType<typeof setTimeout>;
}

export interface PendingRestoreRequestEntry {
	id: string;
	generation: number;
	restoreSeq: number;
	resolve: (data: RestoreSettlement) => void;
	timer?: ReturnType<typeof setTimeout>;
}

export interface MeasurementRuntime {
	sampleSequence?: number;
	userInteractions?: Map<string, { id: string; label: string }>;
	pendingInteraction?: { id: string; label: string };
	figure: SimulationFigureElement;
	schema: SimulationTelemetry;
	config: SimulationMeasurementsConfig;
	iframe: HTMLIFrameElement | null;
	storageKey: string;
	preferences: Preferences;
	graphs: ReturnType<typeof createMeasurementGraphWorkspace>;
	timeline?: ReturnType<typeof createMeasurementTimeline>;
	specs: ReturnType<typeof measurementGraphSpecs>;
	historySpecs: ReturnType<typeof measurementGraphSpecs>;
	timers: Set<ReturnType<typeof setTimeout>>;
	observer?: MutationObserver;
	click?: (event: Event) => void;
	input?: (event: Event) => void;
	load?: () => void;
	resize?: () => void;
	started: number;
	hasStarted: boolean;
	time: number;
	values: Record<string, unknown>;
	previous: Record<string, unknown>;
	rules: Record<string, { match: boolean; fired: boolean; last: number }>;
	samples: Record<string, MeasurementGraphPoint[]>;
	sampleBranchId?: string;
	branchSamples?: Map<string, Record<string, MeasurementGraphPoint[]>>;
	latest: Record<string, MeasurementGraphPoint>;
	lastFlush: number;
	flushTimer: ReturnType<typeof setTimeout> | null;
	viewRafId: number | null;
	lastToast: number;
	unreadValues: Set<string>;
	unreadEvents: number;
	controlValues: Map<string, unknown>;
	pendingControls: Map<string, PendingControl>;
	supportsExactSnapshot?: boolean | null;
	pendingSnapshotRequests: Map<string, PendingSnapshotRequestEntry>;
	pendingRestoreRequests: Map<string, PendingRestoreRequestEntry>;
	branchListener?: (event: Event) => void;
	snapshotViewListener?: (event: Event) => void;
	inFlightManualCapture?: boolean;
	continueListener?: (event: Event) => void;
	captureRequestListener?: (event: Event) => void;
	generation?: number;
	restoreSequence?: number;
	activeRestoreSeq?: number;
}

export const simRegistry = new Map<string, SimulationState>();
export const runtime = new Map<string, MeasurementRuntime>();
export const preferenceMemory = new Map<string, Preferences>();

let snapshotRequestSequence = 0;

export function snapshotRequestId(): string {
	return (
		globalThis.crypto?.randomUUID?.() ??
		`${Date.now()}-${++snapshotRequestSequence}`
	);
}

export function getSafeCssSelectorKey(key: string): string {
	return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(key) : key;
}

export function bkResolveSimIframe(
	r: Pick<MeasurementRuntime, "figure" | "iframe">,
): HTMLIFrameElement | null {
	if (r.iframe?.isConnected) return r.iframe;
	const found = r.figure.querySelector<HTMLIFrameElement>(
		".bk-embed-frame iframe, .bk-sim-preview iframe, iframe",
	);
	r.iframe = found;
	return found;
}

export function readScript<T>(
	figure: Element,
	selector: string,
	fallback: T,
): T {
	try {
		const value = JSON.parse(
			figure.querySelector(selector)?.textContent || "null",
		);
		return value && typeof value === "object" && !Array.isArray(value)
			? (value as T)
			: fallback;
	} catch {
		return fallback;
	}
}

export function equalPropValue(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) return true;
	if (!left || !right || typeof left !== "object" || typeof right !== "object")
		return false;
	if (Array.isArray(left) !== Array.isArray(right)) return false;
	const keys = Object.keys(left);
	return (
		keys.length === Object.keys(right).length &&
		keys.every(
			(key) =>
				Object.hasOwn(right, key) &&
				equalPropValue(
					(left as Record<string, unknown>)[key],
					(right as Record<string, unknown>)[key],
				),
		)
	);
}

export function arePropsEqual(
	current: Map<string, unknown> | Record<string, unknown> | undefined,
	targetProps: Record<string, unknown> | undefined,
): boolean {
	if (!targetProps || typeof targetProps !== "object") return true;
	const entries = Object.entries(targetProps);
	if (!entries.length) return true;
	if (!current) return false;
	return entries.every(([key, value]) =>
		equalPropValue(
			current instanceof Map ? current.get(key) : current[key],
			value,
		),
	);
}

export function isSnapshotTransitioning(r: MeasurementRuntime): boolean {
	return (
		r.activeRestoreSeq !== undefined || Boolean(r.timeline?.isTransitioning?.())
	);
}

export function markUserChange(r: MeasurementRuntime, label: string): void {
	r.pendingInteraction = {
		id: snapshotRequestId(),
		label: label.trim().slice(0, 120) || "User change",
	};
}

export function currentInteraction(r: MeasurementRuntime) {
	return (
		Array.from(r.userInteractions?.values() || []).at(-1) ||
		r.pendingInteraction
	);
}

const telemetryNumber = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 4,
});

export function formatTelemetryValue(
	val: unknown,
	schema?: SimulationTelemetryItem,
): string {
	if (
		val === undefined ||
		val === null ||
		val === "" ||
		(typeof val === "number" && !Number.isFinite(val))
	) {
		return "—";
	}

	if (typeof val === "number") {
		const precision = schema?.precision;
		if (typeof precision === "number" && Number.isFinite(precision)) {
			const clamped = Math.min(Math.max(0, Math.floor(precision)), 20);
			try {
				return val.toFixed(clamped);
			} catch {
				return telemetryNumber.format(val);
			}
		}
		return telemetryNumber.format(val);
	}

	if (typeof val === "boolean") {
		return val ? "Yes" : "No";
	}

	if (typeof val === "object") {
		return "—";
	}

	return String(val);
}
