import { CLOSE_ICON } from "../../simulation-toolbar.js";

interface SidebarState {
	shell: HTMLElement;
	collapsed: string | null;
	mobileOpen: string | null;
	sidebar: HTMLElement | null;
	sidebarInert: boolean;
	sidebarHidden: string | null;
	toggle: HTMLElement | null;
	expanded: string | null;
	main: HTMLElement | null;
	mainInert: boolean;
	overflowY: string;
}

let savedSidebar: SidebarState | null = null;
let relocatedTopbar: HTMLElement | null = null;
let topbarPlaceholder: Comment | null = null;

const inertElements = new Map<HTMLElement, boolean>();
export const modalAttributes = new Map<Element, Map<string, string | null>>();

export function isHTMLElement(el: unknown): el is HTMLElement {
	if (!el || typeof el !== "object") return false;
	const globalEl =
		(typeof HTMLElement !== "undefined" ? HTMLElement : null) ||
		(el as Element).ownerDocument?.defaultView?.HTMLElement;
	if (globalEl) return el instanceof globalEl;
	return "nodeType" in el && (el as Element).nodeType === 1;
}

export function hideWorkspaceSidebar(): void {
	const shell = document.querySelector<HTMLElement>(".bk-shell");
	if (!shell) return;
	const sidebar = shell.querySelector<HTMLElement>(".bk-sidebar");
	const toggle = document.getElementById("bk-topbar-sidebar-toggle");
	const main = shell.querySelector<HTMLElement>(".bk-main");
	savedSidebar ??= {
		shell,
		collapsed: shell.getAttribute("data-collapsed"),
		mobileOpen: shell.getAttribute("data-mobile-open"),
		sidebar,
		sidebarInert: sidebar?.inert ?? false,
		sidebarHidden: sidebar?.getAttribute("aria-hidden") ?? null,
		toggle,
		expanded: toggle?.getAttribute("aria-expanded") ?? null,
		main,
		mainInert: main?.inert ?? false,
		overflowY: main?.style.overflowY ?? "",
	};
	shell.setAttribute("data-collapsed", "true");
	shell.removeAttribute("data-mobile-open");
	if (sidebar) {
		sidebar.inert = true;
		sidebar.setAttribute("aria-hidden", "true");
	}
	toggle?.setAttribute("aria-expanded", "false");
	if (main) {
		main.inert = false;
		main.style.overflowY = "";
	}
}

export function restoreWorkspaceSidebar(): void {
	const state = savedSidebar;
	savedSidebar = null;
	if (!state) return;
	for (const [el, name, value] of [
		[state.shell, "data-collapsed", state.collapsed],
		[state.shell, "data-mobile-open", state.mobileOpen],
		[state.sidebar, "aria-hidden", state.sidebarHidden],
		[state.toggle, "aria-expanded", state.expanded],
	] as const) {
		if (!el) continue;
		if (value === null) el.removeAttribute(name);
		else el.setAttribute(name, value);
	}
	if (state.sidebar) state.sidebar.inert = state.sidebarInert;
	if (state.main) {
		state.main.inert = state.mainInert;
		state.main.style.overflowY = state.overflowY;
	}
}

export function restoreHeader(): void {
	const topbar = document.getElementById("bk-topbar") || relocatedTopbar;
	topbar?.querySelector("#bk-lab-exit-topbar-btn")?.remove();
	(topbar || document).querySelectorAll(".bk-lab-crumb").forEach((el) => {
		el.remove();
	});
	(topbar || document)
		.querySelectorAll<HTMLElement>(
			".bk-topbar-active-section, .bk-topbar-active-sep",
		)
		.forEach((el) => {
			if (el.dataset.bkSavedDisplay !== undefined) {
				el.style.display = el.dataset.bkSavedDisplay;
				delete el.dataset.bkSavedDisplay;
			}
		});
	if (topbar && topbarPlaceholder) topbarPlaceholder.replaceWith(topbar);
	topbarPlaceholder = null;
	relocatedTopbar = null;
}

export function attachExpandedHeader(
	figure: HTMLElement,
	onCollapse: () => void,
): HTMLElement | null {
	const topbar = document.getElementById("bk-topbar");
	if (!topbar?.parentNode) return null;
	relocatedTopbar = topbar;
	topbarPlaceholder = document.createComment("topbar");
	topbar.before(topbarPlaceholder);
	figure.prepend(topbar);
	const exit = document.createElement("button");
	exit.id = "bk-lab-exit-topbar-btn";
	exit.type = "button";
	exit.className = "bk-icon-btn bk-topbar-btn bk-world-exit-topbar-btn";
	exit.setAttribute("aria-label", "Back to lesson");
	exit.title = "Back to lesson (Esc)";
	exit.innerHTML = CLOSE_ICON;
	exit.addEventListener("click", onCollapse);
	(topbar.querySelector(".bk-topbar-right") || topbar).append(exit);

	const crumbs = topbar.querySelector(".bk-topbar-breadcrumbs");
	if (crumbs) {
		const activeSection = crumbs.querySelector<HTMLElement>(
			".bk-topbar-active-section",
		);
		const activeSep = crumbs.querySelector<HTMLElement>(
			".bk-topbar-active-sep",
		);
		if (activeSection) {
			activeSection.dataset.bkSavedDisplay = activeSection.style.display;
			activeSection.style.display = "none";
		}
		if (activeSep) {
			activeSep.dataset.bkSavedDisplay = activeSep.style.display;
			activeSep.style.display = "none";
		}
	}
	const label = figure.querySelector(".bk-object-title")?.textContent?.trim();
	if (crumbs && label) {
		const sep = document.createElement("span");
		sep.className = "bk-topbar-crumb-sep bk-lab-crumb";
		sep.textContent = "/";
		const item = document.createElement("span");
		item.className = "bk-topbar-crumb-item bk-world-crumb-item bk-lab-crumb";
		item.textContent = label;
		crumbs.append(sep, item);
	}
	const slash = document.createElement("button");
	slash.type = "button";
	slash.className = "bk-topbar-crumb-sep bk-lab-crumb bk-sim-exit-crumb";
	slash.textContent = "/";
	slash.setAttribute("aria-label", "Return to inline simulation");
	slash.addEventListener("click", onCollapse);
	crumbs?.append(slash);
	return topbar;
}

export function restoreBackground(): void {
	for (const [element, wasInert] of inertElements) element.inert = wasInert;
	inertElements.clear();
}

export function isolateWorkspace(figure: HTMLElement): void {
	restoreBackground();
	let branch: Element = figure;
	while (branch.parentElement) {
		for (const sibling of branch.parentElement.children) {
			if (
				sibling === branch ||
				!isHTMLElement(sibling) ||
				sibling.matches(".bk-sidebar")
			)
				continue;
			inertElements.set(sibling, sibling.inert);
			sibling.inert = true;
		}
		branch = branch.parentElement;
		if (branch === document.body) break;
	}
	if (!modalAttributes.has(figure)) {
		modalAttributes.set(
			figure,
			new Map(
				["role", "aria-modal", "aria-label", "tabindex"].map((name) => [
					name,
					figure.getAttribute?.(name) ?? null,
				]),
			),
		);
	}
	figure.setAttribute?.("role", "dialog");
	figure.setAttribute?.("aria-modal", "false");
	figure.setAttribute?.(
		"aria-label",
		figure.querySelector(".bk-object-title")?.textContent?.trim() ||
			"Simulation workspace",
	);
	figure.setAttribute?.("tabindex", "-1");
}

export function restoreModal(figure: Element): void {
	for (const [name, value] of modalAttributes.get(figure) || []) {
		if (value === null) figure.removeAttribute?.(name);
		else figure.setAttribute?.(name, value);
	}
	modalAttributes.delete(figure);
}

export function focusableElements(figure: Element): HTMLElement[] {
	return Array.from(
		figure.querySelectorAll<HTMLElement>(
			"button, a[href], input, select, textarea, iframe, [tabindex]",
		),
	).filter(
		(el) =>
			el.tabIndex >= 0 &&
			!el.hasAttribute("disabled") &&
			!el.closest("[hidden], [inert]") &&
			el.getClientRects().length > 0 &&
			getComputedStyle(el).visibility !== "hidden",
	);
}

export function focusWithin(figure: Element, last = false): void {
	const elements = focusableElements(figure);
	(elements[last ? elements.length - 1 : 0] || (figure as HTMLElement)).focus?.(
		{ preventScroll: true },
	);
}
