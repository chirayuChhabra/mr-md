import { bkIsPhone } from "../device.js";
import { bkGetCurrentProps } from "../simulation.js";
import { bkSyncLabPauseOverlay } from "../workspace.js";
import { stopSpeech } from "./speech.js";
import {
	formatMessage,
	getStepsState,
	playStepAudio,
	restoreTrialProps,
	type StepsCardElement,
	safeHtml,
	syncHostControls,
} from "./state.js";

export function syncPlayButton(card: HTMLElement, playing: boolean): void {
	const playBtn = card.querySelector<HTMLElement>(".bk-steps-btn--play");
	if (!playBtn) return;
	playBtn.classList.toggle("is-active", playing);
	playBtn.setAttribute(
		"title",
		playing ? "Pause simulation (Space)" : "Play simulation (Space)",
	);
	playBtn.setAttribute(
		"aria-label",
		playing ? "Pause simulation" : "Play simulation",
	);
	const iconPause = playBtn.querySelector<HTMLElement>(".bk-icon-pause");
	const iconPlay = playBtn.querySelector<HTMLElement>(".bk-icon-play");
	if (iconPause) iconPause.style.display = playing ? "" : "none";
	if (iconPlay) iconPlay.style.display = playing ? "none" : "";
}

export function renderStepBadge(
	card: HTMLElement,
	index: number,
	total: number,
	allSolved: boolean,
): void {
	const headerBadge = card.querySelector(".bk-steps-step-badge");
	if (!headerBadge) return;
	headerBadge.replaceChildren();
	if (allSolved) {
		headerBadge.textContent = "Completed ✓";
		headerBadge.classList.add("is-completed");
		return;
	}
	const stepCur = document.createElement("strong");
	stepCur.className = "bk-step-cur";
	stepCur.textContent = String(index + 1);
	headerBadge.append("Step ", stepCur, ` of ${total}`);
	headerBadge.classList.remove("is-completed");
}

export function handleStepsActivation(card: HTMLElement): void {
	const frame = card.querySelector(".bk-steps-frame, .bk-embed-interactive");
	if (frame && !frame.classList.contains("is-interactive")) {
		frame.classList.add("is-interactive");
	}
	document
		.querySelectorAll(".bk-embed-interactive.is-interactive")
		.forEach((otherFrame) => {
			if (otherFrame !== frame) {
				otherFrame.classList.remove("is-interactive");
				const iframe = otherFrame.querySelector("iframe");
				iframe?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
				const stepsCard = otherFrame.closest?.(".bk-steps-object");
				if (stepsCard) {
					stepsCard.dispatchEvent(
						new CustomEvent("bk:steps-deactivate", { bubbles: true }),
					);
				}
			}
		});

	const state = getStepsState(card);
	if (!state) return;
	state.isPlaying = true;
	card.dataset.bkPlaybackState = "playing";
	bkSyncLabPauseOverlay(card);

	const iframe = card.querySelector("iframe");
	iframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
	iframe?.contentWindow?.postMessage(
		{ type: "bk:sim-play-state", playing: true },
		"*",
	);
	syncPlayButton(card, true);
	if (!state.isVoiceMuted && !state.hasActivated) {
		state.hasActivated = true;
		playStepAudio(card, state);
	}
}

export function updateStepsStep(
	card: StepsCardElement,
	targetIndex: number,
	triggerVoice = true,
	preservePlayback = false,
): void {
	const state = getStepsState(card);
	if (!state?.steps.length) return;
	if (targetIndex < 0 || targetIndex >= state.steps.length) return;

	if (!preservePlayback) {
		stopSpeech();

		if (state.audioEl) {
			state.audioEl.pause();
			state.audioEl = null;
		}
	}

	state.currentIndex = targetIndex;
	const step = state.steps[targetIndex];

	renderStepBadge(
		card,
		targetIndex,
		state.steps.length,
		state.solved.every(Boolean),
	);

	const titleEl = card.querySelector(".bk-steps-step-title");
	if (titleEl) titleEl.textContent = step.title;

	let targetEl = card.querySelector<HTMLElement>(".bk-steps-step-target");
	const targetHtml = step.targetHtml;
	if (targetHtml) {
		if (!targetEl) {
			targetEl = document.createElement("span");
			targetEl.className = "bk-steps-step-target";
			card.querySelector(".bk-steps-title-group")?.appendChild(targetEl);
		}
		targetEl.innerHTML = safeHtml(targetHtml);
		targetEl.style.display = "";
	} else if (targetEl) {
		targetEl.style.display = "none";
	}

	const instructionHtml =
		step.instructionHtml || step.promptHtml || step.instruction || "";
	let instructionEl = card.querySelector(".bk-steps-instruction-text");
	let banner = card.querySelector<HTMLElement>(".bk-steps-instruction");
	if (instructionHtml) {
		if (!banner) {
			banner = document.createElement("div");
			banner.className = "bk-steps-instruction";
			const badge = document.createElement("span");
			badge.className = "bk-steps-instruction-badge";
			badge.textContent = "What to do";
			const textSpan = document.createElement("span");
			textSpan.className = "bk-steps-instruction-text";
			banner.append(badge, textSpan);

			const parentBanner = card.querySelector(".bk-steps-banner");
			const hintPopover = card.querySelector(".bk-steps-hint-popover");
			if (hintPopover && parentBanner) {
				parentBanner.insertBefore(banner, hintPopover);
			} else if (parentBanner) {
				parentBanner.appendChild(banner);
			}
			instructionEl = textSpan;
		}
		if (instructionEl) {
			instructionEl.innerHTML = safeHtml(instructionHtml);
		}
		banner.style.display = "";
	} else if (banner) {
		banner.style.display = "none";
	}

	const trialProps = restoreTrialProps(card, step);

	if (!preservePlayback) {
		state.isPlaying = false;
		card.dataset.bkPlaybackState = "paused";
		bkSyncLabPauseOverlay(card);
		syncPlayButton(card, false);
	} else {
		syncPlayButton(card, state.isPlaying);
	}

	const frame = card.querySelector<HTMLElement>(
		".bk-steps-frame, .bk-embed-interactive",
	);
	if (frame) {
		frame.classList.toggle(
			"is-interactive",
			card.classList.contains("bk-object--maximized"),
		);
	}

	const hintBtn = card.querySelector<HTMLElement>(".bk-steps-btn--hint");
	const hintPopover = card.querySelector<HTMLElement>(".bk-steps-hint-popover");
	if (hintPopover) {
		hintPopover.hidden = true;
		hintPopover.setAttribute("hidden", "");
		hintPopover.classList.remove("is-visible");
		const hintContent = hintPopover.querySelector(".bk-steps-hint-content");
		if (hintContent) {
			hintContent.innerHTML = safeHtml(
				step.hintHtml || formatMessage(step.hint || ""),
			);
		}
	}
	if (hintBtn) {
		hintBtn.classList.remove("is-active");
		hintBtn.setAttribute("aria-expanded", "false");
		if (step.hintHtml || step.hint) {
			hintBtn.style.display = "";
			hintBtn.removeAttribute("disabled");
		} else {
			hintBtn.style.display = "none";
		}
	}

	const prevBtn = card.querySelector<HTMLButtonElement>(".bk-steps-btn--prev");
	if (prevBtn) prevBtn.disabled = targetIndex === 0;

	const nextBtn = card.querySelector<HTMLButtonElement>(".bk-steps-btn--next");
	if (nextBtn) {
		nextBtn.disabled = targetIndex >= state.steps.length - 1;
	}

	card.querySelectorAll(".bk-steps-dot").forEach((dot, idx) => {
		dot.classList.toggle("is-active", idx === targetIndex);
		dot.classList.toggle("is-solved", Boolean(state.solved[idx]));
	});

	const feedback = card.querySelector<HTMLElement>(".bk-steps-feedback");
	if (feedback) {
		feedback.hidden = true;
		feedback.setAttribute("hidden", "");
		feedback.classList.remove("is-visible");
	}
	const announcement = card.querySelector(".bk-steps-announcement");
	if (announcement) announcement.textContent = "";

	if (triggerVoice && !state.isVoiceMuted) {
		state.hasActivated = true;
		playStepAudio(card, state);
	}

	const iframe = card.querySelector("iframe");
	if (iframe?.contentWindow) {
		iframe.contentWindow.postMessage(
			{
				type: "bk:steps-set-step",
				stepIndex: targetIndex,
				step,
				props: trialProps,
				replaceProps: true,
			},
			"*",
		);
		iframe.contentWindow.postMessage({ type: "bk:pause" }, "*");
		iframe.contentWindow.postMessage(
			{ type: "bk:sim-play-state", playing: false },
			"*",
		);
	}
}

export function bkMountSteps(card: StepsCardElement): void {
	if (bkIsPhone()) return;
	const slot = card.querySelector(".bk-steps-frame-slot");
	const template = card.querySelector<HTMLTemplateElement>(
		".bk-steps-frame-template",
	);
	if (slot && template && !slot.querySelector("iframe")) {
		const clone = template.content.cloneNode(true);
		slot.appendChild(clone);
		slot.querySelector("iframe")?.addEventListener(
			"load",
			() => {
				const state = getStepsState(card);
				if (state) {
					const wasPlaying = state.isPlaying;
					const props = card.__bkResumeProps;
					updateStepsStep(card, state.currentIndex, false, true);
					if (props) {
						syncHostControls(card, props);
						card
							.querySelector("iframe")
							?.contentWindow?.postMessage(
								{ type: "bk:set-props", props },
								"*",
							);
						delete card.__bkResumeProps;
					}
					if (wasPlaying) {
						const loadedIframe = card.querySelector("iframe");
						loadedIframe?.contentWindow?.postMessage(
							{ type: "bk:sim-play-state", playing: true },
							"*",
						);
						loadedIframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
					}
				}
			},
			{ once: true },
		);
	}
}

export function bkUnmountSteps(card: StepsCardElement): void {
	if (card.querySelector(".bk-steps-frame-slot iframe")) {
		card.__bkResumeProps = { ...bkGetCurrentProps(card) };
	}
	const slot = card.querySelector(".bk-steps-frame-slot");
	if (slot) {
		const iframe = slot.querySelector("iframe");
		if (iframe?.contentWindow) {
			try {
				iframe.contentWindow.postMessage({ type: "bk:pause" }, "*");
			} catch (_) {}
		}
		slot.replaceChildren();
	}
	stopSpeech();
}

export function bkSyncAllSteps(): void {
	const isPhone = bkIsPhone();
	document
		.querySelectorAll<StepsCardElement>(".bk-steps-object")
		.forEach((card) => {
			if (isPhone) {
				bkUnmountSteps(card);
			} else {
				const hadIframe = Boolean(
					card.querySelector(".bk-steps-frame-slot iframe"),
				);
				bkMountSteps(card);
				const state = getStepsState(card);
				if (state && !hadIframe) {
					updateStepsStep(card, state.currentIndex, false, true);
				}
			}
		});
}

export function bkInitSteps(): void {
	bkSyncAllSteps();
}
