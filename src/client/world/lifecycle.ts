import { CLOSE_ICON } from "../../simulation-toolbar.js";
import { bkIsPhone } from "../device.js";
import { lessonHistory } from "../lesson-history.js";
import { minimalWorldTransition } from "./minimal-transition.js";
import { pixelGatewayTransition } from "./pixel-transition.js";
import {
	getRegisteredTransition,
	registeredPortals,
	worldState,
} from "./registry.js";
import type {
	WorldFigureElement,
	WorldFullscreenElement,
	WorldTransition,
} from "./types.js";
import {
	clearGravitationalObjectWarp,
	defaultWormholeTransition,
} from "./wormhole-transition.js";

let sourceScroll: { main: number; window: number; overflow: string } | null =
	null;
let worldExitGeneration = 0;

export function resolveTransitionForFigure(
	figure: Element | null | undefined,
): WorldTransition {
	const portalAttr =
		figure?.getAttribute("data-portal") ||
		figure
			?.querySelector(".bk-world-portal")
			?.getAttribute("data-portal-type") ||
		"minimal";

	if (portalAttr === "wormhole") {
		return getRegisteredTransition("wormhole") || defaultWormholeTransition;
	}
	if (portalAttr === "pixel") {
		return getRegisteredTransition("pixel") || pixelGatewayTransition;
	}
	return getRegisteredTransition(portalAttr) || minimalWorldTransition;
}

export function openWorldHistoryEntry(): void {
	lessonHistory().openTransient({
		kind: "world",
		close: (reason) =>
			bkExitWorld(undefined, {
				fromPopstate: true,
				immediate: reason === "navigation",
			}),
	});
}

export function attachTopbarWorldControls(
	figure: WorldFigureElement | null,
): void {
	const breadcrumbs = document.querySelector(".bk-topbar-breadcrumbs");
	if (breadcrumbs && !breadcrumbs.querySelector(".bk-world-crumb-item")) {
		const label =
			figure?.getAttribute("data-world-title") ||
			figure?.querySelector(".bk-world-label")?.textContent?.trim() ||
			figure?.querySelector(".bk-world-top-title")?.textContent?.trim() ||
			"Simulation";
		const activeSection = breadcrumbs.querySelector(
			".bk-topbar-active-section",
		);
		if (!activeSection || activeSection.textContent?.trim() !== label) {
			const sep = document.createElement("span");
			sep.className = "bk-topbar-crumb-sep bk-world-crumb-sep";
			sep.textContent = "/";
			const item = document.createElement("span");
			item.className = "bk-topbar-crumb-item bk-world-crumb-item";
			item.textContent = label;
			breadcrumbs.append(sep, item);
		}
	}

	if (breadcrumbs && !breadcrumbs.querySelector(".bk-sim-exit-crumb")) {
		const slash = document.createElement("button");
		slash.type = "button";
		slash.className =
			"bk-topbar-crumb-sep bk-world-crumb-sep bk-sim-exit-crumb";
		slash.textContent = "/";
		slash.setAttribute("aria-label", "Return to inline simulation");
		slash.addEventListener("click", () => bkExitWorld());
		breadcrumbs.append(slash);
	}

	let exitBtn = document.getElementById(
		"bk-world-exit-topbar-btn",
	) as HTMLButtonElement | null;
	if (!exitBtn) {
		exitBtn = document.createElement("button");
		exitBtn.id = "bk-world-exit-topbar-btn";
		exitBtn.type = "button";
		exitBtn.className = "bk-icon-btn bk-topbar-btn bk-world-exit-topbar-btn";
		exitBtn.addEventListener("click", () => bkExitWorld());
		(
			document.querySelector(".bk-topbar-right") ||
			document.querySelector(".bk-topbar")
		)?.append(exitBtn);
	}
	exitBtn.innerHTML = CLOSE_ICON;
	exitBtn.setAttribute("aria-label", "Back to lesson");
	exitBtn.setAttribute("title", "Back to lesson (Esc)");
	exitBtn.removeAttribute("hidden");
	exitBtn.style.removeProperty("display");
}

function detachTopbarWorldControls(): void {
	document
		.querySelectorAll(".bk-world-crumb-sep, .bk-world-crumb-item")
		.forEach((el) => {
			el.remove();
		});
	const exitBtn = document.getElementById("bk-world-exit-topbar-btn");
	if (exitBtn) {
		exitBtn.setAttribute("hidden", "");
		exitBtn.style.removeProperty("display");
	}
}

export function captureWorldSource(): void {
	if (!sourceScroll) {
		sourceScroll = {
			main: document.querySelector(".bk-main")?.scrollTop || 0,
			window: window.scrollY,
			overflow: document.body.style.overflow,
		};
	}
}

export function bkEnterWorld(figure: WorldFigureElement | null): void {
	if (!figure || bkIsPhone()) return;
	openWorldHistoryEntry();
	captureWorldSource();
	worldState.activeFigure = figure;
	figure.classList.add("bk-world--active");
	figure.classList.remove("bk-wormhole--charging");
	figure.style.removeProperty("--charge-p");
	figure.style.transform = "none";
	document.body.style.overflow = "hidden";
	document.body.classList.add("bk-world-immersive");

	attachTopbarWorldControls(figure);

	const fullscreen =
		figure.fullscreenEl ||
		figure.querySelector<WorldFullscreenElement>(".bk-world-fullscreen");
	if (fullscreen) {
		if (fullscreen.parentElement !== document.body) {
			fullscreen.__figure = figure;
			figure.fullscreenEl = fullscreen;
			document.body.appendChild(fullscreen);
		}
		fullscreen.classList.add("bk-world--active");
		fullscreen.setAttribute("aria-hidden", "false");
		const slot = fullscreen.querySelector(".bk-world-frame-slot");
		const template = fullscreen.querySelector<HTMLTemplateElement>(
			".bk-world-frame-template",
		);
		if (slot && template && slot.children.length === 0) {
			slot.appendChild(template.content.cloneNode(true));
		}

		const iframe = fullscreen.querySelector("iframe");
		if (iframe?.contentWindow) {
			iframe.contentWindow.postMessage({ type: "bk:play" }, "*");
			setTimeout(() => {
				try {
					iframe.contentWindow?.focus();
				} catch {}
			}, 100);
		}
	}
}

export function bkExitWorld(
	figure?: WorldFigureElement | null,
	options: { fromPopstate?: boolean; immediate?: boolean } = {},
): void {
	const fig =
		figure ||
		worldState.activeFigure ||
		document.querySelector<WorldFigureElement>(
			"figure.bk-object--world.bk-world--active",
		) ||
		document.querySelector<WorldFullscreenElement>(
			".bk-world-fullscreen.bk-world--active",
		)?.__figure ||
		null;

	const fullscreen =
		fig?.fullscreenEl ||
		fig?.querySelector<WorldFullscreenElement>(".bk-world-fullscreen") ||
		document.querySelector<WorldFullscreenElement>(
			".bk-world-fullscreen.bk-world--active",
		) ||
		document.querySelector<WorldFullscreenElement>(
			".bk-world-fullscreen.bk-world--flying",
		);

	if (!fullscreen && !fig) return;
	if (
		fullscreen?.classList?.contains("bk-world--exiting") &&
		!options.immediate &&
		!bkIsPhone()
	)
		return;
	const exitGeneration = ++worldExitGeneration;

	if (options.fromPopstate) lessonHistory().forgetTransient("world");
	else lessonHistory().dismissTransient("world");

	if (document.fullscreenElement) {
		try {
			document.exitFullscreen?.().catch(() => {});
		} catch {}
	}

	const cleanup = () => {
		if (exitGeneration !== worldExitGeneration) return;
		detachTopbarWorldControls();
		document.body.classList.remove("bk-world-immersive");

		if (fullscreen) {
			fullscreen.classList.remove(
				"bk-world--active",
				"bk-world--flying",
				"bk-world--exiting",
			);
			fullscreen.setAttribute("aria-hidden", "true");
			const slot = fullscreen.querySelector<HTMLElement>(
				".bk-world-frame-slot",
			);
			if (slot) {
				slot.innerHTML = "";
				slot.style.cssText = "";
			}
			if (
				fig &&
				!fig.isConnected &&
				fullscreen.parentElement === document.body
			) {
				fullscreen.remove();
			}
		}

		if (fig) {
			fig.classList.remove(
				"bk-world--active",
				"bk-wormhole--charging",
				"bk-wormhole--traversing",
			);
			fig.style.removeProperty("--charge-p");
			fig.style.transform = "";
			clearGravitationalObjectWarp(fig);
			const portalData = registeredPortals.get(fig);
			if (portalData) {
				portalData.resetHold();
				if (portalData.isVisible) portalData.startLoop();
			}
		}

		document.body.style.overflow = "";
		if (worldState.activeFigure === fig || !fig) {
			worldState.activeFigure = null;
		}

		try {
			const aperture = fig?.querySelector<HTMLElement>(".bk-world-portal");
			aperture?.focus?.({ preventScroll: true });
			if (sourceScroll) {
				const main = document.querySelector(".bk-main");
				if (main) main.scrollTop = sourceScroll.main;
				window.scrollTo(0, sourceScroll.window);
				document.body.style.overflow = sourceScroll.overflow;
				sourceScroll = null;
			}
		} catch {}
	};

	if (options.immediate || bkIsPhone()) {
		cleanup();
		return;
	}

	const transition = resolveTransitionForFigure(fig);
	const portal = fig?.querySelector<HTMLElement>(".bk-world-portal");
	const slot = fullscreen?.querySelector<HTMLElement>(".bk-world-frame-slot");
	const flightCanvas = fullscreen?.querySelector<HTMLCanvasElement>(
		".bk-world-flight-canvas",
	);

	if (
		transition?.exit &&
		portal &&
		slot &&
		flightCanvas &&
		fullscreen?.classList.contains("bk-world--active")
	) {
		fullscreen.classList.add("bk-world--flying", "bk-world--exiting");
		transition.exit({
			fullscreen,
			slot,
			flightCanvas,
			portal,
			endRect: portal.getBoundingClientRect(),
			onComplete: cleanup,
		});
	} else if (fullscreen?.classList.contains("bk-world--active")) {
		fullscreen.classList.add("bk-world--exiting");
		setTimeout(cleanup, 160);
	} else {
		cleanup();
	}
}
