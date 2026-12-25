let audioCtx: AudioContext | null = null;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let speechDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function getAudioContext(): AudioContext | null {
	if (!audioCtx && typeof window !== "undefined") {
		const AudioContextClass =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext })
				.webkitAudioContext;
		if (AudioContextClass) audioCtx = new AudioContextClass();
	}
	if (audioCtx && audioCtx.state === "suspended") {
		audioCtx.resume().catch(() => {});
	}
	return audioCtx;
}

export function playSuccessChime(isFanfare = false): void {
	try {
		const ctx = getAudioContext();
		if (!ctx) return;
		const now = ctx.currentTime;
		const notes = isFanfare
			? [523.25, 659.25, 783.99, 1046.5, 1318.51]
			: [523.25, 659.25, 783.99, 1046.5];
		notes.forEach((freq, i) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = "sine";
			osc.frequency.setValueAtTime(freq, now + i * 0.07);
			gain.gain.setValueAtTime(0, now + i * 0.07);
			gain.gain.linearRampToValueAtTime(0.08, now + i * 0.07 + 0.015);
			gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.25);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(now + i * 0.07);
			osc.stop(now + i * 0.07 + 0.26);
		});
	} catch {
		// AudioContext may be blocked before user interaction
	}
}

function cleanTextForSpeech(raw: string): string {
	if (!raw) return "";
	return raw
		.replace(/<[^>]+>/g, " ")
		.replace(/\$\$[\s\S]*?\$\$/g, " ")
		.replace(/\$[^$]+\$/g, " ")
		.replace(/[*_#`~[\]()]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

export function speakText(
	text: string,
	state?: { isVoiceMuted?: boolean } | null,
): void {
	if (
		state?.isVoiceMuted ||
		typeof window === "undefined" ||
		!("speechSynthesis" in window)
	)
		return;
	try {
		stopSpeech();
		const clean = cleanTextForSpeech(text);
		if (!clean) return;

		if (window.speechSynthesis.paused) {
			window.speechSynthesis.resume();
		}

		const utterance = new SpeechSynthesisUtterance(clean);
		currentUtterance = utterance;
		utterance.rate = 0.96;
		utterance.pitch = 1.0;

		const applyVoice = () => {
			const voices = window.speechSynthesis.getVoices();
			if (voices.length > 0) {
				const preferredVoice = voices.find(
					(v) =>
						v.lang.startsWith("en") &&
						(v.name.includes("Samantha") ||
							v.name.includes("Google") ||
							v.name.includes("Natural") ||
							v.name.includes("Daniel") ||
							v.name.includes("Alex") ||
							v.name.includes("Victoria") ||
							v.name.includes("Karen")),
				);
				if (preferredVoice) {
					utterance.voice = preferredVoice;
				}
			}
		};

		applyVoice();
		if (window.speechSynthesis.getVoices().length === 0) {
			window.speechSynthesis.onvoiceschanged = () => {
				applyVoice();
			};
		}

		utterance.onend = () => {
			if (currentUtterance === utterance) {
				currentUtterance = null;
			}
		};
		utterance.onerror = () => {
			if (currentUtterance === utterance) {
				currentUtterance = null;
			}
		};

		if (speechDebounceTimer) clearTimeout(speechDebounceTimer);
		speechDebounceTimer = setTimeout(() => {
			if (state?.isVoiceMuted) return;
			try {
				window.speechSynthesis.speak(utterance);
				if (window.speechSynthesis.paused) {
					window.speechSynthesis.resume();
				}
			} catch {}
		}, 15);
	} catch {
		// Speech synthesis blocked or unavailable
	}
}

export function stopSpeech(): void {
	if (speechDebounceTimer) {
		clearTimeout(speechDebounceTimer);
		speechDebounceTimer = null;
	}
	currentUtterance = null;
	if (typeof window !== "undefined" && "speechSynthesis" in window) {
		try {
			window.speechSynthesis.cancel();
		} catch {}
	}
}
