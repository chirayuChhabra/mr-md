import { bkIsPhone } from "../device.js";
import { bkSyncLabPauseOverlay, bkWireWorkspace } from "../workspace.js";
import {
	bkInitSteps,
	handleStepsActivation,
	renderStepBadge,
	syncPlayButton,
	updateStepsStep,
} from "./lifecycle.js";
import { playSuccessChime, speakText, stopSpeech } from "./speech.js";
import {
	formatMessage,
	getHostThemeState,
	getStepsState,
	playStepAudio,
	restoreTrialProps,
	type StepsCardElement,
	safeHtml,
} from "./state.js";

let wiredStepsDocument: Document | null = null;

function findStepsCardBySource(
	source: MessageEventSource | null,
): StepsCardElement | null {
	if (!source) return null;
	for (const card of document.querySelectorAll<StepsCardElement>(
		".bk-steps-object",
	)) {
		const iframe = card.querySelector("iframe");
		try {
			if (iframe && iframe.contentWindow === source) return card;
		} catch {}
	}
	return null;
}

function handleStepCompleteMessage(
	card: StepsCardElement,
	data: { stepIndex?: unknown; feedback?: unknown; voice?: unknown },
): void {
	const state = getStepsState(card);
	if (!state) return;

	const solvedStep =
		typeof data.stepIndex === "number" ? data.stepIndex : state.currentIndex;
	if (solvedStep !== state.currentIndex || state.solved[state.currentIndex]) {
		return;
	}

	state.solved[state.currentIndex] = true;
	const isLastStep = state.currentIndex >= state.steps.length - 1;
	const allSolved = state.solved.every(Boolean);
	const currentStep = state.steps[state.currentIndex];
	const feedbackMsg =
		typeof data.feedback === "string"
			? data.feedback
			: currentStep?.feedback || "Step completed! Excellent job!";

	const feedback = card.querySelector<HTMLElement>(".bk-steps-feedback");
	if (!feedback) return;

	feedback.hidden = false;
	feedback.removeAttribute("hidden");
	feedback.classList.add("is-visible");

	const badgeEl = feedback.querySelector<HTMLElement>(
		".bk-steps-feedback-badge",
	);
	if (badgeEl) {
		badgeEl.textContent =
			isLastStep || allSolved ? "Steps Completed 🎉" : "Step Complete";
		badgeEl.classList.toggle("is-completed", isLastStep || allSolved);
	}

	const msgEl = feedback.querySelector<HTMLElement>(".bk-steps-feedback-msg");
	if (msgEl) {
		const rawFeedback = currentStep?.feedbackHtml || formatMessage(feedbackMsg);
		msgEl.innerHTML = safeHtml(rawFeedback);
	}
	const announcement = card.querySelector(".bk-steps-announcement");
	if (announcement) {
		announcement.textContent = `${badgeEl?.textContent || "Step Complete"}. ${msgEl?.textContent || feedbackMsg}`;
	}

	const nextBtn = feedback.querySelector<HTMLElement>(
		".bk-steps-feedback-next",
	);
	const restartBtn = feedback.querySelector<HTMLElement>(
		".bk-steps-feedback-restart",
	);
	if (nextBtn) nextBtn.style.display = isLastStep ? "none" : "";
	if (restartBtn) restartBtn.style.display = isLastStep ? "" : "none";

	const headerBadge = card.querySelector(".bk-steps-step-badge");
	if (headerBadge && (isLastStep || allSolved)) {
		headerBadge.textContent = "Completed ✓";
		headerBadge.classList.add("is-completed");
	}

	playSuccessChime(isLastStep || allSolved);
	if (!state.isVoiceMuted && typeof data.voice === "string" && data.voice) {
		speakText(data.voice, state);
	}

	const toolbarNext = card.querySelector<HTMLButtonElement>(
		".bk-steps-btn--next",
	);
	if (toolbarNext && state.currentIndex < state.steps.length - 1) {
		toolbarNext.disabled = false;
	}

	const dots = card.querySelectorAll(".bk-steps-dot");
	dots[state.currentIndex]?.classList.add("is-solved");
}

function handleStepsClick(e: MouseEvent): void {
	const target = e.target as HTMLElement | null;
	if (!target) return;

	const overlay = target.closest(".bk-embed-overlay");
	if (overlay) {
		const card = overlay.closest<StepsCardElement>(".bk-steps-object");
		if (card?.classList.contains("bk-object--maximized")) {
			handleStepsActivation(card);
		}
	}

	const prevBtn = target.closest(".bk-steps-btn--prev");
	if (prevBtn) {
		const card = prevBtn.closest<StepsCardElement>(".bk-steps-object");
		const state = card ? getStepsState(card) : null;
		if (card && state && state.currentIndex > 0) {
			updateStepsStep(card, state.currentIndex - 1, true);
		}
		return;
	}

	const nextBtn = target.closest(".bk-steps-btn--next");
	if (nextBtn) {
		const card = nextBtn.closest<StepsCardElement>(".bk-steps-object");
		const state = card ? getStepsState(card) : null;
		if (card && state && state.currentIndex < state.steps.length - 1) {
			updateStepsStep(card, state.currentIndex + 1, true);
		}
		return;
	}

	const playBtn = target.closest(".bk-steps-btn--play");
	if (playBtn) {
		const card = playBtn.closest<StepsCardElement>(".bk-steps-object");
		if (!card) return;
		const frame = card.querySelector(".bk-steps-frame, .bk-embed-interactive");
		const wasInteractive = frame?.classList.contains("is-interactive");
		const state = getStepsState(card);
		if (!state) return;

		if (!wasInteractive || !state.isPlaying) {
			handleStepsActivation(card);
		} else {
			state.isPlaying = false;
			card.dataset.bkPlaybackState = "paused";
			bkSyncLabPauseOverlay(card);
			if (frame && !card.classList.contains("bk-object--maximized")) {
				frame.classList.remove("is-interactive");
			}
			const iframe = card.querySelector("iframe");
			if (iframe?.contentWindow) {
				iframe.contentWindow.postMessage(
					{ type: "bk:sim-play-state", playing: false },
					"*",
				);
				iframe.contentWindow.postMessage({ type: "bk:pause" }, "*");
			}
			syncPlayButton(card, false);
			stopSpeech();
			state.audioEl?.pause();
		}
		return;
	}

	const resetBtn = target.closest(".bk-steps-btn--reset");
	if (resetBtn) {
		const card = resetBtn.closest<StepsCardElement>(".bk-steps-object");
		if (!card) return;
		handleStepsActivation(card);
		const state = getStepsState(card);
		if (!state) return;

		state.solved[state.currentIndex] = false;
		card
			.querySelectorAll(".bk-steps-dot")
			[state.currentIndex]?.classList.remove("is-solved");
		renderStepBadge(card, state.currentIndex, state.steps.length, false);
		const feedback = card.querySelector<HTMLElement>(".bk-steps-feedback");
		if (feedback) {
			feedback.hidden = true;
			feedback.setAttribute("hidden", "");
			feedback.classList.remove("is-visible");
		}
		const announcement = card.querySelector(".bk-steps-announcement");
		if (announcement) announcement.textContent = "";
		const trialProps = restoreTrialProps(card, state.steps[state.currentIndex]);
		const iframe = card.querySelector("iframe");
		if (iframe?.contentWindow) {
			iframe.contentWindow.postMessage(
				{
					type: "bk:steps-reset-step",
					stepIndex: state.currentIndex,
					props: trialProps,
					replaceProps: true,
				},
				"*",
			);
			if (state.isPlaying) {
				iframe.contentWindow.postMessage({ type: "bk:play" }, "*");
			}
		}
		return;
	}

	const audioBtn = target.closest(".bk-steps-btn--audio");
	if (audioBtn) {
		const card = audioBtn.closest<StepsCardElement>(".bk-steps-object");
		const state = card ? getStepsState(card) : null;
		if (!card || !state) return;
		if (state.isVoiceMuted) {
			state.isVoiceMuted = false;
			state.hasActivated = true;
			audioBtn.classList.add("is-active");
			audioBtn.setAttribute("title", "Mute voice narration");
			playStepAudio(card, state);
		} else {
			state.isVoiceMuted = true;
			stopSpeech();
			state.audioEl?.pause();
			audioBtn.classList.remove("is-active");
			audioBtn.setAttribute("title", "Enable voice narration");
		}
		return;
	}

	const hintBtn = target.closest(".bk-steps-btn--hint");
	if (hintBtn) {
		const card = hintBtn.closest<StepsCardElement>(".bk-steps-object");
		const popover = card?.querySelector<HTMLElement>(".bk-steps-hint-popover");
		if (popover) {
			const isHidden = popover.hidden;
			popover.hidden = !isHidden;
			if (!isHidden) {
				popover.setAttribute("hidden", "");
				popover.classList.remove("is-visible");
				hintBtn.classList.remove("is-active");
				hintBtn.setAttribute("aria-expanded", "false");
			} else {
				popover.removeAttribute("hidden");
				popover.classList.add("is-visible");
				hintBtn.classList.add("is-active");
				hintBtn.setAttribute("aria-expanded", "true");
			}
		}
		return;
	}

	const hintClose = target.closest(".bk-steps-hint-close");
	if (hintClose) {
		const popover = hintClose.closest<HTMLElement>(".bk-steps-hint-popover");
		if (popover) {
			popover.hidden = true;
			popover.setAttribute("hidden", "");
			popover.classList.remove("is-visible");
			const hintBtnEl = popover
				.closest(".bk-steps-object")
				?.querySelector<HTMLElement>(".bk-steps-btn--hint");
			hintBtnEl?.classList.remove("is-active");
			hintBtnEl?.setAttribute("aria-expanded", "false");
		}
		return;
	}

	const dotBtn = target.closest(".bk-steps-dot");
	if (dotBtn) {
		const card = dotBtn.closest<StepsCardElement>(".bk-steps-object");
		const stepIdx = parseInt(dotBtn.getAttribute("data-step") || "0", 10);
		const state = card ? getStepsState(card) : null;
		if (
			card &&
			state &&
			stepIdx >= 0 &&
			stepIdx < state.steps.length &&
			stepIdx !== state.currentIndex
		) {
			updateStepsStep(card, stepIdx, true);
		}
		return;
	}

	const feedbackNext = target.closest(".bk-steps-feedback-next");
	if (feedbackNext) {
		const card = feedbackNext.closest<StepsCardElement>(".bk-steps-object");
		const state = card ? getStepsState(card) : null;
		if (card && state && state.currentIndex < state.steps.length - 1) {
			updateStepsStep(card, state.currentIndex + 1, true);
		}
		return;
	}

	const feedbackRestart = target.closest(".bk-steps-feedback-restart");
	if (feedbackRestart) {
		const card = feedbackRestart.closest<StepsCardElement>(".bk-steps-object");
		const state = card ? getStepsState(card) : null;
		if (!card || !state) return;
		state.solved.fill(false);
		updateStepsStep(card, 0, true);
		const trialProps = restoreTrialProps(card, state.steps[0]);
		const iframe = card.querySelector("iframe");
		if (iframe?.contentWindow) {
			iframe.contentWindow.postMessage(
				{
					type: "bk:steps-reset-step",
					stepIndex: 0,
					props: trialProps,
					replaceProps: true,
				},
				"*",
			);
			if (state.isPlaying) {
				iframe.contentWindow.postMessage({ type: "bk:play" }, "*");
			}
		}
	}
}

export function bkWireSteps(): void {
	bkWireWorkspace();
	if (wiredStepsDocument === document) return;
	wiredStepsDocument = document;
	bkInitSteps();

	document.addEventListener("bk:steps-activate", (e) => {
		if (bkIsPhone()) return;
		const card = (e.target as HTMLElement | null)?.closest?.(
			".bk-steps-object",
		) as StepsCardElement | null;
		if (card) handleStepsActivation(card);
	});

	document.addEventListener("bk:steps-deactivate", (e) => {
		const card = (e.target as HTMLElement | null)?.closest?.(
			".bk-steps-object",
		) as StepsCardElement | null;
		if (!card) return;
		card
			.querySelector(".bk-embed-interactive")
			?.classList.remove("is-interactive");
		card
			.querySelector("iframe")
			?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
		stopSpeech();
		const state = getStepsState(card);
		if (state) {
			state.isPlaying = false;
			card.dataset.bkPlaybackState = "paused";
			bkSyncLabPauseOverlay(card);
			state.audioEl?.pause();
			syncPlayButton(card, false);
		}
	});

	document.addEventListener("click", handleStepsClick);

	window.addEventListener("message", (e) => {
		if (!e.data || typeof e.data !== "object") return;
		const data = e.data as Record<string, unknown>;

		if (data.type === "bk:request-theme") {
			const themeState = getHostThemeState();
			if (e.source && "postMessage" in e.source) {
				(e.source as Window).postMessage(
					{ type: "bk:theme-sync", state: themeState },
					"*",
				);
			}
			return;
		}

		if (data.type === "bk:steps-user-interacted") {
			const card = findStepsCardBySource(e.source);
			if (card) handleStepsActivation(card);
			return;
		}

		if (data.type === "bk:steps-ready") {
			const card = findStepsCardBySource(e.source);
			if (!card) return;
			const state = getStepsState(card);
			if (!state) return;
			const wasPlaying = state.isPlaying;
			updateStepsStep(card, state.currentIndex, false);
			const isInteractive = card
				.querySelector(".bk-steps-frame, .bk-embed-interactive")
				?.classList.contains("is-interactive");
			if (isInteractive && wasPlaying) {
				handleStepsActivation(card);
			} else {
				card
					.querySelector("iframe")
					?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
			}
			return;
		}

		if (data.type === "bk:steps-complete") {
			const card = findStepsCardBySource(e.source);
			if (card) handleStepCompleteMessage(card, data);
		}
	});
}
