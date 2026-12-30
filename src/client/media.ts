import { bkIsPhone } from "./device.js";

/**
 * Shared helper to determine if current device context is a phone.
 * Uses shared policy: phone if matchMedia("(max-width: 767px), (max-height: 500px) and (pointer: coarse)").
 */
export const isPhoneDevice = bkIsPhone;

const EXPAND_SVG =
	'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';

function isExternalManagedObject(figure: Element): boolean {
	return Boolean(
		figure.querySelector(
			".bk-embed-interactive, .bk-steps-object, .bk-sim-preview, .bk-world-portal, [data-bk-lab-entry], [data-bk-expand-preview]",
		) ||
			figure.classList.contains("bk-steps-object") ||
			figure.classList.contains("bk-object--world"),
	);
}

function setCoreObjectMaximized(figure: HTMLElement, maximized: boolean): void {
	const btn = figure.querySelector<HTMLButtonElement>(".bk-object-maximize");
	if (maximized) {
		figure.classList.add("bk-object--maximized");
		if (btn) {
			btn.innerHTML = "&times;";
			btn.setAttribute("aria-label", "Exit expanded view");
			btn.title = "Exit expanded view (Esc)";
		}
		return;
	}
	figure.classList.remove("bk-object--maximized");
	if (btn) {
		btn.innerHTML = EXPAND_SVG;
		btn.setAttribute("aria-label", "Expand");
		btn.title = "Expand";
	}
}

/**
 * Wire media elements for mobile and desktop experiences:
 * - Keeps images and videos strictly inline on phones.
 * - Toggles expanded view for core figures (images, videos, YouTube) on desktop.
 * - Enforces playsinline to prevent automatic fullscreen video takeovers.
 */
export function bkWireMedia(): void {
	if (typeof document === "undefined") return;

	// Intercept clicks on phone to prevent images or media from opening expanded views
	document.addEventListener(
		"click",
		(e: MouseEvent) => {
			if (!isPhoneDevice()) return;

			const target = e.target as HTMLElement | null;
			if (!target) return;

			// On phone, prevent clicking maximize buttons
			const maximizeBtn = target.closest(".bk-object-maximize");
			if (maximizeBtn) {
				e.preventDefault();
				e.stopImmediatePropagation();
				return;
			}

			// On phone, keep images and videos inline
			const mediaEl = target.closest(".bk-media, img, video");
			if (mediaEl) {
				const figure = mediaEl.closest(".bk-object");
				if (figure?.classList.contains("bk-object--maximized")) {
					figure.classList.remove("bk-object--maximized");
					figure.classList.remove("bk-object--expanded");
				}
			}
		},
		true, // Capture phase to preempt bubbling workspace expand listeners
	);

	// Desktop toggle for core figures when not handled by an extension (e.g. simulations)
	document.addEventListener("click", (e: MouseEvent) => {
		if (e.defaultPrevented || isPhoneDevice()) return;
		const target = e.target as HTMLElement | null;
		const maximizeBtn = target?.closest<HTMLButtonElement>(
			".bk-object-maximize",
		);
		if (!maximizeBtn) return;
		const figure = maximizeBtn.closest<HTMLElement>(".bk-object");
		if (!figure || isExternalManagedObject(figure)) return;
		e.preventDefault();
		const next = !figure.classList.contains("bk-object--maximized");
		setCoreObjectMaximized(figure, next);
	});

	document.addEventListener("keydown", (e: KeyboardEvent) => {
		if (e.key !== "Escape" || isPhoneDevice()) return;
		const maximized = document.querySelectorAll<HTMLElement>(
			".bk-object.bk-object--maximized",
		);
		for (const figure of maximized) {
			if (!isExternalManagedObject(figure)) {
				setCoreObjectMaximized(figure, false);
			}
		}
	});

	// Prevent iOS video elements from invoking native fullscreen player
	document.addEventListener(
		"webkitbeginfullscreen",
		(e: Event) => {
			if (isPhoneDevice()) {
				e.preventDefault();
			}
		},
		true,
	);
}

/**
 * Initialize media elements on page load / navigation:
 * Sets playsinline and webkit-playsinline attributes on all video elements.
 */
export function bkInitMedia(): void {
	if (typeof document === "undefined") return;
	document.querySelectorAll<HTMLVideoElement>("video").forEach((video) => {
		video.setAttribute("playsinline", "");
		video.setAttribute("webkit-playsinline", "");
	});
}
