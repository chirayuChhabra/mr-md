import { bkIsPhone } from "./device.js";
import { bkInitInspectors } from "./inspector.js";
import type { MrMdWindow } from "./shared/contracts.js";
import { bkInitSimControls, bkWireSimControls } from "./simulation.js";
import { bkInitSteps, bkUnmountSteps, bkWireSteps } from "./steps.js";
import { bkInitTelemetry, bkWireTelemetry } from "./telemetry.js";
import { bkCollapseLab, bkWireWorkspace } from "./workspace.js";
import {
	bkExitWorld,
	bkInitWorldPortals,
	bkWireWorldPortals,
} from "./world.js";

const MANAGED_SELECTOR = '.bk-embed-interactive[data-bk-embed-managed="true"]';
let managedObs: IntersectionObserver | undefined;

function deactivateManagedFrame(frame: HTMLElement): void {
	if (
		frame.classList.contains("bk-sim-preview") &&
		frame.closest(".bk-object--maximized")
	) {
		return;
	}
	if (frame.classList.contains("is-interactive")) {
		frame.classList.remove("is-interactive");
	}
	const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
	iframe?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
	const stepsCard = frame.closest(".bk-steps-object");
	if (stepsCard) {
		stepsCard.dispatchEvent(
			new CustomEvent("bk:steps-deactivate", { bubbles: true }),
		);
	}
}

function initManagedInteractiveFrames(): void {
	if (typeof IntersectionObserver === "undefined") return;
	if (!managedObs) {
		managedObs = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const frame = entry.target as HTMLElement;
					if (
						frame.classList.contains("bk-sim-preview") &&
						frame.closest(".bk-object--maximized")
					) {
						continue;
					}
					if (!entry.isIntersecting) {
						deactivateManagedFrame(frame);
					} else if (frame.dataset.isAnimation === "true") {
						const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
						iframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
					}
				}
			},
			{ threshold: 0, rootMargin: "0px" },
		);
	}

	managedObs.disconnect();
	if (bkIsPhone()) return;
	document.querySelectorAll(MANAGED_SELECTOR).forEach((frame) => {
		managedObs?.observe(frame);
	});
}

function wireManagedInteractiveFrames(): void {
	const handler = (e: Event) => {
		if (bkIsPhone()) return;
		const target = e.target as HTMLElement | null;
		const obj = target?.closest?.(".bk-object");
		const activateFrame = obj
			? obj.querySelector<HTMLElement>(MANAGED_SELECTOR)
			: null;

		document
			.querySelectorAll<HTMLElement>(`${MANAGED_SELECTOR}.is-interactive`)
			.forEach((frame) => {
				if (frame !== activateFrame) {
					deactivateManagedFrame(frame);
				}
			});

		if (!activateFrame || activateFrame.classList.contains("bk-sim-preview")) {
			return;
		}

		const isSteps = obj?.classList.contains("bk-steps-object");
		if (isSteps && !activateFrame.classList.contains("is-interactive")) {
			const isCanvasClick = Boolean(
				target?.closest(".bk-embed-interactive, .bk-embed-overlay"),
			);
			const isPlayOrReset = Boolean(
				target?.closest(
					".bk-steps-btn--play, .bk-steps-btn--reset, .bk-steps-feedback-restart",
				),
			);
			if (!isCanvasClick && !isPlayOrReset) return;
		}

		if (!activateFrame.classList.contains("is-interactive")) {
			activateFrame.classList.add("is-interactive");
			const isPaused =
				isSteps && !obj?.querySelector(".bk-steps-btn--play.is-active");
			if (!isPaused) {
				const iframe = activateFrame.querySelector<HTMLIFrameElement>("iframe");
				iframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
			}
			if (isSteps && obj) {
				obj.dispatchEvent(
					new CustomEvent("bk:steps-activate", { bubbles: true }),
				);
			}
		}
	};

	document.addEventListener("pointerdown", handler, { passive: true });
	document.addEventListener("focusin", handler, { passive: true });

	document.addEventListener(
		"contentvisibilityautostatechange",
		(e: Event & { skipped?: boolean }) => {
			if (bkIsPhone() || document.hidden) return;
			const frame = e.target as HTMLElement | null;
			if (!frame?.matches?.(MANAGED_SELECTOR)) return;
			const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
			if (!iframe?.contentWindow) return;

			if (e.skipped) {
				iframe.contentWindow.postMessage({ type: "bk:pause" }, "*");
			} else if (
				frame.dataset.isAnimation === "true" ||
				(frame.classList.contains("is-interactive") &&
					frame.closest<HTMLElement>(".bk-object")?.dataset.bkPlaybackState !==
						"paused")
			) {
				iframe.contentWindow.postMessage({ type: "bk:play" }, "*");
			}
		},
		{ capture: true },
	);
}

function initAll(): void {
	bkInitSimControls();
	bkInitSteps();
	bkInitTelemetry();
	bkInitInspectors();
	bkInitWorldPortals();
	initManagedInteractiveFrames();
}

let beforeSwapRegistered = false;

function registerBeforeSwap(win: MrMdWindow): void {
	if (beforeSwapRegistered || !win.MrMarkdown?.registerExtension) return;
	beforeSwapRegistered = true;
	win.MrMarkdown.registerExtension("@mr-md/simulations", {
		beforeSwap: () => {
			bkCollapseLab(true);
			bkExitWorld(undefined, { fromPopstate: true, immediate: true });
			for (const card of document.querySelectorAll(".bk-steps-object")) {
				bkUnmountSteps(card as HTMLElement);
			}
		},
	});
}

function wireOnce(): void {
	const win = window as MrMdWindow;
	if (!win.__bk_sims_ext_wired) {
		win.__bk_sims_ext_wired = true;

		bkWireSimControls();
		bkWireTelemetry();
		bkWireSteps();
		bkWireWorldPortals();
		bkWireWorkspace();
		wireManagedInteractiveFrames();
	}
	registerBeforeSwap(win);
}

function boot(): void {
	wireOnce();
	initAll();
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", boot);
} else {
	boot();
}

window.addEventListener("bk-page-loaded", () => {
	wireOnce();
	initAll();
});

window.addEventListener("bk-device-change", () => {
	if (bkIsPhone()) {
		bkCollapseLab();
		bkExitWorld();
	}
	bkInitSimControls();
	bkInitSteps();
	bkInitWorldPortals();
	initManagedInteractiveFrames();
});
