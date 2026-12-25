import { PAUSE_ICON, PLAY_ICON, RESET_ICON } from "../../simulation-toolbar.js";
import { bkApplyPropsToControls } from "../simulation.js";

export function postPlayback(figure: Element, playing: boolean): void {
	figure
		.querySelector<HTMLIFrameElement>(".bk-sim-preview iframe")
		?.contentWindow?.postMessage(
			{ type: playing ? "bk:play" : "bk:pause" },
			"*",
		);
}

function updatePlaybackButton(figure: HTMLElement): void {
	const playing = figure.dataset.bkPlaybackState !== "paused";
	const button = figure.querySelector<HTMLButtonElement>("[data-bk-playback]");
	if (button) {
		const label = button.querySelector("[data-bk-playback-label]");
		if (label) {
			label.textContent = playing ? "Pause" : "Play";
			button.disabled = false;
			label.classList.add("bk-sr-only");
		}
		button.classList.remove("bk-resume-here");
		button.classList.toggle("is-active", playing);
		button
			.querySelector<HTMLElement>(".bk-icon-pause")
			?.style.setProperty("display", playing ? "" : "none");
		button
			.querySelector<HTMLElement>(".bk-icon-play")
			?.style.setProperty("display", playing ? "none" : "");
		button.setAttribute(
			"aria-label",
			playing ? "Pause simulation" : "Play simulation",
		);
	}

	const stepPlayBtn = figure.querySelector<HTMLButtonElement>(
		".bk-steps-btn--play",
	);
	if (stepPlayBtn) {
		stepPlayBtn.disabled = false;
		stepPlayBtn.classList.toggle("is-active", playing);
		stepPlayBtn.setAttribute(
			"title",
			playing ? "Pause simulation (Space)" : "Play simulation (Space)",
		);
		stepPlayBtn.setAttribute(
			"aria-label",
			playing ? "Pause simulation" : "Play simulation",
		);
		const iconPause = stepPlayBtn.querySelector<HTMLElement>(".bk-icon-pause");
		const iconPlay = stepPlayBtn.querySelector<HTMLElement>(".bk-icon-play");
		if (iconPause) iconPause.style.display = playing ? "" : "none";
		if (iconPlay) iconPlay.style.display = playing ? "none" : "";
	}
}

export function bkSyncLabPauseOverlay(figure: HTMLElement): void {
	const preview = figure.querySelector<HTMLElement>(".bk-sim-preview");
	if (!preview) return;
	const doc = figure.ownerDocument || document;
	let overlay = figure.querySelector<HTMLElement>(".bk-sim-pause-overlay");
	if (!overlay) {
		overlay = doc.createElement("div");
		overlay.className = "bk-sim-pause-overlay";
		overlay.hidden = true;
		overlay.innerHTML = `<span class="bk-sim-pause-title" role="status">Paused</span>`;
		(figure.querySelector(".bk-steps-controls") || preview).append(overlay);
	}
	const playbackControls = figure.querySelector(
		".bk-sim-playback, .bk-sim-stage > .bk-steps-controls",
	);
	if (playbackControls && overlay.parentElement !== playbackControls) {
		playbackControls.append(overlay);
	}
	const isSnapshotViewing =
		figure.dataset.bkSnapshotViewing === "true" ||
		figure.getAttribute("data-snapshot-viewing") === "true";
	const isPaused =
		!isSnapshotViewing &&
		figure.classList.contains("bk-object--maximized") &&
		figure.dataset.bkPlaybackState === "paused";
	overlay.hidden = !isPaused;
	if (
		overlay.hidden &&
		doc.activeElement &&
		overlay.contains(doc.activeElement)
	) {
		figure
			.querySelector<HTMLElement>("[data-bk-playback], .bk-steps-btn--play")
			?.focus();
	}
	figure
		.querySelector(".bk-steps-btn--play")
		?.setAttribute("aria-keyshortcuts", "Space");
	figure
		.querySelector(".bk-steps-btn--reset")
		?.setAttribute("aria-keyshortcuts", "R");
	figure
		.querySelector(".bk-steps-btn--prev")
		?.setAttribute("aria-keyshortcuts", "ArrowLeft");
	figure
		.querySelector(".bk-steps-btn--next")
		?.setAttribute("aria-keyshortcuts", "ArrowRight");
}

export function syncSnapshotViewingState(
	figure: HTMLElement,
	viewing: boolean,
	_time?: number,
): void {
	const iframe = figure.querySelector<HTMLIFrameElement>(
		".bk-embed-frame iframe, .bk-sim-preview iframe",
	);

	if (viewing) {
		figure.dataset.bkSnapshotViewing = "true";
		figure.setAttribute("data-snapshot-viewing", "true");
	} else {
		delete figure.dataset.bkSnapshotViewing;
		figure.removeAttribute("data-bk-snapshot-viewing");
		figure.removeAttribute("data-snapshot-viewing");

		if (iframe) {
			if (iframe.hasAttribute("data-bk-snapshot-inert")) {
				iframe.removeAttribute("inert");
				iframe.removeAttribute("data-bk-snapshot-inert");
			}
			iframe.style.pointerEvents = "";
			iframe.removeAttribute("data-bk-viewing-locked");
		}

		figure
			.querySelectorAll<
				HTMLInputElement | HTMLSelectElement | HTMLButtonElement
			>("[data-bk-viewing-disabled]")
			.forEach((ctrl) => {
				ctrl.disabled = false;
				ctrl.removeAttribute("data-bk-viewing-disabled");
			});
	}

	figure
		.querySelectorAll(".bk-sim-snapshot-cue, .bk-snapshot-stage-cue")
		.forEach((cue) => {
			cue.remove();
		});

	updatePlaybackButton(figure);
	bkSyncLabPauseOverlay(figure);
}

export function bkSetLabPlayback(figure: HTMLElement, playing: boolean): void {
	if (!figure.querySelector(".bk-sim-preview")) return;
	if (playing && figure.dataset.bkSnapshotTransition === "true") return;

	if (
		playing &&
		(figure.dataset.bkSnapshotViewing === "true" ||
			figure.getAttribute("data-snapshot-viewing") === "true")
	) {
		figure.dispatchEvent(
			new CustomEvent("bk:snapshot-continue", {
				bubbles: true,
				detail: { reason: "Playback resumed" },
			}),
		);
	}
	if (playing) {
		delete figure.dataset.bkPausedSnapshot;
	}
	figure.dataset.bkPlaybackState = playing ? "playing" : "paused";
	postPlayback(
		figure,
		playing &&
			figure.classList.contains("bk-object--maximized") &&
			!document.hidden,
	);
	updatePlaybackButton(figure);
	bkSyncLabPauseOverlay(figure);
}

export function bkResumeSimulationIfPaused(figure: HTMLElement): void {
	if (!figure) return;
	if (
		figure.dataset.bkSnapshotViewing === "true" ||
		figure.hasAttribute("data-snapshot-viewing")
	) {
		bkSetLabPlayback(figure, true);
		return;
	}
	if (figure.dataset.bkPausedSnapshot === "true") return;
	const isSteps = figure.classList.contains("bk-steps-object");
	if (isSteps) {
		const playBtn = figure.querySelector<HTMLButtonElement>(
			".bk-steps-btn--play",
		);
		const isPaused =
			figure.dataset.bkPlaybackState === "paused" ||
			Boolean(playBtn && !playBtn.classList.contains("is-active"));
		if (isPaused) {
			if (playBtn && !playBtn.classList.contains("is-active")) {
				playBtn.click();
			} else {
				bkSetLabPlayback(figure, true);
				figure.dispatchEvent(
					new CustomEvent("bk:steps-activate", { bubbles: true }),
				);
			}
		}
	} else if (figure.dataset.bkPlaybackState === "paused") {
		bkSetLabPlayback(figure, true);
	}
}

export function ensurePlaybackControls(figure: HTMLElement): void {
	if (
		figure.classList.contains("bk-steps-object") ||
		!figure.querySelector(".bk-sim-preview") ||
		figure.querySelector("[data-bk-playback]")
	)
		return;
	const stage = figure.querySelector(".bk-sim-stage");
	if (!stage) return;
	const controls = document.createElement("div");
	controls.className = "bk-steps-controls bk-sim-playback";
	controls.setAttribute("role", "group");
	controls.setAttribute("aria-label", "Simulation playback");
	controls.innerHTML = `<div class="bk-steps-nav"><button type="button" class="bk-steps-btn" data-bk-playback aria-keyshortcuts="Space" title="Pause simulation (Space)">${PAUSE_ICON}${PLAY_ICON}<span class="bk-sr-only" data-bk-playback-label>Pause</span></button><button type="button" class="bk-steps-btn" data-bk-reset-simulation aria-keyshortcuts="R" aria-label="Reset simulation" title="Reset simulation">${RESET_ICON}<span class="bk-sr-only">Reset</span></button></div>`;
	stage.append(controls);
	const capture = figure.querySelector("[data-bk-capture-snapshot]");
	if (capture) controls.append(capture);
	updatePlaybackButton(figure);
}

export function bkResetLab(figure: HTMLElement): void {
	const iframe = figure.querySelector<HTMLIFrameElement>(
		".bk-sim-preview iframe",
	);
	if (!iframe) return;
	let props: Record<string, unknown> = {};
	try {
		const controls = figure.querySelector(".bk-sim-controls");
		props = controls
			? JSON.parse(controls.getAttribute("data-bk-default-props") || "{}")
			: JSON.parse(figure.querySelector(".bk-sim-config")?.textContent || "{}")
					.props || {};
	} catch {
		return;
	}
	delete figure.dataset.bkPausedSnapshot;
	(
		figure as HTMLElement & { __bkCurrentProps?: Record<string, unknown> }
	).__bkCurrentProps = { ...props };
	bkApplyPropsToControls(figure, props);
	figure.querySelectorAll("[data-bk-preset].is-active").forEach((button) => {
		button.classList.remove("is-active");
	});
	figure
		.querySelectorAll<HTMLSelectElement>("select[data-bk-preset-select]")
		.forEach((select) => {
			select.value = "";
		});
	document.dispatchEvent(
		new CustomEvent("bk:simulation-reset", { detail: { id: figure.id } }),
	);
	const playing =
		figure.dataset.bkPlaybackState !== "paused" &&
		figure.classList.contains("bk-object--maximized") &&
		!document.hidden;
	if (figure.dataset.bkResetHandler === "true") {
		iframe.contentWindow?.postMessage(
			{ type: "bk:reset", props, playing },
			"*",
		);
		return;
	}
	// Reloading is the only deterministic reset for legacy simulations with private state.
	delete figure.dataset.bkResetHandler;
	iframe.addEventListener(
		"load",
		() => {
			iframe.contentWindow?.postMessage({ type: "bk:set-props", props }, "*");
			postPlayback(
				figure,
				figure.dataset.bkPlaybackState !== "paused" &&
					figure.classList.contains("bk-object--maximized") &&
					!document.hidden,
			);
			iframe.contentWindow?.postMessage({ type: "bk:runtime-query" }, "*");
		},
		{ once: true },
	);
	if (iframe.hasAttribute("srcdoc")) {
		iframe.setAttribute("srcdoc", iframe.srcdoc);
	} else {
		const srcAttr = iframe.getAttribute("src");
		if (srcAttr) iframe.setAttribute("src", srcAttr);
	}
}

export function setPreviewActive(figure: HTMLElement, active: boolean): void {
	if (figure.classList.contains("bk-steps-object")) {
		figure.dispatchEvent(
			new CustomEvent(active ? "bk:steps-activate" : "bk:steps-deactivate", {
				bubbles: true,
			}),
		);
	}
	const frame = figure.querySelector(".bk-sim-preview");
	if (!frame) return;
	frame.classList.toggle("is-interactive", active);
	postPlayback(
		figure,
		active && figure.dataset.bkPlaybackState !== "paused" && !document.hidden,
	);
}
