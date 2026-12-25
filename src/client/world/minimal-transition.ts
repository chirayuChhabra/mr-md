import { bkRegisterWorldTransition } from "./registry.js";
import type { WorldTransition } from "./types.js";

function resolvePortalRadius(portal: HTMLElement | null): number {
	const portalEl =
		portal ||
		(typeof document !== "undefined"
			? document.querySelector(".bk-world-card--minimal.bk-world-portal")
			: null);
	const computedRadius = portalEl
		? parseFloat(window.getComputedStyle(portalEl).borderRadius)
		: 12;
	return Number.isNaN(computedRadius) ? 12 : computedRadius;
}

export const minimalWorldTransition: WorldTransition = {
	id: "minimal",

	initInline() {},
	renderInline() {},

	traverse({ slot, startRect, portal, onComplete }) {
		const TOPBAR_H = 48;
		const screenW = window.innerWidth;
		const screenH = window.innerHeight - TOPBAR_H;

		const topClip = Math.max(0, startRect.top - TOPBAR_H);
		const leftClip = Math.max(0, startRect.left);
		const rightClip = Math.max(0, screenW - startRect.right);
		const bottomClip = Math.max(0, screenH - (startRect.bottom - TOPBAR_H));
		const radius = resolvePortalRadius(portal);

		slot.style.position = "absolute";
		slot.style.inset = "0";
		slot.style.width = "100%";
		slot.style.height = "100%";
		slot.style.clipPath = `inset(${topClip}px ${rightClip}px ${bottomClip}px ${leftClip}px round ${radius}px)`;
		slot.style.opacity = "1";
		slot.style.pointerEvents = "none";
		slot.style.willChange = "clip-path";

		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				slot.style.transition = "clip-path 0.42s cubic-bezier(0.16, 1, 0.3, 1)";
				slot.style.clipPath = "inset(0px 0px 0px 0px round 0px)";
			});
		});

		setTimeout(() => {
			if (slot.closest(".bk-world--exiting")) return;
			slot.style.transition = "";
			slot.style.clipPath = "";
			slot.style.pointerEvents = "";
			slot.style.willChange = "";
			onComplete();
		}, 460);
	},

	exit({ slot, endRect, portal, onComplete }) {
		const TOPBAR_H = 48;
		const screenW = window.innerWidth;
		const screenH = window.innerHeight - TOPBAR_H;

		const topClip = Math.max(0, endRect.top - TOPBAR_H);
		const leftClip = Math.max(0, endRect.left);
		const rightClip = Math.max(0, screenW - endRect.right);
		const bottomClip = Math.max(0, screenH - (endRect.bottom - TOPBAR_H));
		const radius = resolvePortalRadius(portal);

		slot.style.pointerEvents = "none";
		slot.style.willChange = "clip-path, opacity";
		slot.style.clipPath = "inset(0px 0px 0px 0px round 0px)";
		slot.style.transition =
			"clip-path 0.34s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.28s ease";

		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				slot.style.clipPath = `inset(${topClip}px ${rightClip}px ${bottomClip}px ${leftClip}px round ${radius}px)`;
				slot.style.opacity = "0.1";
			});
		});

		setTimeout(() => {
			slot.style.cssText = "";
			if (slot.isConnected) onComplete();
		}, 360);
	},
};

bkRegisterWorldTransition("minimal", minimalWorldTransition);
