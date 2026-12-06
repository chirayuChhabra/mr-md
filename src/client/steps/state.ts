import { sanitizeBrowserHtml } from "../shared/sanitize-html.js";
import { bkApplyPropsToControls, bkGetCurrentProps } from "../simulation.js";
import { bkThemeColors } from "../theme.js";
import { speakText, stopSpeech } from "./speech.js";

export interface StepItem {
	id: string;
	title: string;
	targetHtml?: string;
	instruction?: string;
	instructionHtml?: string;
	promptHtml?: string;
	voice?: string;
	feedback?: string;
	feedbackHtml?: string;
	hint?: string;
	hintHtml?: string;
	audio?: string;
	initialProps?: Record<string, unknown>;
}

export interface StepsState {
	defaultProps: Record<string, unknown>;
	currentIndex: number;
	steps: StepItem[];
	solved: boolean[];
	isPlaying: boolean;
	isVoiceMuted: boolean;
	hasActivated: boolean;
	audioEl?: HTMLAudioElement | null;
}

export type StepsCardElement = HTMLElement & {
	__bkCurrentProps?: Record<string, unknown>;
	__bkResumeProps?: Record<string, unknown>;
};

export const stepsMap = new WeakMap<HTMLElement, StepsState>();

export function safeHtml(raw: string): string {
	return sanitizeBrowserHtml(raw);
}

export function formatMessage(raw: string): string {
	if (!raw) return "";
	const escaped = raw
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
	let formatted = escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
	formatted = formatted.replace(/`([^`]+)`/g, "<code>$1</code>");
	const win =
		typeof window !== "undefined"
			? (window as unknown as {
					katex?: {
						renderToString(s: string, o?: Record<string, unknown>): string;
					};
				})
			: null;
	if (win?.katex) {
		formatted = formatted.replace(/\$([^$]+)\$/g, (_: string, math: string) => {
			try {
				return (
					win.katex?.renderToString(math, { throwOnError: false }) ??
					`<em>${math}</em>`
				);
			} catch {
				return `<span style="font-family:serif;font-style:italic;">${math}</span>`;
			}
		});
	} else {
		formatted = formatted.replace(
			/\$([^$]+)\$/g,
			'<span style="font-family:serif;font-style:italic;">$1</span>',
		);
	}
	return safeHtml(formatted);
}

export function getStepsState(card: HTMLElement): StepsState | null {
	const existing = stepsMap.get(card);
	if (existing) return existing;
	const dataEl = card.querySelector(".bk-steps-data");
	if (!dataEl) return null;
	try {
		const steps = JSON.parse(dataEl.textContent || "[]");
		const list = Array.isArray(steps) ? (steps as StepItem[]) : [];
		const state: StepsState = {
			defaultProps: JSON.parse(
				card.querySelector(".bk-steps-default-props")?.textContent || "{}",
			),
			currentIndex: 0,
			steps: list,
			solved: new Array(list.length).fill(false),
			isPlaying: true,
			isVoiceMuted: false,
			hasActivated: false,
			audioEl: null,
		};
		stepsMap.set(card, state);
		return state;
	} catch (e) {
		console.warn("Failed to parse simulation steps:", e);
		return null;
	}
}

export function playStepAudio(_card: HTMLElement, state: StepsState): void {
	if (state.isVoiceMuted) return;
	const step = state.steps[state.currentIndex];
	if (!step) return;

	stopSpeech();
	if (state.audioEl) {
		state.audioEl.pause();
		state.audioEl = null;
	}

	if (step.audio) {
		const audio = new Audio(step.audio);
		state.audioEl = audio;
		audio.play().catch(() => {});
	} else if (step.voice) {
		speakText(step.voice, state);
	}
}

export function getHostThemeState() {
	const root = document.documentElement;
	const styles = getComputedStyle(root);
	return {
		theme: root.dataset.theme || "light",
		palette: root.dataset.palette || "ink",
		ui: root.dataset.ui || "standard",
		colors: bkThemeColors(styles),
	};
}

export function syncHostControls(
	card: StepsCardElement,
	props?: Record<string, unknown>,
): void {
	if (!props || typeof props !== "object") return;
	card.__bkCurrentProps = { ...bkGetCurrentProps(card), ...props };
	bkApplyPropsToControls(card, props);
	card.querySelectorAll("[data-bk-preset].is-active").forEach((button) => {
		button.classList.remove("is-active");
	});
	card.querySelectorAll("select[data-bk-preset-select]").forEach((sel) => {
		(sel as HTMLSelectElement).value = "";
	});
}

export function restoreTrialProps(
	card: StepsCardElement,
	step?: { initialProps?: Record<string, unknown> },
): Record<string, unknown> {
	const props = { ...getStepsState(card)?.defaultProps, ...step?.initialProps };
	syncHostControls(card, props);
	card.__bkCurrentProps = props;
	card.dispatchEvent(
		new CustomEvent("bk:simulation-reset", {
			bubbles: true,
			detail: { id: card.id },
		}),
	);
	return props;
}
