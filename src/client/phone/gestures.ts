import type { PhoneOverlay } from "./types.js";
import { arrowIcon } from "./types.js";

export function attachSheetDismissGesture(
	sheet: HTMLElement,
	getOverlay: () => PhoneOverlay | null,
	onDismiss: () => void,
): () => void {
	let sheetStart: { x: number; y: number } | null = null;
	let sheetX = 0;
	let sheetY = 0;

	const resetSheet = () => {
		sheet.style.removeProperty("transform");
		sheet.style.removeProperty("transition");
		sheetStart = null;
		sheetX = sheetY = 0;
	};

	sheet.addEventListener(
		"touchstart",
		(event) => {
			const overlay = getOverlay();
			if (
				(overlay !== "contents" && overlay !== "appearance") ||
				event.touches.length !== 1 ||
				(event.target as Element).closest("input,select,textarea")
			)
				return;
			sheetStart = {
				x: event.touches[0]?.clientX ?? 0,
				y: event.touches[0]?.clientY ?? 0,
			};
		},
		{ passive: true },
	);

	sheet.addEventListener(
		"touchmove",
		(event) => {
			if (!sheetStart || event.touches.length !== 1) return;
			const touch = event.touches[0];
			if (!touch) return;
			const dx = touch.clientX - sheetStart.x;
			const dy = touch.clientY - sheetStart.y;
			sheetX = dx > Math.abs(dy) * 1.2 ? Math.max(0, dx) : 0;
			let scrolledContent = false;
			for (
				let node = event.target as HTMLElement | null;
				node;
				node = node.parentElement
			) {
				if (node.scrollTop > 1 && node.scrollHeight > node.clientHeight)
					scrolledContent = true;
				if (node === sheet) break;
			}
			if (scrolledContent && dy > 0 && !sheetX) {
				sheetStart.y = touch.clientY;
				return;
			}
			sheetY = dy > Math.abs(dx) * 1.2 && dy > 6 ? Math.max(0, dy) : 0;
			if (!sheetX && !sheetY) return;
			if (event.cancelable) event.preventDefault();
			sheet.style.transition = "none";
			sheet.style.transform = `translate(${sheetX}px,${sheetY}px)`;
		},
		{ passive: false },
	);

	sheet.addEventListener(
		"touchend",
		() => {
			const dismiss = sheetX >= 72 || sheetY >= 72;
			resetSheet();
			if (dismiss) onDismiss();
		},
		{ passive: true },
	);
	sheet.addEventListener("touchcancel", resetSheet, { passive: true });
	return resetSheet;
}

export function createLessonActionDecorator(main: HTMLElement): () => void {
	let codeMenuId = 0;

	const simplifyCodeActions = () => {
		for (const actions of main.querySelectorAll<HTMLElement>(
			".bk-runner-header-actions",
		)) {
			if (actions.querySelector(".bk-phone-code-more")) continue;
			const secondary = actions.querySelectorAll<HTMLButtonElement>(
				".bk-hint-btn, .bk-reset-btn, .bk-copy-btn",
			);
			if (!secondary.length) continue;
			const trigger = document.createElement("button");
			trigger.type = "button";
			trigger.className = "bk-phone-code-more";
			trigger.setAttribute("aria-label", "More code actions");
			trigger.innerHTML =
				'<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>';
			const menu = document.createElement("div");
			menu.id = `bk-phone-code-menu-${++codeMenuId}`;
			menu.className = "bk-phone-code-menu";
			menu.setAttribute("popover", "auto");
			trigger.setAttribute("popovertarget", menu.id);
			for (const button of secondary) {
				if (!button.matches(".bk-hint-btn")) {
					const label = document.createElement("span");
					label.textContent = button.matches(".bk-reset-btn")
						? "Reset code"
						: "Copy code";
					button.append(label);
				}
				menu.append(button);
			}
			menu.addEventListener("beforetoggle", (event) => {
				if ((event as ToggleEvent).newState !== "open") return;
				const rect = trigger.getBoundingClientRect();
				const viewport = window.visualViewport;
				const bottom =
					(viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight);
				menu.style.top = `${Math.max(12, Math.min(rect.bottom + 4, bottom - (secondary.length * 44 + 16)))}px`;
				menu.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - 188))}px`;
			});
			menu.addEventListener("click", (event) => {
				if ((event.target as Element).closest("button")) menu.hidePopover();
			});
			actions.append(trigger, menu);
		}
	};

	return () => {
		simplifyCodeActions();
		for (const badge of main.querySelectorAll<HTMLElement>(
			".bk-runner-badge",
		)) {
			badge.textContent = badge.textContent?.replace(/\s+Challenge$/, "") ?? "";
		}
		for (const direction of ["prev", "next"]) {
			const link = main.querySelector<HTMLAnchorElement>(
				`.bk-end-link--${direction}[href]`,
			);
			if (!link) continue;
			const title = link.querySelector("strong")?.textContent || "Lesson";
			link.setAttribute(
				"aria-label",
				`${direction === "prev" ? "Previous" : "Next"} lesson: ${title}`,
			);
			if (!link.querySelector(".bk-phone-action-icon")) {
				const icon = document.createElement("span");
				icon.className = "bk-phone-action-icon";
				icon.innerHTML = arrowIcon(direction === "prev");
				link.append(icon);
			}
		}
		for (const icon of main.querySelectorAll<HTMLElement>(
			".bk-phone-start > span:last-child, [data-phone-lesson] > span:last-child",
		)) {
			icon.innerHTML = arrowIcon();
		}
	};
}
