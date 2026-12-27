import { bkIsPhone } from "./device.js";

let interactiveObs: IntersectionObserver | undefined;

function isManagedEmbed(frame: Element | null | undefined): boolean {
	return Boolean(
		frame && frame.getAttribute("data-bk-embed-managed") === "true",
	);
}

export function bkInitInteractiveFrames(): void {
	if (!interactiveObs) {
		interactiveObs = new IntersectionObserver(
			(entries) => {
				entries.forEach((e) => {
					const frame = e.target as HTMLElement;
					if (isManagedEmbed(frame)) return;
					const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
					if (!e.isIntersecting) {
						if (frame.classList.contains("is-interactive")) {
							frame.classList.remove("is-interactive");
						}
						iframe?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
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
		if (!isManagedEmbed(frame)) {
			interactiveObs?.observe(frame);
		}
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
				if (frame !== activateFrame && !isManagedEmbed(frame)) {
					frame.classList.remove("is-interactive");
					const iframe = frame.querySelector<HTMLIFrameElement>("iframe");
					iframe?.contentWindow?.postMessage({ type: "bk:pause" }, "*");
				}
			});

		if (activateFrame && !isManagedEmbed(activateFrame)) {
			if (!activateFrame.classList.contains("is-interactive")) {
				activateFrame.classList.add("is-interactive");
				const iframe = activateFrame.querySelector<HTMLIFrameElement>("iframe");
				iframe?.contentWindow?.postMessage({ type: "bk:play" }, "*");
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
			if (
				frame?.classList?.contains("bk-embed-interactive") &&
				!isManagedEmbed(frame)
			) {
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
