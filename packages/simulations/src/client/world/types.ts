export interface WorldFigureElement extends HTMLElement {
	fullscreenEl?: WorldFullscreenElement | null;
	__isGravityWarped?: boolean;
}

export interface WorldFullscreenElement extends HTMLElement {
	__figure?: WorldFigureElement | null;
}

export interface WorldTransitionTraverseParams {
	fullscreen: WorldFullscreenElement;
	slot: HTMLElement;
	flightCanvas: HTMLCanvasElement;
	portal: HTMLElement;
	startRect: DOMRect;
	onComplete: () => void;
}

export interface WorldTransitionExitParams {
	fullscreen: WorldFullscreenElement;
	slot: HTMLElement;
	flightCanvas: HTMLCanvasElement;
	portal: HTMLElement;
	endRect: DOMRect;
	onComplete: () => void;
}

export interface WorldPortalData {
	figure: WorldFigureElement;
	portal: HTMLElement;
	canvas: HTMLCanvasElement | null;
	ctx: CanvasRenderingContext2D | null;
	stage: Element | null;
	isVisible: boolean;
	animId: number | null;
	rotation: number;
	chargeProgress: number;
	targetProgress: number;
	isHolding: boolean;
	isTraversing: boolean;
	traverseStartTime: number;
	holdStartTime: number;
	mouse: { x: number; y: number; targetX: number; targetY: number };
	width: number;
	height: number;
	dpr: number;
	transition: WorldTransition;
	accentRgb?: [number, number, number] | null;
	lastThemeCheck?: number;
	throatStars?: Array<{
		nx: number;
		ny: number;
		depth: number;
		size: number;
		color: string;
		alpha: number;
		twinkleSpeed: number;
		twinklePhase: number;
		isCross: boolean;
	}>;
	exoticFilaments?: Array<{
		rRatio: number;
		angle: number;
		arcLen: number;
		baseSpeed: number;
		width: number;
		alpha: number;
		isCyan: boolean;
	}>;
	quantumSparks?: Array<{
		rRatio: number;
		angle: number;
		speed: number;
		size: number;
		alpha: number;
	}>;
	dischargeArcs?: unknown[];
	nextArcTime?: number;
	activeArc?: { pts: Array<{ x: number; y: number }>; alpha: number };
	accretionBands?: Array<{
		rRatio: number;
		angle: number;
		arcLen: number;
		speed: number;
		width: number;
		alpha: number;
		isHotCore: boolean;
	}>;
	pixelStars?: Array<{
		nx: number;
		ny: number;
		gx?: number;
		gy?: number;
		isCross: boolean;
		blinkSpeed: number;
		phase: number;
	}>;
	pixelMotes?: Array<{
		x: number;
		y: number;
		speedY: number;
		swaySpeed: number;
		swayAmp: number;
		phase: number;
		colorIdx: number;
	}>;
	pixelCubes?: Array<{
		angle: number;
		speed: number;
		dist: number;
		size: number;
	}>;
	resetHold: () => void;
	resize: () => void;
	startLoop: () => void;
	stopLoop: () => void;
	update: (time: number, dt: number) => void;
	initiateTraversal: () => void;
	destroy?: () => void;
}

export interface WorldTransition {
	id: string;
	initInline?: (portalData: WorldPortalData) => void;
	renderInline?: (
		portalData: WorldPortalData,
		time: number,
		dt: number,
	) => void;
	traverse?: (params: WorldTransitionTraverseParams) => void;
	exit?: (params: WorldTransitionExitParams) => void;
}
