import { bkIsPhone } from "../device.js";
import { bkCollapseLab, bkToggleExpandLab } from "./expand.js";
import { focusableElements, focusWithin, isHTMLElement } from "./isolation.js";
import {
	bkResetLab,
	bkSetLabPlayback,
	postPlayback,
	syncSnapshotViewingState,
} from "./playback.js";
import {
	bkSelectInspectorTab,
	bkSelectMeasurementView,
	handleTabKeydown,
	resolveTabKey,
} from "./tabs.js";

interface CanvasSizeMessage {
	type: "bk:canvas-size";
	width: number;
	height: number;
	responsive?: boolean;
}

let wiredDocument: Document | null = null;

export function isTextEditable(target: Element | null): boolean {
	if (!target) return false;
	const el = target.closest(
		"input, textarea, [contenteditable], [role='textbox'], [role='searchbox']",
	);
	if (!el) return false;
	const inputEl = el as HTMLInputElement;
	if (el.tagName === "TEXTAREA") {
		return !inputEl.readOnly && !inputEl.disabled;
	}
	if (el.tagName === "INPUT") {
		if (inputEl.readOnly || inputEl.disabled) return false;
		const type = (inputEl.type || "text").toLowerCase();
		return ["text", "search", "url", "tel", "email", "password"].includes(type);
	}
	if (
		(el as HTMLElement).isContentEditable ||
		el.getAttribute?.("contenteditable") === "true" ||
		el.getAttribute?.("contenteditable") === ""
	) {
		return true;
	}
	const role = el.getAttribute?.("role");
	return role === "textbox" || role === "searchbox";
}

function editableShortcutTarget(target: Element | null): boolean {
	return Boolean(
		target?.closest(
			'input, select, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="slider"], [role="combobox"]',
		),
	);
}

function handleWorkspaceShortcut(figure: HTMLElement, key: string): boolean {
	const isSteps = figure.classList.contains("bk-steps-object");
	let selector: string | undefined;
	if (key === " " || key === "Space" || key === "Spacebar") {
		if (!isSteps) {
			if (figure.classList.contains("bk-object--maximized")) {
				bkSetLabPlayback(figure, figure.dataset.bkPlaybackState === "paused");
			}
		} else {
			selector = ".bk-steps-btn--play";
		}
	} else if (key.toLowerCase() === "r") {
		if (!isSteps) {
			if (figure.classList.contains("bk-object--maximized")) {
				bkResetLab(figure);
			}
		} else {
			selector = ".bk-steps-btn--reset";
		}
	} else if (isSteps && (key === "ArrowLeft" || key === "ArrowRight")) {
		selector =
			key === "ArrowLeft" ? ".bk-steps-btn--prev" : ".bk-steps-btn--next";
	} else return false;
	if (selector) figure.querySelector<HTMLButtonElement>(selector)?.click();
	return true;
}

export function bkWireWorkspace(): void {
	if (wiredDocument === document) return;
	wiredDocument = document;

	document.addEventListener("bk:timeline-live", (event) => {
		const figure = (event.target as HTMLElement)?.closest<HTMLElement>(
			".bk-object",
		);
		if (figure) {
			bkSetLabPlayback(
				figure,
				(event as CustomEvent<{ playing?: boolean }>).detail?.playing !== false,
			);
		}
	});

	document.addEventListener("bk:snapshot-view-change", (event: Event) => {
		const customEvent = event as CustomEvent<{
			viewing: boolean;
			time?: number;
		}>;
		const figure =
			(customEvent.target as HTMLElement)?.closest<HTMLElement>(".bk-object") ||
			document.querySelector<HTMLElement>(".bk-object--maximized") ||
			(customEvent.target as HTMLElement);
		if (!figure || !isHTMLElement(figure)) return;
		syncSnapshotViewingState(
			figure,
			Boolean(customEvent.detail?.viewing),
			customEvent.detail?.time,
		);
	});

	document.addEventListener(
		"click",
		(event) => {
			const target = event.target as Element;
			if (
				document.querySelector(".bk-object--maximized") &&
				target.closest?.(".bk-topbar-active-section:not(a)")
			) {
				event.preventDefault();
				event.stopImmediatePropagation();
				bkCollapseLab();
			}
		},
		true,
	);

	document.addEventListener("click", (e: MouseEvent) => {
		const target = e.target as HTMLElement;
		if (!target) return;

		const resume = target.closest?.("[data-bk-resume]");
		if (resume) {
			const figure = resume.closest<HTMLElement>(".bk-object");
			if (figure?.classList.contains("bk-steps-object"))
				figure.querySelector<HTMLButtonElement>(".bk-steps-btn--play")?.click();
			else if (figure) bkSetLabPlayback(figure, true);
			figure
				?.querySelector<HTMLElement>("[data-bk-playback], .bk-steps-btn--play")
				?.focus();
			return;
		}
		const playback = target.closest?.("button[data-bk-playback]");
		const reset = target.closest?.("[data-bk-reset-simulation]");
		if (playback || reset) {
			const figure = (playback || reset)?.closest<HTMLElement>(".bk-object");
			if (figure) {
				if (reset) bkResetLab(figure);
				else
					bkSetLabPlayback(figure, figure.dataset.bkPlaybackState === "paused");
			}
			return;
		}
		const continueBtn = target.closest?.<HTMLElement>(
			"[data-bk-continue-snapshot], .bk-timeline-continue-btn",
		);
		if (continueBtn) {
			const figure = continueBtn.closest<HTMLElement>(".bk-object");
			if (figure) {
				figure.dispatchEvent(
					new CustomEvent("bk:snapshot-continue", {
						bubbles: true,
						detail: { reason: "Continuation" },
					}),
				);
				bkSetLabPlayback(figure, true);
				figure
					.querySelector<HTMLElement>("[data-bk-playback], .bk-steps-btn--play")
					?.focus({ preventScroll: true });
			}
			return;
		}
		const captureBtn = target.closest?.<HTMLButtonElement>(
			"button[data-bk-capture-snapshot]",
		);
		if (captureBtn && !captureBtn.disabled) {
			captureBtn
				.closest<HTMLElement>(".bk-object")
				?.dispatchEvent(
					new CustomEvent("bk:capture-snapshot-request", { bubbles: true }),
				);
			return;
		}
		const entry = target.closest?.<HTMLElement>(
			"[data-bk-expand-preview], .bk-object-maximize, .bk-sim-advanced-summary",
		);
		if (entry) {
			if (bkIsPhone()) {
				e.preventDefault();
				return;
			}
			const figure = entry.closest(".bk-object");
			if (
				figure &&
				(!entry.matches(".bk-sim-advanced-summary") ||
					!figure.classList.contains("bk-object--maximized"))
			) {
				e.preventDefault();
				bkToggleExpandLab(figure, { focusReturn: entry });
			}
			return;
		}

		const measurementView = target.closest<HTMLElement>(
			"[data-measurement-view]",
		);
		if (measurementView) {
			const figure = measurementView.closest(".bk-object");
			if (figure) {
				bkSelectMeasurementView(
					figure,
					measurementView.dataset.measurementView === "graphs"
						? "graphs"
						: "stats",
				);
			}
			return;
		}
		const tab = target.closest?.('[role="tab"]') as HTMLButtonElement | null;
		if (tab?.closest(".bk-sim-tablist")) {
			const figure = tab.closest(".bk-object");
			if (figure) {
				bkSelectInspectorTab(figure, resolveTabKey(tab), true);
				return;
			}
		}

		const toggleBtn = target.closest?.(
			"#bk-doc-telemetry-btn, .bk-doc-telemetry-btn",
		) as HTMLElement | null;
		if (toggleBtn) {
			if (bkIsPhone()) {
				e.preventDefault();
				return;
			}
			bkToggleExpandLab(undefined, {
				focusReturn: toggleBtn,
				defaultTab: "telemetry",
			});
			return;
		}

		if (
			target.closest?.(".bk-expanded-back") ||
			target.closest?.(".bk-expanded-close")
		) {
			bkCollapseLab();
		}
	});

	document.addEventListener(
		"keydown",
		(e: KeyboardEvent) => {
			const target = e.target as HTMLElement;
			const figure = (document.querySelector(".bk-object--maximized") ||
				target?.closest?.(".bk-object")) as HTMLElement | null;

			if (
				e.key === "Escape" &&
				target?.closest?.(
					".bk-timeline-menu, .bk-capture-name, .bk-timeline-rename",
				)
			)
				return;
			if (
				figure &&
				e.key === "Escape" &&
				figure.classList.contains("bk-object--maximized")
			) {
				e.preventDefault();
				bkCollapseLab();
				return;
			}
			if (
				figure &&
				e.key === "Tab" &&
				!document.querySelector(".bk-sidebar:not([inert])") &&
				figure.classList.contains("bk-object--maximized")
			) {
				const elements = focusableElements(figure);
				const first = elements[0];
				const last = elements[elements.length - 1];
				if (
					!elements.length ||
					(e.shiftKey && document.activeElement === first) ||
					(!e.shiftKey && document.activeElement === last)
				) {
					e.preventDefault();
					focusWithin(figure, e.shiftKey);
					return;
				}
			}
			const tab = target?.closest?.('[role="tab"]') as HTMLButtonElement | null;
			if (tab?.closest(".bk-sim-tablist")) {
				if (![" ", "Space", "Spacebar"].includes(e.key)) {
					handleTabKeydown(e, tab);
					return;
				}
			}
			if (
				!figure ||
				e.defaultPrevented ||
				e.ctrlKey ||
				e.metaKey ||
				e.altKey ||
				e.isComposing
			)
				return;

			if ([" ", "Space", "Spacebar"].includes(e.key)) {
				if (isTextEditable(target)) return;
				e.preventDefault();
				if (e.repeat) return;
				handleWorkspaceShortcut(figure, e.key);
				return;
			}

			if (editableShortcutTarget(target)) return;
			if (
				(target?.closest(".bk-sim-inspector, .bk-topbar") &&
					!target.closest(".bk-steps-controls, .bk-sim-pause-overlay")) ||
				(target?.closest("button, a, summary") &&
					!target.closest(".bk-steps-controls, .bk-sim-pause-overlay"))
			)
				return;
			if (e.repeat) {
				if (["r", "R", "ArrowLeft", "ArrowRight"].includes(e.key))
					e.preventDefault();
				return;
			}
			if (handleWorkspaceShortcut(figure, e.key)) e.preventDefault();
		},
		true,
	);

	document.addEventListener("focusin", (event) => {
		const figure = document.querySelector(".bk-object--maximized");
		if (
			figure &&
			event.target instanceof Node &&
			!figure.contains(event.target)
		)
			focusWithin(figure);
	});

	window.addEventListener("message", (event) => {
		if (!event.source) return;
		const figure = Array.from(
			document.querySelectorAll<HTMLElement>(
				".bk-object:has(.bk-sim-workspace)",
			),
		).find(
			(item) => item.querySelector("iframe")?.contentWindow === event.source,
		);
		if (!figure || !event.data || typeof event.data !== "object") return;
		if (event.data.type === "bk:canvas-size") {
			const size = event.data as CanvasSizeMessage;
			if (
				!Number.isFinite(size.width) ||
				!Number.isFinite(size.height) ||
				size.width <= 0 ||
				size.height <= 0
			)
				return;
			const ratio = size.width / size.height;
			if (ratio < 0.1 || ratio > 10) return;
			figure.style.setProperty("--bk-canvas-aspect", String(ratio));
			figure.dataset.bkCanvasResponsive = String(size.responsive === true);
			return;
		}
		if (event.data.type === "bk:runtime-ready") {
			figure.dataset.bkResetHandler =
				event.data.reset === true ? "true" : "false";
			return;
		}
		if (!figure.classList.contains("bk-object--maximized")) return;
		if (
			event.data.type === "bk:workspace-keydown" &&
			typeof event.data.key === "string" &&
			!event.data.repeat &&
			!event.data.altKey &&
			!event.data.ctrlKey &&
			!event.data.metaKey
		) {
			handleWorkspaceShortcut(figure, event.data.key);
		}
		if (event.data.type === "bk:workspace-close") bkCollapseLab();
		if (event.data.type === "bk:workspace-focus") {
			const elements = focusableElements(figure);
			const iframe = figure.querySelector("iframe");
			const index = iframe ? elements.indexOf(iframe) : -1;
			const direction =
				event.data.direction === "backward"
					? -1
					: event.data.direction === "forward"
						? 1
						: 0;
			if (direction && index >= 0 && elements.length) {
				elements[
					(index + direction + elements.length) % elements.length
				].focus();
			}
		}
	});

	document.addEventListener(
		"load",
		(event) => {
			const iframe = event.target;
			if (!isHTMLElement(iframe) || iframe.tagName !== "IFRAME") return;
			const figure = iframe.closest<HTMLElement>(".bk-object");
			if (!figure?.querySelector(".bk-sim-preview")) return;
			postPlayback(
				figure,
				figure.classList.contains("bk-object--maximized") &&
					figure.dataset.bkPlaybackState !== "paused" &&
					!document.hidden,
			);
			(iframe as HTMLIFrameElement).contentWindow?.postMessage(
				{ type: "bk:runtime-query" },
				"*",
			);
		},
		true,
	);

	document.addEventListener("visibilitychange", () => {
		const figure = document.querySelector<HTMLElement>(".bk-object--maximized");
		if (figure) {
			postPlayback(
				figure,
				!document.hidden && figure.dataset.bkPlaybackState !== "paused",
			);
		}
	});

	window.addEventListener("resize", () => {
		if (bkIsPhone() && document.querySelector(".bk-object--maximized")) {
			bkCollapseLab();
		}
	});

	window.addEventListener("bk-page-loaded", () => {
		bkCollapseLab(true);
	});
}
