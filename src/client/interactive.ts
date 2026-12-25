import { bkIsPhone } from "./device.js";

let interactiveObs: IntersectionObserver | undefined;

export function bkInitInteractiveFrames(): void {
	if (!interactiveObs) {
		interactiveObs = new IntersectionObserver(
			(entries) => {
				entries.forEach((e) => {
					const frame = e.target as HTMLElement;
					const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
					if (
						frame.classList.contains("bk-sim-preview") &&
						frame.closest(".bk-object--maximized")
					) {
						return;
					}
					if (!e.isIntersecting) {
						if (frame.classList.contains("is-interactive")) {
							frame.classList.remove("is-interactive");
						}
						iframe?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
						const stepsCard = frame.closest?.(".bk-steps-object");
						if (stepsCard) {
							stepsCard.dispatchEvent(
								new CustomEvent("bk:steps-deactivate", { bubbles: true }),
							);
						}
					} else if (frame.dataset.isAnimation === "true") {
						iframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
					}
				});
			},
			{ threshold: 0, rootMargin: "0px" },
		);
	}

	interactiveObs.disconnect();
	if (bkIsPhone()) return;
	document.querySelectorAll(".bk-embed-interactive").forEach((frame) => {
		interactiveObs?.observe(frame);
	});
}

export function bkWireInteractiveFrames(): void {
	const interactiveHandler = (e: Event) => {
		if (bkIsPhone()) return;
		const target = e.target as HTMLElement | null;
		const obj = target?.closest?.(".bk-object");
		const activateFrame = obj
			? obj.querySelector(".bk-embed-interactive")
			: null;

		document
			.querySelectorAll(".bk-embed-interactive.is-interactive")
			.forEach((frame) => {
				if (frame !== activateFrame) {
					if (
						frame.classList.contains("bk-sim-preview") &&
						frame.closest(".bk-object--maximized")
					) {
						return;
					}
					frame.classList.remove("is-interactive");
					const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
					iframe?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
					const stepsCard = frame.closest?.(".bk-steps-object");
					if (stepsCard) {
						stepsCard.dispatchEvent(
							new CustomEvent("bk:steps-deactivate", { bubbles: true }),
						);
					}
				}
			});

		if (activateFrame) {
			if (activateFrame.classList.contains("bk-sim-preview")) return;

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
				if (!isCanvasClick && !isPlayOrReset) {
					return;
				}
			}

			if (!activateFrame.classList.contains("is-interactive")) {
				activateFrame.classList.add("is-interactive");
				const isPaused =
					isSteps && !obj?.querySelector(".bk-steps-btn--play.is-active");
				if (!isPaused) {
					const iframe =
						activateFrame.querySelector<HTMLIFrameElement>("iframe");
					iframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
				}
				if (isSteps && obj) {
					obj.dispatchEvent(
						new CustomEvent("bk:steps-activate", { bubbles: true }),
					);
				}
			}
		}
	};
	document.addEventListener("pointerdown", interactiveHandler, {
		passive: true,
	});
	document.addEventListener("focusin", interactiveHandler, { passive: true });

	let scrollTimeout: ReturnType<typeof setTimeout> | undefined;
	window.addEventListener(
		"scroll",
		() => {
			if (!document.body.classList.contains("bk-is-scrolling")) {
				document.body.classList.add("bk-is-scrolling");
			}
			clearTimeout(scrollTimeout);
			scrollTimeout = setTimeout(() => {
				document.body.classList.remove("bk-is-scrolling");
			}, 150);
		},
		{ capture: true, passive: true },
	);

	bkInitInteractiveFrames();

	document.addEventListener(
		"contentvisibilityautostatechange",
		(e: Event & { skipped?: boolean }) => {
			if (bkIsPhone() || document.hidden) return;
			const frame = e.target as HTMLElement | null;
			if (frame?.classList?.contains("bk-embed-interactive")) {
				const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
				if (!iframe?.contentWindow) return;

				if (e.skipped) {
					iframe.contentWindow.postMessage({ type: "bk:pause" }, "*");
				} else if (
					frame.dataset.isAnimation === "true" ||
					(frame.classList.contains("is-interactive") &&
						frame.closest<HTMLElement>(".bk-object")?.dataset
							.bkPlaybackState !== "paused")
				) {
					iframe.contentWindow.postMessage({ type: "bk:play" }, "*");
				}
			}
		},
		{ capture: true },
	);
}
