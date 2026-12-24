import { unmountClientExtensions } from "./extensions.js";
import { lessonHistory } from "./lesson-history.js";
import { bkUnmountSteps } from "./steps/lifecycle.js";
import type { StepsCardElement } from "./steps/state.js";
import { bkCollapseLab } from "./workspace.js";
import { bkExitWorld } from "./world.js";

const engineNavigation = 'meta[name="bk-engine-navigation"]';
const shellParts = [".bk-main", ".bk-nav", ".bk-sidebar-header", ".bk-topbar"];

interface LessonUpdate {
	reason: "navigation" | "reload";
	commit: (main: HTMLElement | null, replacedTransient: boolean) => void;
}

export function applyLessonDocument(
	next: Document,
	{ reason, commit }: LessonUpdate,
): "applied" | "full-document" {
	if (
		document.querySelector(engineNavigation) ||
		next.querySelector(engineNavigation) ||
		(reason === "reload" &&
			document.documentElement.hasAttribute("data-phone-app"))
	)
		return "full-document";

	const incoming = shellParts.map((selector) => next.querySelector(selector));
	if (!incoming[0] || !incoming[1] || !incoming[2]) return "full-document";

	const replacedTransient = lessonHistory().closeForNavigation();
	bkCollapseLab(true);
	bkExitWorld(undefined, { fromPopstate: true, immediate: true });
	for (const card of document.querySelectorAll<StepsCardElement>(
		".bk-steps-object",
	)) {
		bkUnmountSteps(card);
	}
	// An expanded lab moves the top bar. Resolve the live shell after cleanup.
	for (const [index, selector] of shellParts.entries()) {
		const source = incoming[index];
		const target = document.querySelector(selector);
		if (source && target) {
			unmountClientExtensions(target);
			target.innerHTML = source.innerHTML;
		}
	}
	const shell = document.querySelector(".bk-shell");
	shell?.removeAttribute("data-mobile-open");
	if (next.querySelector(".bk-shell[data-is-chapter]")) {
		shell?.setAttribute("data-is-chapter", "true");
	} else {
		shell?.removeAttribute("data-is-chapter");
	}
	document.title = next.title;
	commit(document.querySelector(".bk-main"), replacedTransient);
	window.dispatchEvent(new Event("bk-page-loaded"));
	return "applied";
}

let liveStyles: Element[] | undefined;

export async function reloadLessonDocument(next: Document): Promise<boolean> {
	await lessonHistory().closeForReload();
	const scroll = {
		main: document.querySelector(".bk-main")?.scrollTop ?? 0,
		nav: document.querySelector(".bk-nav")?.scrollTop ?? 0,
		x: window.scrollX,
		y: window.scrollY,
	};
	return (
		applyLessonDocument(next, {
			reason: "reload",
			commit(main) {
				if (main) main.scrollTop = scroll.main;
				const nav = document.querySelector(".bk-nav");
				if (nav) nav.scrollTop = scroll.nav;
				window.scrollTo(scroll.x, scroll.y);

				const previous =
					liveStyles ??
					Array.from(
						document.head.querySelectorAll('link[rel="stylesheet"], style'),
					);
				liveStyles = Array.from(
					next.head.querySelectorAll('link[rel="stylesheet"], style'),
				);
				for (const style of liveStyles) {
					if (style instanceof HTMLLinkElement) {
						const href = new URL(
							style.getAttribute("href") ?? "",
							document.baseURI,
						);
						if (href.origin === location.origin)
							href.searchParams.set("t", String(Date.now()));
						style.href = href.href;
					}
					document.head.append(style);
				}
				if (previous) {
					setTimeout(() => {
						for (const style of previous) style.remove();
					}, 50);
				}
				document.getElementById("bk-dev-error")?.remove();
			},
		}) === "applied"
	);
}
