import { bkIsPhone } from "../device.js";
import {
	attachTopbarWorldControls,
	bkEnterWorld,
	bkExitWorld,
	captureWorldSource,
	openWorldHistoryEntry,
	resolveTransitionForFigure,
} from "./lifecycle.js";
import {
	RIM_CIRCUMFERENCE,
	registeredPortals,
	worldState,
} from "./registry.js";
import type {
	WorldFigureElement,
	WorldFullscreenElement,
	WorldPortalData,
} from "./types.js";
import {
	clearGravitationalObjectWarp,
	updateGravitationalObjectWarp,
} from "./wormhole-transition.js";

let worldObserver: IntersectionObserver | null = null;

function setupWorldPortal(figure: WorldFigureElement): void {
	const portal = figure.querySelector<HTMLElement>(".bk-world-portal");
	const canvas = figure.querySelector<HTMLCanvasElement>(
		".bk-world-canvas, .bk-wormhole-canvas, .bk-pixel-canvas",
	);
	const stage = figure.querySelector(".bk-world-stage");
	const meterProgress = figure.querySelector<HTMLElement>(
		".bk-wormhole-rim-progress",
	);

	if (!portal) return;

	const ctx = canvas ? canvas.getContext("2d") : null;
	const transition = resolveTransitionForFigure(figure);

	const portalData: WorldPortalData = {
		figure,
		portal,
		canvas,
		ctx,
		stage,
		isVisible: false,
		animId: null,
		rotation: 0,
		chargeProgress: 0,
		targetProgress: 0,
		isHolding: false,
		isTraversing: false,
		traverseStartTime: 0,
		holdStartTime: 0,
		mouse: { x: 0, y: 0, targetX: 0, targetY: 0 },
		width: 0,
		height: 0,
		dpr: 1,
		transition,

		resetHold() {
			this.isHolding = false;
			this.isTraversing = false;
			this.targetProgress = 0;
			this.chargeProgress = 0;
			figure.classList.remove(
				"bk-wormhole--charging",
				"bk-wormhole--traversing",
			);
			figure.style.removeProperty("--charge-p");
			clearGravitationalObjectWarp(figure);
			if (meterProgress) {
				meterProgress.style.strokeDashoffset = RIM_CIRCUMFERENCE.toFixed(2);
			}

			const dialFill = figure.querySelector<HTMLElement>(
				".bk-world-hud-dial-fill",
			);
			if (dialFill) dialFill.style.strokeDashoffset = "62.83";

			const hudState = figure.querySelector(".bk-world-charge-state");
			if (hudState) hudState.textContent = "Hold to enter";

			const holdProgress = figure.querySelector<HTMLElement>(
				".bk-world-hold-progress",
			);
			if (holdProgress) holdProgress.style.strokeDashoffset = "94.25";

			const holdLabel = figure.querySelector(".bk-world-hold-label");
			if (holdLabel) holdLabel.textContent = "Hold to enter";

			const holdHint = figure.querySelector(".bk-world-hold-hint");
			if (holdHint) holdHint.textContent = "Press & hold";

			const minimalFill = figure.querySelector<HTMLElement>(
				".bk-minimal-charge-fill",
			);
			if (minimalFill) minimalFill.style.width = "0%";

			const minimalLabel = figure.querySelector(".bk-minimal-charge-state");
			if (minimalLabel) minimalLabel.textContent = "HOLD TO ENTER";

			const pixelLabel = figure.querySelector(".bk-pixel-charge-state");
			if (pixelLabel) pixelLabel.textContent = "[░░░░░░░░] HOLD TO ENTER";

			const wormholeLabel = figure.querySelector(".bk-wormhole-charge-state");
			if (wormholeLabel) wormholeLabel.textContent = "Hold to enter";

			const wormholeProgress = figure.querySelector<HTMLElement>(
				".bk-wormhole-rim-progress",
			);
			if (wormholeProgress) wormholeProgress.style.strokeDashoffset = "50.26";
		},

		resize() {
			const rect = portal.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) return;
			this.width = rect.width;
			this.height = rect.height;
			this.dpr = Math.min(window.devicePixelRatio || 1, 2);
			if (canvas && ctx) {
				canvas.width = this.width * this.dpr;
				canvas.height = this.height * this.dpr;
				ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
			}
		},

		startLoop() {
			if (bkIsPhone() || this.animId || !figure.isConnected) return;
			this.resize();
			let lastTime = performance.now();

			const loop = (time: number) => {
				if (
					!figure.isConnected ||
					!this.isVisible ||
					figure.classList.contains("bk-world--active")
				) {
					this.animId = null;
					return;
				}
				const dt = Math.min(0.05, (time - lastTime) / 1000);
				lastTime = time;
				this.update(time, dt);
				this.transition.renderInline?.(this, time, dt);
				this.animId = requestAnimationFrame(loop);
			};

			this.animId = requestAnimationFrame(loop);
		},

		stopLoop() {
			if (this.animId) {
				cancelAnimationFrame(this.animId);
				this.animId = null;
			}
		},

		update(time, dt) {
			this.mouse.x += (this.mouse.targetX - this.mouse.x) * 0.1;
			this.mouse.y += (this.mouse.targetY - this.mouse.y) * 0.1;

			if (this.isHolding && !this.isTraversing) {
				const holdDuration = this.transition?.id === "minimal" ? 550 : 880;
				const p = Math.min(1.0, (time - this.holdStartTime) / holdDuration);
				this.targetProgress = p;
				this.chargeProgress = p;
				if (p >= 1.0) this.initiateTraversal();
			} else if (!this.isTraversing) {
				this.targetProgress = 0;
				this.chargeProgress += (0 - this.chargeProgress) * 0.18;
				if (this.chargeProgress < 0.005) this.chargeProgress = 0;
			}

			if (!this.isTraversing && this.transition?.id === "wormhole") {
				updateGravitationalObjectWarp(figure, this.chargeProgress, time);
			}

			figure.style.setProperty("--charge-p", this.chargeProgress.toFixed(3));

			if (meterProgress) {
				meterProgress.style.strokeDashoffset = (
					RIM_CIRCUMFERENCE *
					(1 - this.chargeProgress)
				).toFixed(2);
			}

			const holdProgress = figure.querySelector<HTMLElement>(
				".bk-world-hold-progress",
			);
			if (holdProgress) {
				holdProgress.style.strokeDashoffset = (
					94.25 *
					(1 - this.chargeProgress)
				).toFixed(2);
			}

			const holdLabel = figure.querySelector(".bk-world-hold-label");
			const holdHint = figure.querySelector(".bk-world-hold-hint");
			if (holdLabel) {
				if (this.isTraversing) {
					holdLabel.textContent = "Entering...";
					if (holdHint) holdHint.textContent = "Opening world";
				} else if (this.chargeProgress > 0) {
					holdLabel.textContent = `Entering • ${Math.round(this.chargeProgress * 100)}%`;
					if (holdHint) holdHint.textContent = "Keep holding";
				} else {
					holdLabel.textContent = "Hold to enter";
					if (holdHint) holdHint.textContent = "Press & hold";
				}
			}

			const dialFill = figure.querySelector<HTMLElement>(
				".bk-world-hud-dial-fill",
			);
			if (dialFill) {
				dialFill.style.strokeDashoffset = (
					62.8318 *
					(1 - this.chargeProgress)
				).toFixed(2);
			}
			const hudState = figure.querySelector(".bk-world-charge-state");
			if (hudState) {
				hudState.textContent = this.isTraversing
					? "Entering..."
					: this.chargeProgress > 0
						? `${Math.round(this.chargeProgress * 100)}%`
						: "Hold to enter";
			}

			const minimalFill = figure.querySelector<HTMLElement>(
				".bk-minimal-charge-fill",
			);
			if (minimalFill) {
				minimalFill.style.width = `${Math.round(this.chargeProgress * 100)}%`;
			}
			const minimalLabel = figure.querySelector(".bk-minimal-charge-state");
			if (minimalLabel) {
				minimalLabel.textContent = this.isTraversing
					? "EXPANDING..."
					: this.chargeProgress > 0
						? `HOLDING ${Math.round(this.chargeProgress * 100)}%`
						: "HOLD TO ENTER";
			}

			const pixelLabel = figure.querySelector(".bk-pixel-charge-state");
			if (pixelLabel) {
				const blocks = Math.min(8, Math.floor(this.chargeProgress * 9));
				const bar = `[${"█".repeat(blocks)}${"░".repeat(8 - blocks)}]`;
				pixelLabel.textContent = this.isTraversing
					? `${bar} WARPING...`
					: this.chargeProgress > 0
						? `${bar} INITIALIZING ${Math.round(this.chargeProgress * 100)}%`
						: `${bar} HOLD TO ENTER`;
			}

			const wormholeProgress = figure.querySelector<HTMLElement>(
				".bk-wormhole-rim-progress",
			);
			if (wormholeProgress) {
				wormholeProgress.style.strokeDashoffset = (
					50.265 *
					(1 - this.chargeProgress)
				).toFixed(2);
			}

			const wormholeLabel = figure.querySelector(".bk-wormhole-charge-state");
			if (wormholeLabel) {
				wormholeLabel.textContent = this.isTraversing
					? "Entering..."
					: this.chargeProgress > 0
						? `Entering • ${Math.round(this.chargeProgress * 100)}%`
						: "Hold to enter";
			}

			this.rotation += (0.5 + this.chargeProgress * 3.8) * dt;
		},

		initiateTraversal() {
			this.isTraversing = true;
			figure.classList.remove("bk-wormhole--charging");
			figure.classList.add("bk-wormhole--traversing");
			figure.style.removeProperty("--charge-p");
			figure.style.transform = "none";
			clearGravitationalObjectWarp(figure);

			if (navigator.vibrate) {
				try {
					navigator.vibrate([30, 50, 100]);
				} catch {}
			}

			const fullscreen =
				figure.fullscreenEl ||
				figure.querySelector<WorldFullscreenElement>(".bk-world-fullscreen");
			if (fullscreen && fullscreen.parentElement !== document.body) {
				fullscreen.__figure = figure;
				figure.fullscreenEl = fullscreen;
				document.body.appendChild(fullscreen);
			}

			const slot = fullscreen?.querySelector<HTMLElement>(
				".bk-world-frame-slot",
			);
			const template = fullscreen?.querySelector<HTMLTemplateElement>(
				".bk-world-frame-template",
			);
			const flightCanvas = fullscreen?.querySelector<HTMLCanvasElement>(
				".bk-world-flight-canvas",
			);

			if (
				fullscreen &&
				slot &&
				template &&
				flightCanvas &&
				this.transition.traverse
			) {
				openWorldHistoryEntry();
				fullscreen.setAttribute("aria-hidden", "false");
				fullscreen.classList.add("bk-world--active", "bk-world--flying");
				figure.classList.add("bk-world--active");
				captureWorldSource();
				worldState.activeFigure = figure;
				document.body.style.overflow = "hidden";
				document.body.classList.add("bk-world-immersive");
				attachTopbarWorldControls(figure);

				if (slot.children.length === 0) {
					slot.appendChild(template.content.cloneNode(true));
				}

				this.transition.traverse({
					fullscreen,
					slot,
					flightCanvas,
					portal,
					startRect: portal.getBoundingClientRect(),
					onComplete: () => {
						if (!fullscreen.classList.contains("bk-world--active")) return;
						slot.style.position = "";
						slot.style.left = "";
						slot.style.top = "";
						slot.style.width = "";
						slot.style.height = "";
						slot.style.zIndex = "";
						slot.style.transform = "";
						slot.style.transformOrigin = "";
						slot.style.clipPath = "";
						slot.style.pointerEvents = "";
						fullscreen.classList.remove("bk-world--flying");
						this.isTraversing = false;
						this.resetHold();

						const iframe = fullscreen.querySelector("iframe");
						if (iframe?.contentWindow) {
							iframe.contentWindow.postMessage({ type: "bk:play" }, "*");
							setTimeout(() => {
								try {
									iframe.contentWindow?.focus();
								} catch {}
							}, 60);
						}
					},
				});
			} else {
				bkEnterWorld(figure);
			}
		},
	};

	const portalAbort = new AbortController();
	portalData.destroy = () => {
		portalData.stopLoop();
		portalData.resetHold();
		portalAbort.abort();
		if (
			figure.fullscreenEl &&
			figure.fullscreenEl.parentElement === document.body
		) {
			figure.fullscreenEl.remove();
		}
	};
	portalData.transition.initInline?.(portalData);
	registeredPortals.set(figure, portalData);
	portalData.resize();

	portal.addEventListener(
		"pointermove",
		(e) => {
			const rect = portal.getBoundingClientRect();
			portalData.mouse.targetX =
				((e.clientX - rect.left) / rect.width - 0.5) * 36;
			portalData.mouse.targetY =
				((e.clientY - rect.top) / rect.height - 0.5) * 22;
		},
		{ signal: portalAbort.signal },
	);
	portal.addEventListener(
		"pointerleave",
		() => {
			portalData.mouse.targetX = 0;
			portalData.mouse.targetY = 0;
		},
		{ signal: portalAbort.signal },
	);
	window.addEventListener("resize", () => portalData.resize(), {
		signal: portalAbort.signal,
	});
	window.addEventListener(
		"bk:theme-change",
		() => {
			portalData.accentRgb = null;
			portalData.resize();
		},
		{ signal: portalAbort.signal },
	);
}

export function bkInitWorldPortals(): void {
	if (!worldObserver) {
		worldObserver = new IntersectionObserver(
			(entries) => {
				entries.forEach((entry) => {
					const portalData = registeredPortals.get(entry.target);
					if (!portalData) return;
					if (entry.isIntersecting) {
						portalData.isVisible = true;
						portalData.startLoop();
					} else {
						portalData.isVisible = false;
						portalData.stopLoop();
					}
				});
			},
			{ threshold: 0.05, rootMargin: "100px 0px 100px 0px" },
		);

		document.addEventListener("visibilitychange", () => {
			registeredPortals.forEach((p) => {
				if (document.hidden) p.stopLoop();
				else if (p.isVisible) p.startLoop();
			});
		});
	}

	for (const [fig, portalData] of registeredPortals.entries()) {
		if (!fig.isConnected) {
			worldObserver?.unobserve(fig);
			portalData.destroy?.();
			registeredPortals.delete(fig);
		}
	}

	document
		.querySelectorAll<WorldFigureElement>("figure.bk-object--world")
		.forEach((figure) => {
			if (bkIsPhone() || registeredPortals.has(figure)) return;
			setupWorldPortal(figure);
			worldObserver?.observe(figure);
		});

	if (bkIsPhone()) {
		for (const portal of registeredPortals.values()) portal.stopLoop();
	}
}

export function bkWireWorldPortals(): void {
	window.addEventListener("resize", () => {
		if (bkIsPhone()) {
			bkExitWorld();
			for (const portal of registeredPortals.values()) portal.stopLoop();
		} else {
			for (const portal of registeredPortals.values()) {
				if (portal.isVisible) portal.startLoop();
			}
		}
	});

	document.addEventListener(
		"click",
		(event) => {
			const target = event.target as HTMLElement | null;
			if (
				worldState.activeFigure &&
				target?.closest?.(".bk-topbar-breadcrumbs a, .bk-topbar-active-section")
			) {
				event.preventDefault();
				event.stopImmediatePropagation();
				bkExitWorld();
			}
		},
		true,
	);

	document.addEventListener("pointerdown", (e) => {
		if (bkIsPhone()) return;
		if (e.button !== 0 && e.pointerType === "mouse") return;
		const target = e.target as HTMLElement | null;
		const figure = target
			?.closest?.(".bk-world-portal")
			?.closest<WorldFigureElement>(".bk-object--world");
		const portalData = figure ? registeredPortals.get(figure) : undefined;
		if (figure && portalData && !portalData.isTraversing) {
			portalData.isHolding = true;
			portalData.holdStartTime = performance.now();
			figure.classList.add("bk-wormhole--charging");
			portalData.startLoop();
		}
	});

	const releaseHold = () => {
		registeredPortals.forEach((portalData) => {
			if (portalData.isHolding && !portalData.isTraversing) {
				portalData.isHolding = false;
				portalData.figure.classList.remove("bk-wormhole--charging");
				portalData.figure.style.removeProperty("--charge-p");
			}
		});
	};
	document.addEventListener("pointerup", releaseHold);
	document.addEventListener("pointercancel", releaseHold);
	window.addEventListener("blur", releaseHold);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) releaseHold();
	});

	document.addEventListener("click", (e) => {
		const target = e.target as HTMLElement | null;
		if (
			target?.closest?.(
				".bk-world-exit-btn, #bk-world-exit-topbar-btn, .bk-world-exit-topbar-btn",
			)
		) {
			e.preventDefault();
			bkExitWorld();
		}
	});

	window.addEventListener(
		"keydown",
		(e) => {
			if (e.key !== "Escape") return;
			const activeFs = document.querySelector(
				".bk-world-fullscreen.bk-world--active, .bk-world-fullscreen.bk-world--flying",
			);
			if (activeFs || worldState.activeFigure) {
				e.preventDefault();
				e.stopPropagation();
				bkExitWorld();
			}
		},
		true,
	);

	document.addEventListener("keydown", (e) => {
		if (bkIsPhone()) return;
		if (e.key !== " " && e.key !== "Enter") return;
		const figure = document.activeElement
			?.closest?.(".bk-world-portal")
			?.closest<WorldFigureElement>(".bk-object--world");
		const portalData = figure ? registeredPortals.get(figure) : undefined;
		if (
			figure &&
			portalData &&
			!portalData.isHolding &&
			!portalData.isTraversing
		) {
			e.preventDefault();
			portalData.isHolding = true;
			portalData.holdStartTime = performance.now();
			figure.classList.add("bk-wormhole--charging");
			portalData.startLoop();
		}
	});

	document.addEventListener("keyup", (e) => {
		if (e.key !== " " && e.key !== "Enter") return;
		const figure = document.activeElement
			?.closest?.(".bk-world-portal")
			?.closest<WorldFigureElement>(".bk-object--world");
		const portalData = figure ? registeredPortals.get(figure) : undefined;
		if (figure && portalData?.isHolding && !portalData.isTraversing) {
			e.preventDefault();
			portalData.isHolding = false;
			figure.classList.remove("bk-wormhole--charging");
			figure.style.removeProperty("--charge-p");
		}
	});

	window.addEventListener("message", (e) => {
		if (e.data?.type !== "bk:world-exit") return;
		const fullscreen =
			worldState.activeFigure?.fullscreenEl ||
			worldState.activeFigure?.querySelector(".bk-world-fullscreen");
		const iframe = fullscreen?.querySelector("iframe");
		if (iframe?.contentWindow && e.source === iframe.contentWindow) {
			bkExitWorld();
		}
	});

	window.addEventListener("bk-page-loaded", () => {
		if (worldState.activeFigure) {
			bkExitWorld(worldState.activeFigure, {
				fromPopstate: true,
				immediate: true,
			});
		}
	});
}
