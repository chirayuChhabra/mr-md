export type BlockAccent =
	| "neutral"
	| "blue"
	| "teal"
	| "amber"
	| "rose"
	| "violet";

export interface CaptionedBlock {
	label?: string;
	caption?: string;
}

export interface NavItem {
	id: string;
	label: string;
	kind: "heading" | "section" | "quiz" | "simulation";
}

export interface BuildOptions {
	isDev?: boolean;
	outDir?: string;
	contentBase?: string;
	contentRoot?: string;
	strict?: boolean;
	standalone?: boolean;
}

export interface SimulationAction {
	label: string;
	color?: "accent" | "neutral" | "red" | "green" | "amber";
}

export interface SimulationPreset {
	label: string;
	props: Record<string, string | number | boolean>;
}

export interface SimulationControlOption {
	label: string;
	value: string | number | boolean;
}

export interface SimulationControl {
	type?: "range" | "number" | "text" | "boolean" | "select" | "segmented";
	label?: string;
	min?: number;
	max?: number;
	step?: number;
	unit?: string;
	options?: Array<SimulationControlOption>;
	advanced?: boolean;
	group?: string;
}

export type MeasurementCondition =
	| { op: "gt" | "gte" | "lt" | "lte"; value: number }
	| { op: "eq" | "neq"; value: number | string | boolean };

export type MeasurementTone =
	| "neutral"
	| "accent"
	| "success"
	| "warning"
	| "danger";

export interface MeasurementGraphOptions {
	label?: string;
	x?: { key?: string; label?: string; unit?: string };
	y?: { label?: string; unit?: string };
}

export interface SimulationTimelineConfig {
	start?: boolean;
	present?: boolean;
	controls?: boolean;
	capture?: boolean;
}

export interface SimulationMeasurementsConfig {
	visible?: string[];
	graphs?: Array<{
		key: string;
		minimized?: boolean;
		x?: number;
		y?: number;
		width?: number;
		height?: number;
	}>;
	initialTab?: "controls" | "telemetry" | "timeline" | "graphs";
	notifications?: {
		enabled?: boolean;
		minInterval?: number;
		duration?: number;
		maxVisible?: number;
	};
	timeline?: boolean | SimulationTimelineConfig;
}

export interface MeasurementState {
	when: MeasurementCondition;
	tone: MeasurementTone;
	label?: string;
}

export interface SimulationSaveStateRule {
	id: string;
	name: string;
	when: MeasurementCondition;
	once?: boolean;
	cooldown?: number;
}

export interface MeasurementNotification {
	id: string;
	when: MeasurementCondition;
	message: string;
	once?: boolean;
	cooldown?: number;
	tone?: MeasurementTone;
	toast?: boolean;
}

export interface SimulationTelemetryItem {
	label?: string;
	unit?: string;
	precision?: number;
	group?: string;
	description?: string;
	display?: "metric" | "status" | "row";
	states?: MeasurementState[];
	notifications?: MeasurementNotification[];
	saveStates?: SimulationSaveStateRule[];
	graph?: boolean | MeasurementGraphOptions;
	scene?: string;
	changeThreshold?: number;
}

export type SimulationTelemetry = Record<string, SimulationTelemetryItem>;

export type WorldPortalType = "minimal" | "wormhole" | "pixel";

export interface SimulationStep {
	id?: string;
	title?: string;
	target?: string;
	badge?: string;
	instruction?: string;
	prompt?: string;
	voice?: string;
	feedback?: string;
	hint?: string;
	audio?: string;
	initialProps?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
}

export interface SimulationBlock extends CaptionedBlock {
	open?: "workspace";
	type: "simulation";
	src: string;
	props?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
	actions?: Record<string, SimulationAction>;
	presets?: Record<string, SimulationPreset>;
	advancedControls?: string[];
	telemetry?: SimulationTelemetry;
	measurements?: SimulationMeasurementsConfig;
	dependencies?: string[];
	height?: number;
	controls?: "interactive" | "observe";
	accent?: BlockAccent;
}

export interface WorldBlock extends CaptionedBlock {
	type: "world";
	src: string;
	props?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
	actions?: Record<string, SimulationAction>;
	presets?: Record<string, SimulationPreset>;
	advancedControls?: string[];
	telemetry?: SimulationTelemetry;
	measurements?: SimulationMeasurementsConfig;
	dependencies?: string[];
	height?: number;
	accent?: BlockAccent;
	portal?: WorldPortalType;
}

export interface AnimationBlock extends CaptionedBlock {
	type: "animation";
	src: string;
	loop?: boolean;
	height?: number;
	accent?: BlockAccent;
}

export interface StepsBlock extends CaptionedBlock {
	type: "steps";
	src: string;
	steps?: SimulationStep[];
	props?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
	actions?: Record<string, SimulationAction>;
	presets?: Record<string, SimulationPreset>;
	advancedControls?: string[];
	telemetry?: SimulationTelemetry;
	measurements?: SimulationMeasurementsConfig;
	height?: number;
	accent?: BlockAccent;
	dependencies?: string[];
	kicker?: string;
	voice?: boolean | string;
	audio?: boolean | string;
}

export interface SimulationOptions {
	open?: "workspace";
	props?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
	actions?: Record<string, SimulationAction>;
	presets?: Record<string, SimulationPreset>;
	advancedControls?: string[];
	telemetry?: SimulationTelemetry;
	measurements?: SimulationMeasurementsConfig;
	timeline?: boolean | SimulationTimelineConfig;
	height?: number;
	label?: string;
	caption?: string;
	controls?: SimulationBlock["controls"];
	accent?: BlockAccent;
}

export type SimulationType = "block" | "steps" | "world" | string;

export interface SimulationConfig extends SimulationOptions {
	type?: SimulationType;
	portal?: WorldPortalType;
	steps?: SimulationStep[];
	kicker?: string;
	dependencies?: string[];
	voice?: boolean | string;
	audio?: boolean | string;
}

export interface StepsOptions {
	steps?: SimulationStep[];
	props?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
	actions?: Record<string, SimulationAction>;
	presets?: Record<string, SimulationPreset>;
	advancedControls?: string[];
	telemetry?: SimulationTelemetry;
	measurements?: SimulationMeasurementsConfig;
	timeline?: boolean | SimulationTimelineConfig;
	height?: number;
	label?: string;
	caption?: string;
	accent?: BlockAccent;
	kicker?: string;
	voice?: boolean | string;
	audio?: boolean | string;
}

export interface StepsConfig extends StepsOptions {
	type?: SimulationType;
	dependencies?: string[];
}

export interface WorldOptions {
	props?: Record<string, unknown>;
	tunables?: Record<string, SimulationControl>;
	actions?: Record<string, SimulationAction>;
	presets?: Record<string, SimulationPreset>;
	advancedControls?: string[];
	telemetry?: SimulationTelemetry;
	measurements?: SimulationMeasurementsConfig;
	timeline?: boolean | SimulationTimelineConfig;
	height?: number;
	label?: string;
	caption?: string;
	accent?: BlockAccent;
	portal?: WorldPortalType;
}

export interface WorldConfig extends WorldOptions {
	dependencies?: string[];
	type?: "world";
	portal?: WorldPortalType;
}

export interface AnimationOptions {
	loop?: boolean;
	height?: number;
	label?: string;
	caption?: string;
	accent?: BlockAccent;
}

export interface SimulationSnapshotCapabilities {
	exactState: boolean;
	customProps: boolean;
	reason?: string;
}

export interface SimulationInteraction {
	id: string;
	label: string;
}

export interface SimulationMeasurementPoint {
	sampleId?: number;
	interaction?: SimulationInteraction;
	time: number;
	x: number;
	y: number;
	branchId?: string;
}

export interface SimulationSnapshot<TState = unknown> {
	measurementHistory?: Record<string, SimulationMeasurementPoint[]>;
	imageDataUrl?: string;
	id: string;
	simId?: string;
	branchId?: string;
	time: number;
	timestamp: number;
	label: string;
	props: Record<string, unknown>;
	telemetry: Record<string, unknown>;
	state?: TState;
	isExact: boolean;
	parentSnapshotId?: string | null;
}

export type SimulationHostToIframeMessage =
	| { type: "bk:measurement-focus"; key: string | null; scene?: string }
	| {
			type: "bk:measurement-visibility";
			measurements: Array<{ key: string; scene: string }>;
	  }
	| { type: "bk:play" }
	| { type: "bk:pause" }
	| { type: "bk:sim-play-state"; playing: boolean }
	| { type: "bk:set-props"; props: Record<string, unknown> }
	| { type: "bk:action"; action: string }
	| { type: "bk:reset"; props: Record<string, unknown>; playing?: boolean }
	| { type: "bk:runtime-query" }
	| {
			type: "bk:steps-set-step";
			stepIndex: number;
			step?: unknown;
			props?: Record<string, unknown>;
			replaceProps?: boolean;
	  }
	| {
			type: "bk:steps-reset-step";
			stepIndex: number;
			props?: Record<string, unknown>;
			replaceProps?: boolean;
	  }
	| { type: "bk:theme-sync"; state: unknown }
	| { type: "bk:world-enter" }
	| { type: "bk:world-exit" }
	| { type: "bk:world-reset-camera" }
	| { type: "bk:snapshot-query-capabilities" }
	| {
			type: "bk:snapshot-capture";
			id: string;
			time?: number;
			label?: string;
			includeImage?: boolean;
	  }
	| {
			type: "bk:snapshot-restore";
			id: string;
			snapshot: SimulationSnapshot;
			resumePlayback?: boolean;
	  };

export type SimulationIframeToHostMessage =
	| { type: "bk:runtime-ready"; reset?: boolean }
	| { type: "bk:reset-complete" }
	| { type: "bk:telemetry"; data: Record<string, unknown> }
	| { type: "bk:telemetry-reset" }
	| { type: "bk:request-theme" }
	| { type: "bk:workspace-close" }
	| { type: "bk:workspace-focus"; direction: "forward" | "backward" }
	| { type: "bk:steps-ready" }
	| { type: "bk:steps-user-interacted" }
	| { type: "bk:steps-complete"; stepIndex?: number; feedback?: string }
	| {
			type: "bk:workspace-keydown";
			key: string;
			repeat?: boolean;
			ctrlKey?: boolean;
			altKey?: boolean;
			metaKey?: boolean;
	  }
	| { type: "bk:mousemove"; clientX: number; clientY: number }
	| { type: "bk:world-exit" }
	| {
			type: "bk:scene-interaction";
			phase?: "start" | "end";
			id?: string;
			label?: string;
	  }
	| {
			type: "bk:snapshot-capabilities";
			supported: boolean;
			capabilities?: SimulationSnapshotCapabilities;
			reason?: string;
	  }
	| {
			type: "bk:snapshot-data";
			imageDataUrl?: string;
			imageError?: string;
			telemetry?: Record<string, unknown>;
			id: string;
			success: boolean;
			isExact: boolean;
			state?: unknown;
			props?: Record<string, unknown>;
			time?: number;
			error?: string;
	  }
	| {
			type: "bk:snapshot-restored";
			id: string;
			success: boolean;
			isExact: boolean;
			time?: number;
			props?: Record<string, unknown>;
			error?: string;
	  };

export type SimulationMessage =
	| SimulationHostToIframeMessage
	| SimulationIframeToHostMessage;
