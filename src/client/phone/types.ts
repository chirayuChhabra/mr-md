import type { PhoneDrawerPanel } from "../ui.js";

export interface SearchPassage {
	key: string;
	id: string;
	title: string;
	section: string;
	text: string;
	searchText: string;
	searchSection: string;
	searchBody: string;
}

export type NavigationMode = "push" | "replace" | "pop";
export type PhoneOverlay = PhoneDrawerPanel | "search";

export type OverlayAction =
	| { type: "open"; overlay: PhoneOverlay }
	| { type: "dismiss" };

export type RouteAction =
	| { type: "navigate"; url: URL; mode: Exclude<NavigationMode, "pop"> }
	| { type: "section"; url: URL }
	| { type: "course" };

export interface PhoneHistoryEntry {
	index: number;
	overlay: PhoneOverlay | null;
}

export interface Screen {
	element: HTMLElement;
	scroll: number;
}

export function readPhoneEntry(state: unknown): PhoneHistoryEntry {
	const entry = (state as { bkPhone?: Partial<PhoneHistoryEntry> } | null)
		?.bkPhone;
	const { index, overlay } = entry ?? {};
	return {
		index:
			typeof index === "number" && Number.isSafeInteger(index) && index >= 0
				? index
				: 0,
		overlay:
			overlay === "contents" || overlay === "appearance" || overlay === "search"
				? overlay
				: null,
	};
}

export function requiredElement<T extends Element = HTMLElement>(
	root: ParentNode,
	selector: string,
): T {
	const element = root.querySelector<T>(selector);
	if (!element) throw new Error(`Missing phone UI element: ${selector}`);
	return element;
}

export function arrowIcon(left = false): string {
	return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${left ? "M19 12H5m6-6-6 6 6 6" : "M5 12h14m-6-6 6 6-6 6"}"/></svg>`;
}

const PASSAGE_SELECTOR =
	".bk-content h1, .bk-content h2, .bk-content h3, .bk-content h4, .bk-content p, .bk-content pre, .bk-content li, .bk-content [data-mrmd-search-self], .bk-content [data-mrmd-search-text]";

export function preparePassages(root: ParentNode): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>(PASSAGE_SELECTOR))
		.filter(
			(el) =>
				!el.closest(".bk-end-nav, [data-mrmd-no-search], .bk-object") &&
				(!el.closest("[data-mrmd-search-self]") ||
					el.matches("[data-mrmd-search-self]")),
		)
		.map((el, index) => {
			if (!el.id) el.id = `bk-phone-match-${index}`;
			return el;
		});
}
