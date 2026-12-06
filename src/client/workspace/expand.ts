import { bkIsPhone } from "../device.js";
import { lessonHistory } from "../lesson-history.js";
import {
	attachExpandedHeader,
	hideWorkspaceSidebar,
	isolateWorkspace,
	modalAttributes,
	restoreBackground,
	restoreHeader,
	restoreModal,
	restoreWorkspaceSidebar,
} from "./isolation.js";
import {
	bkSyncLabPauseOverlay,
	ensurePlaybackControls,
	setPreviewActive,
} from "./playback.js";
import {
	bkSelectInspectorTab,
	type InspectorTabKey,
	inspectorTabMemory,
} from "./tabs.js";

export interface LabExpansionOptions {
	focusReturn?: HTMLElement;
	defaultTab?: InspectorTabKey;
}

const EXPAND_ICON =
	'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';

let savedMainScroll: number | null = null;
let savedScrollY: number | null = null;
let savedFocusEl: HTMLElement | null = null;
let activeExpandedSimId: string | null = null;
let savedOverflow: string | null = null;
let stateDocument: Document | null = null;

function syncMultiSimPickers(_currentSimId: string): void {
	document.querySelectorAll(".bk-expanded-sim-picker").forEach((picker) => {
		picker.setAttribute("hidden", "");
		picker.replaceChildren();
	});
}

function restoreLabEntry(btn: HTMLElement): void {
	const isLab = btn.hasAttribute?.("data-bk-lab-entry");
	btn.innerHTML = EXPAND_ICON + (isLab ? "<span>Open lab</span>" : "");
	btn.setAttribute("aria-label", isLab ? "Open lab" : "Expand Lab");
	btn.title = isLab ? "Open lab" : "Expand Lab";
}

function resetExpandedFigure(obj: HTMLElement): void {
	setPreviewActive(obj, false);
	restoreModal(obj);
	obj.classList.remove("bk-object--maximized");
	obj.classList.remove("bk-object--expanded");
	bkSyncLabPauseOverlay(obj);
	obj.querySelectorAll<HTMLDetailsElement>(".bk-sim-advanced").forEach((d) => {
		d.open = false;
	});
	const btn = obj.querySelector<HTMLElement>(".bk-object-maximize");
	if (btn) restoreLabEntry(btn);
}

/**
 * Expand a simulation into the full-window expanded lab workspace.
 * Preserves live iframe state, active values, and saves scroll & focus for exit.
 */
export function bkExpandLab(
	target: Element | string,
	options?: LabExpansionOptions,
): void {
	if (bkIsPhone()) return;

	const figure =
		typeof target === "string"
			? document.getElementById(target)
			: (target.closest?.(".bk-object") as HTMLElement) ||
				(target as HTMLElement);

	if (!figure) return;
	if (stateDocument !== document) {
		restoreWorkspaceSidebar();
		restoreBackground();
		modalAttributes.clear();
		savedMainScroll = null;
		savedOverflow = null;
		savedScrollY = null;
		savedFocusEl = null;
		stateDocument = document;
	}

	lessonHistory().openTransient({
		kind: "lab",
		close: () => bkCollapseLab(true),
	});

	if (savedScrollY === null) {
		savedScrollY =
			window.scrollY ||
			window.pageYOffset ||
			document?.documentElement?.scrollTop ||
			0;
	}

	if (!savedFocusEl) {
		if (options?.focusReturn) {
			savedFocusEl = options.focusReturn;
		} else if (
			typeof HTMLElement !== "undefined" &&
			document.activeElement instanceof HTMLElement
		) {
			savedFocusEl = document.activeElement;
		} else if (document.activeElement) {
			savedFocusEl = document.activeElement as HTMLElement;
		}
	}

	if (savedMainScroll === null) {
		savedMainScroll = document.querySelector?.(".bk-main")?.scrollTop ?? 0;
	}
	restoreHeader();

	document
		.querySelectorAll<HTMLElement>(".bk-object--maximized")
		.forEach((obj) => {
			if (obj !== figure) resetExpandedFigure(obj);
		});

	const topbar = attachExpandedHeader(figure, () => bkCollapseLab());
	hideWorkspaceSidebar();
	isolateWorkspace(figure);
	ensurePlaybackControls(figure);
	figure.classList.add("bk-object--maximized");
	figure.classList.add("bk-object--expanded");
	setPreviewActive(figure, true);
	bkSyncLabPauseOverlay(figure);
	figure
		.querySelector("iframe")
		?.contentWindow?.postMessage({ type: "bk:runtime-query" }, "*");
	if (savedOverflow === null) savedOverflow = document.body.style.overflow;
	document.body.style.overflow = "hidden";
	document.body.classList.add("bk-expanded-lab-active");

	const simId = figure.id || figure.getAttribute("data-telemetry-id") || "";
	activeExpandedSimId = simId;

	const btn = figure.querySelector<HTMLElement>(".bk-object-maximize");
	if (btn && !topbar) {
		btn.innerHTML = "&times;";
		btn.setAttribute("aria-label", "Exit expanded view");
		btn.title = "Exit expanded view (Esc)";
	}

	const topbarBtn = document.getElementById("bk-doc-telemetry-btn");
	if (topbarBtn) {
		topbarBtn.setAttribute("aria-expanded", "true");
		topbarBtn.classList.add("is-active");
	}

	syncMultiSimPickers(simId);

	const rememberedTab = inspectorTabMemory.get(figure);
	const defaultTab =
		rememberedTab === "telemetry" ||
		rememberedTab === "timeline" ||
		rememberedTab === "graphs"
			? rememberedTab
			: "controls";
	bkSelectInspectorTab(figure, options?.defaultTab || defaultTab);

	figure
		.querySelectorAll<HTMLDetailsElement>(".bk-sim-advanced")
		.forEach((details) => {
			details.open = true;
		});

	figure.focus?.({ preventScroll: true });
}

/**
 * Collapse the expanded lab workspace and restore normal inline layout,
 * exact prior document scroll, and prior input focus.
 */
export function bkCollapseLab(fromNavigation = false): void {
	const maximizedObjects = document.querySelectorAll<HTMLElement>(
		".bk-object--maximized",
	);
	if (maximizedObjects.length === 0 && savedOverflow === null) return;

	maximizedObjects.forEach(resetExpandedFigure);

	if (fromNavigation) lessonHistory().forgetTransient("lab");
	else lessonHistory().dismissTransient("lab");
	for (const figure of modalAttributes.keys()) restoreModal(figure);
	restoreHeader();
	restoreBackground();
	restoreWorkspaceSidebar();
	document.body.style.overflow = savedOverflow || "";
	savedOverflow = null;
	document.body.classList.remove("bk-expanded-lab-active");
	activeExpandedSimId = null;

	const topbarBtn = document.getElementById("bk-doc-telemetry-btn");
	if (topbarBtn) {
		topbarBtn.setAttribute("aria-expanded", "false");
		topbarBtn.classList.remove("is-active");
	}

	if (savedMainScroll !== null) {
		const main = document.querySelector?.(".bk-main");
		if (main) main.scrollTop = savedMainScroll;
		savedMainScroll = null;
	}

	if (savedScrollY !== null) {
		const y = savedScrollY;
		savedScrollY = null;
		window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
	}

	if (savedFocusEl && typeof savedFocusEl.focus === "function") {
		const el = savedFocusEl;
		savedFocusEl = null;
		if (el.isConnected !== false) el.focus({ preventScroll: true });
	}
}

export function bkToggleExpandLab(
	target?: Element | string,
	options?: LabExpansionOptions,
): void {
	if (bkIsPhone()) {
		if (document.querySelector(".bk-object--maximized")) {
			bkCollapseLab();
		}
		return;
	}

	if (!target) {
		const currentMax = document.querySelector(".bk-object--maximized");
		if (currentMax) {
			bkCollapseLab();
			return;
		}

		let targetFigure: Element | null = activeExpandedSimId
			? document.getElementById(activeExpandedSimId)
			: null;
		if (!targetFigure) {
			const telemetryFigs = Array.from(
				document.querySelectorAll<HTMLElement>(
					".bk-object:has(.bk-sim-telemetry)",
				),
			);
			if (telemetryFigs.length > 0) {
				targetFigure =
					telemetryFigs.find((fig) => {
						const rect = fig.getBoundingClientRect();
						return rect.top < window.innerHeight && rect.bottom > 0;
					}) || telemetryFigs[0];
			}
		}
		if (!targetFigure) {
			targetFigure =
				document.querySelector(".bk-object:has(.bk-sim-workspace)") ||
				document.querySelector(".bk-object");
		}
		if (targetFigure) bkExpandLab(targetFigure, options);
		return;
	}

	const figure =
		typeof target === "string"
			? document.getElementById(target)
			: (target.closest?.(".bk-object") as HTMLElement) ||
				(target as HTMLElement);

	if (!figure) return;
	if (figure.classList.contains("bk-object--maximized")) bkCollapseLab();
	else bkExpandLab(figure, options);
}
