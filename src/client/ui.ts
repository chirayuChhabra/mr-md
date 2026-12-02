// @ts-nocheck
import {
	BK_PHONE_MEDIA_QUERY,
	BK_TOUCH_MEDIA_QUERY,
	bkIsPhone,
	bkIsTouch,
	bkSyncDeviceAttributes,
	bkWatchDevice,
} from "./device.js";
import { bkWireWorkspace } from "./workspace.js";

export {
	BK_PHONE_MEDIA_QUERY,
	BK_TOUCH_MEDIA_QUERY,
	bkIsPhone,
	bkIsTouch,
	bkSyncDeviceAttributes,
	bkWatchDevice,
};

export function bkWireMaximizeControls() {
	bkWireWorkspace();
}

export type PhoneDrawerPanel = "contents" | "appearance";

type PhoneDrawerAction =
	| { type: "toggle"; panel: PhoneDrawerPanel }
	| { type: "dismiss" };

type RenderDrawer = (
	panel: PhoneDrawerPanel | null,
	restoreFocus?: boolean,
) => void;
let wiredDrawer: RenderDrawer | undefined;

export function bkWireSidebarToggle(
	onPhoneDrawerAction?: (action: PhoneDrawerAction) => void,
): RenderDrawer {
	// The phone router installs its drawer actions before the shared app wires the sidebar.
	if (wiredDrawer) return wiredDrawer;
	bkSyncDeviceAttributes();
	bkWatchDevice();

	function isDrawerViewport(): boolean {
		return (
			bkIsPhone() ||
			(typeof window !== "undefined" && window.innerWidth <= 1024)
		);
	}

	let phonePanel: PhoneDrawerPanel = "contents";
	function syncPhoneNavigation() {
		const course = document.querySelector<HTMLAnchorElement>(".bk-phone-home");
		const parent = document.querySelector<HTMLAnchorElement>(
			"#bk-topbar-back-btn",
		);
		if (course) course.href = parent?.href || "index.html";
	}
	syncPhoneNavigation();
	const shell = document.querySelector(".bk-shell");
	const saved = localStorage.getItem("bk-sidebar-collapsed");
	if (saved === "true" && shell && !isDrawerViewport()) {
		shell.setAttribute("data-collapsed", "true");
	}

	function updateToggleState(isOpen: boolean) {
		if (!isOpen && bkIsPhone()) {
			const panel = document.querySelector<HTMLElement>("#bk-theme-panel");
			if (panel) panel.hidden = true;
		}
		const toggleBtn = document.querySelector<HTMLElement>(
			"#bk-topbar-sidebar-toggle",
		);
		if (toggleBtn) {
			toggleBtn.setAttribute(
				"aria-expanded",
				String(
					isDrawerViewport()
						? isOpen
						: document
								.querySelector(".bk-shell")
								?.getAttribute("data-collapsed") !== "true",
				),
			);
		}
		document
			.querySelector("#bk-phone-contents")
			?.setAttribute(
				"aria-expanded",
				String(isOpen && phonePanel === "contents"),
			);
		document
			.querySelector("#bk-phone-appearance")
			?.setAttribute(
				"aria-expanded",
				String(isOpen && phonePanel === "appearance"),
			);
		const main = document.querySelector<HTMLElement>(".bk-main");
		if (main) {
			main.inert = isDrawerViewport() && isOpen;
			main.style.overflowY = isDrawerViewport() && isOpen ? "hidden" : "";
		}

		const sidebar = document.querySelector<HTMLElement>(".bk-sidebar");
		if (sidebar) {
			if (isDrawerViewport()) {
				sidebar.setAttribute("aria-hidden", String(!isOpen));
				sidebar.setAttribute("role", "dialog");
				sidebar.setAttribute("aria-modal", "true");
				sidebar.inert = !isOpen;
			} else {
				const collapsed =
					document
						.querySelector(".bk-shell")
						?.getAttribute("data-collapsed") === "true";
				sidebar.setAttribute("aria-hidden", String(collapsed));
				sidebar.removeAttribute("role");
				sidebar.removeAttribute("aria-modal");
				sidebar.inert = collapsed;
			}
		}
	}

	updateToggleState(false);

	function focusableItems() {
		return Array.from(
			document.querySelectorAll<HTMLElement>(
				".bk-sidebar a[href], .bk-sidebar button, .bk-sidebar input, .bk-sidebar select, .bk-sidebar textarea, .bk-sidebar [tabindex]",
			),
		).filter(
			(el) =>
				!el.hasAttribute("disabled") &&
				el.tabIndex >= 0 &&
				el.getClientRects().length > 0 &&
				getComputedStyle(el).visibility !== "hidden",
		);
	}

	function focusTrigger() {
		document
			.querySelector<HTMLElement>(
				bkIsPhone() ? `#bk-phone-${phonePanel}` : "#bk-topbar-sidebar-toggle",
			)
			?.focus({ preventScroll: true });
	}

	const renderDrawer: RenderDrawer = (panel, restoreFocus = true) => {
		const currentShell = document.querySelector(".bk-shell");
		if (!currentShell) return;

		if (panel) {
			phonePanel = panel;
			currentShell.setAttribute("data-phone-panel", panel);
			const label = panel === "appearance" ? "Appearance" : "Contents";
			const title = document.querySelector(".bk-drawer-header strong");
			if (title) title.textContent = label;
			document
				.querySelector("#bk-drawer-close")
				?.setAttribute("aria-label", `Close ${panel}`);
			const themePanel = document.querySelector<HTMLElement>("#bk-theme-panel");
			if (themePanel && bkIsPhone()) themePanel.hidden = panel !== "appearance";
			currentShell.setAttribute("data-mobile-open", "true");
			updateToggleState(true);
			focusableItems()[0]?.focus();
			return;
		}
		currentShell.removeAttribute("data-mobile-open");
		updateToggleState(false);
		if (restoreFocus) focusTrigger();
	};

	function dismissDrawer() {
		if (onPhoneDrawerAction) onPhoneDrawerAction({ type: "dismiss" });
		else renderDrawer(null);
	}

	function toggleSidebar(panel: PhoneDrawerPanel = phonePanel) {
		if (onPhoneDrawerAction) {
			onPhoneDrawerAction({ type: "toggle", panel });
			return;
		}
		const currentShell = document.querySelector(".bk-shell");
		if (!currentShell) return;

		if (isDrawerViewport()) {
			if (
				panel === "contents" &&
				currentShell.hasAttribute("data-mobile-open")
			) {
				dismissDrawer();
			} else renderDrawer(panel);
			return;
		}

		const isCollapsed = currentShell.getAttribute("data-collapsed") === "true";
		if (isCollapsed) {
			currentShell.removeAttribute("data-collapsed");
			localStorage.setItem("bk-sidebar-collapsed", "false");
		} else {
			currentShell.setAttribute("data-collapsed", "true");
			localStorage.setItem("bk-sidebar-collapsed", "true");
		}
		updateToggleState(!isCollapsed);
	}

	document.addEventListener("click", (e) => {
		const target = e.target as HTMLElement;
		const currentShell = document.querySelector(".bk-shell");
		if (
			target.closest("#bk-sidebar-toggle-btn") ||
			target.closest("#bk-topbar-sidebar-toggle") ||
			target.closest("#bk-phone-contents")
		) {
			toggleSidebar("contents");
		} else if (target.closest("#bk-phone-appearance")) {
			toggleSidebar("appearance");
		} else if (target.closest("#bk-sidebar-collapse")) {
			currentShell?.setAttribute("data-collapsed", "true");
			localStorage.setItem("bk-sidebar-collapsed", "true");
			updateToggleState(false);
		} else if (target.closest("#bk-sidebar-expand")) {
			currentShell?.removeAttribute("data-collapsed");
			localStorage.setItem("bk-sidebar-collapsed", "false");
			updateToggleState(true);
		} else if (
			target.closest("#bk-backdrop") ||
			target.closest("#bk-drawer-close")
		) {
			dismissDrawer();
		} else if (
			!onPhoneDrawerAction &&
			target.closest(".bk-nav a, .bk-nav-item") &&
			isDrawerViewport() &&
			currentShell?.hasAttribute("data-mobile-open")
		) {
			dismissDrawer();
		}
	});

	document.addEventListener("keydown", (e) => {
		if (
			e.key === "Tab" &&
			isDrawerViewport() &&
			document.querySelector(".bk-shell")?.getAttribute("data-mobile-open") ===
				"true"
		) {
			const items = focusableItems();
			const index = items.indexOf(document.activeElement as HTMLElement);
			if (
				items.length &&
				((e.shiftKey && index <= 0) ||
					(!e.shiftKey && index === items.length - 1))
			) {
				e.preventDefault();
				items[e.shiftKey ? items.length - 1 : 0].focus();
			}
		}

		if (
			e.key === "Escape" &&
			document.querySelector(".bk-shell")?.hasAttribute("data-mobile-open")
		) {
			dismissDrawer();
			return;
		}

		const activeEl = document.activeElement;
		const isInput =
			activeEl &&
			(activeEl.tagName === "INPUT" ||
				activeEl.tagName === "TEXTAREA" ||
				activeEl.hasAttribute("contenteditable") ||
				activeEl.closest(".cm-editor") ||
				activeEl.closest(".monaco-editor"));
		if (isInput) return;

		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
			e.preventDefault();
			if (document.querySelector(".bk-shell")?.hasAttribute("data-mobile-open"))
				dismissDrawer();
			else toggleSidebar();
		}
	});

	window.addEventListener("resize", () => {
		const currentShell = document.querySelector(".bk-shell");
		if (!isDrawerViewport() && currentShell?.hasAttribute("data-mobile-open")) {
			dismissDrawer();
		}
		updateToggleState(
			currentShell?.getAttribute("data-mobile-open") === "true",
		);
	});

	window.addEventListener("bk-page-loaded", () => {
		syncPhoneNavigation();
		bkSyncDeviceAttributes();
		const currentShell = document.querySelector(".bk-shell");
		if (
			localStorage.getItem("bk-sidebar-collapsed") === "true" &&
			!isDrawerViewport()
		) {
			currentShell?.setAttribute("data-collapsed", "true");
		}
		if (!onPhoneDrawerAction) renderDrawer(null, false);
	});
	wiredDrawer = renderDrawer;
	return wiredDrawer;
}

export function bkInitCodeCopy() {
	document.querySelectorAll("pre > code").forEach((code) => {
		if (code.closest(".bk-code-runner")) return;
		const pre = code.parentElement;
		if (!pre) return;
		let container = pre.closest(".bk-code-block");

		if (!container) {
			container = document.createElement("div");
			container.className = "bk-code-block";
			const scroll = document.createElement("div");
			scroll.className = "bk-code-scroll";

			pre.parentNode?.insertBefore(container, pre);
			scroll.appendChild(pre);
			container.appendChild(scroll);
		}

		if (getComputedStyle(container).position === "static") {
			(container as HTMLElement).style.position = "relative";
		}

		// Prevent adding multiple buttons if initialized multiple times
		if (container.querySelector(".bk-copy-btn")) return;

		const btn = document.createElement("button");
		btn.className = "bk-copy-btn";
		btn.innerHTML =
			'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
		btn.setAttribute("aria-label", "Copy code");
		btn.title = "Copy code";
		container.appendChild(btn);
	});
}

export function bkWireCodeCopy() {
	document.addEventListener("click", async (e) => {
		const btn = (e.target as HTMLElement).closest?.(
			".bk-copy-btn",
		) as HTMLElement;
		if (!btn) return;
		const container = btn.closest(".bk-code-block");
		if (!container) return;
		const activePanel = container.querySelector(".bk-code-panel:not([hidden])");
		const code = (activePanel || container).querySelector("code");
		if (!code) return;
		const text = code.textContent || "";
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(text);
			} else {
				const ta = document.createElement("textarea");
				ta.value = text;
				ta.style.position = "fixed";
				ta.style.opacity = "0";
				document.body.appendChild(ta);
				ta.select();
				document.execCommand("copy");
				document.body.removeChild(ta);
			}
			btn.innerHTML =
				'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
			btn.classList.add("copied");
			setTimeout(() => {
				btn.innerHTML =
					'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
				btn.classList.remove("copied");
			}, 2000);
		} catch (err) {
			console.error("Failed to copy", err);
		}
	});
}

function applyCodeVariant(block: HTMLElement, index: string) {
	const select = block.querySelector<HTMLSelectElement>(
		".bk-code-variant-select",
	);
	if (select && select.value !== index) {
		select.value = index;
	}
	const panels = block.querySelectorAll<HTMLElement>(".bk-code-panel");
	let activePanel: HTMLElement | null = null;
	panels.forEach((panel) => {
		const isMatch = panel.getAttribute("data-variant-index") === index;
		panel.hidden = !isMatch;
		if (isMatch) activePanel = panel;
	});
	if (activePanel) {
		const langDisplay = (activePanel as HTMLElement).getAttribute(
			"data-variant-lang-display",
		);
		const langBadge = block.querySelector<HTMLElement>(".bk-code-lang");
		if (langBadge && langDisplay) {
			langBadge.textContent = langDisplay;
		}
	}
}

function getVariantOptionLabel(opt: HTMLOptionElement): string {
	return opt.getAttribute("data-variant-label") || opt.textContent || "";
}

function findVariantOptionByLabel(
	select: HTMLSelectElement,
	label: string,
): HTMLOptionElement | undefined {
	return Array.from(select.options).find(
		(opt) => getVariantOptionLabel(opt) === label,
	);
}

const AUTO_VARIANT_STORAGE_KEY = "bk-code-variant:auto";

function readAutoVariantPrefs(): string[] {
	try {
		const raw = localStorage.getItem(AUTO_VARIANT_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed)
			? parsed.filter((item): item is string => typeof item === "string")
			: [];
	} catch {
		return [];
	}
}

function writeAutoVariantPrefs(
	selectedLabel: string,
	siblingLabels: string[],
): void {
	try {
		const siblings = new Set(siblingLabels);
		const next = readAutoVariantPrefs().filter((item) => !siblings.has(item));
		next.push(selectedLabel);
		localStorage.setItem(AUTO_VARIANT_STORAGE_KEY, JSON.stringify(next));
	} catch {}
}

export function bkInitCodeVariants() {
	const autoPrefs = readAutoVariantPrefs();
	document
		.querySelectorAll<HTMLElement>(".bk-code-block--variants")
		.forEach((block) => {
			const select = block.querySelector<HTMLSelectElement>(
				".bk-code-variant-select",
			);
			if (!select) return;
			const syncKey = block.getAttribute("data-variant-sync") || "auto";
			let targetValue = select.value;
			if (syncKey !== "false") {
				if (syncKey.startsWith("group:")) {
					try {
						const saved = localStorage.getItem(`bk-code-variant:${syncKey}`);
						if (saved) {
							const match = findVariantOptionByLabel(select, saved);
							if (match) targetValue = match.value;
						}
					} catch {}
				} else {
					for (let i = autoPrefs.length - 1; i >= 0; i--) {
						const match = findVariantOptionByLabel(select, autoPrefs[i]);
						if (match) {
							targetValue = match.value;
							break;
						}
					}
				}
			}
			applyCodeVariant(block, targetValue);
		});
}

export function bkWireCodeVariants() {
	document.addEventListener("change", (e) => {
		const select = (e.target as HTMLElement).closest?.(
			".bk-code-variant-select",
		) as HTMLSelectElement | null;
		if (!select) return;
		const block = select.closest<HTMLElement>(".bk-code-block--variants");
		if (!block) return;

		applyCodeVariant(block, select.value);

		const syncKey = block.getAttribute("data-variant-sync") || "auto";
		const selectedOption = select.selectedOptions[0];
		const selectedLabel = selectedOption
			? getVariantOptionLabel(selectedOption)
			: "";

		if (syncKey === "false" || !selectedLabel) return;

		if (syncKey.startsWith("group:")) {
			try {
				localStorage.setItem(`bk-code-variant:${syncKey}`, selectedLabel);
			} catch {}
		} else {
			writeAutoVariantPrefs(
				selectedLabel,
				Array.from(select.options, getVariantOptionLabel),
			);
		}

		document
			.querySelectorAll<HTMLElement>(".bk-code-block--variants")
			.forEach((other) => {
				if (other === block) return;
				const otherSync = other.getAttribute("data-variant-sync") || "auto";
				if (otherSync !== syncKey) return;
				const otherSelect = other.querySelector<HTMLSelectElement>(
					".bk-code-variant-select",
				);
				if (!otherSelect) return;
				const match = findVariantOptionByLabel(otherSelect, selectedLabel);
				if (match) {
					applyCodeVariant(other, match.value);
				}
			});
	});
}

let activeScrollSpyCleanup: (() => void) | null = null;

export function bkWireScrollSpy() {
	if (activeScrollSpyCleanup) {
		activeScrollSpyCleanup();
		activeScrollSpyCleanup = null;
	}

	const navLinks = document.querySelectorAll<HTMLElement>(".bk-nav-item");
	if (!navLinks.length) return;

	const nav = document.querySelector<HTMLElement>(".bk-nav");
	let pill = document.querySelector<HTMLElement>(".bk-nav-active-pill");
	if (nav && !pill) {
		pill = document.createElement("div");
		pill.className = "bk-nav-active-pill";
		nav.prepend(pill);
	}

	const sections: {
		id: string;
		el: HTMLElement;
		link: HTMLElement;
	}[] = [];
	navLinks.forEach((l) => {
		const id = l.dataset.id;
		if (id) {
			const el = document.getElementById(id);
			if (el) sections.push({ id, el, link: l });
		}
	});

	if (!sections.length) return;

	let currentActiveIdx = -1;
	let isClickScrolling = false;
	let scrollLockTimer: ReturnType<typeof setTimeout> | null = null;

	function setActive(idx: number, smoothSidebar = true) {
		if (idx < 0 || idx >= sections.length) return;
		if (idx === currentActiveIdx) return;
		currentActiveIdx = idx;

		const target = sections[idx];
		sections.forEach((s, i) => {
			if (i === idx) {
				s.link.classList.add("active");
			} else {
				s.link.classList.remove("active");
			}
		});

		if (pill && target) {
			pill.style.top = `${target.link.offsetTop}px`;
			pill.style.height = `${target.link.offsetHeight}px`;
			pill.style.opacity = "1";

			// Auto-scroll sidebar if active item is out of view
			const sidebar = document.querySelector<HTMLElement>(".bk-sidebar");
			if (sidebar) {
				const linkRect = target.link.getBoundingClientRect();
				const sidebarRect = sidebar.getBoundingClientRect();
				const buffer = 32;

				if (linkRect.bottom > sidebarRect.bottom) {
					sidebar.scrollTo({
						top:
							sidebar.scrollTop +
							(linkRect.bottom - sidebarRect.bottom + buffer),
						behavior: smoothSidebar ? "smooth" : "auto",
					});
				} else if (linkRect.top < sidebarRect.top) {
					sidebar.scrollTo({
						top: sidebar.scrollTop - (sidebarRect.top - linkRect.top + buffer),
						behavior: smoothSidebar ? "smooth" : "auto",
					});
				}
			}
		}

		// Update topbar breadcrumb active section
		const topbarSection = document.querySelector<HTMLElement>(
			".bk-topbar-active-section",
		);
		const topbarSep = document.querySelector<HTMLElement>(
			".bk-topbar-active-sep",
		);
		if (topbarSection && topbarSep) {
			const label = target?.link?.textContent?.trim() || "";
			if (label && idx > 0) {
				topbarSection.textContent = label;
				topbarSection.setAttribute("href", `#${target.id}`);
				topbarSection.style.display = "";
				topbarSep.style.display = "";
			} else {
				topbarSection.style.display = "none";
				topbarSep.style.display = "none";
			}
		}
	}

	const mainScrollContainer = document.querySelector<HTMLElement>(".bk-main");
	const scrollTarget: EventTarget = mainScrollContainer || window;

	function getScrollActiveIndex(): number {
		if (!sections.length) return 0;

		const container = mainScrollContainer || document.documentElement;
		const scrollTop = mainScrollContainer
			? mainScrollContainer.scrollTop
			: window.scrollY;
		const scrollHeight = container.scrollHeight;
		const clientHeight = mainScrollContainer
			? mainScrollContainer.clientHeight
			: window.innerHeight;

		// 1. If at bottom of page (within 40px buffer to account for subpixel / mobile rubber-band)
		if (scrollHeight - scrollTop <= clientHeight + 40) {
			return sections.length - 1;
		}

		// 2. If at top of page (before any heading)
		if (scrollTop < 40) {
			return 0;
		}

		// 3. Find the heading currently in reading position
		const containerTop = mainScrollContainer
			? mainScrollContainer.getBoundingClientRect().top
			: 0;
		const threshold = 140;

		let bestIdx = 0;
		for (let i = 0; i < sections.length; i++) {
			const rect = sections[i].el.getBoundingClientRect();
			const relativeTop = rect.top - containerTop;
			if (relativeTop <= threshold) {
				bestIdx = i;
			} else {
				break;
			}
		}

		return bestIdx;
	}

	let ticking = false;
	const onScroll = () => {
		if (isClickScrolling) return;
		if (!ticking) {
			requestAnimationFrame(() => {
				if (!isClickScrolling) {
					const idx = getScrollActiveIndex();
					setActive(idx);
				}
				ticking = false;
			});
			ticking = true;
		}
	};

	const cancelClickLock = () => {
		if (isClickScrolling) {
			isClickScrolling = false;
			if (scrollLockTimer) clearTimeout(scrollLockTimer);
		}
	};

	const onNavClick = (e: MouseEvent) => {
		const target = (e.target as HTMLElement).closest(
			".bk-nav-item",
		) as HTMLElement | null;
		if (!target) return;
		const idx = sections.findIndex((s) => s.link === target);
		if (idx !== -1) {
			setActive(idx);
			isClickScrolling = true;
			if (scrollLockTimer) clearTimeout(scrollLockTimer);
			scrollLockTimer = setTimeout(() => {
				isClickScrolling = false;
			}, 800);
		}
	};

	const onHashNav = (e: Event) => {
		const id = (e as CustomEvent<string>).detail;
		if (!id) return;
		const idx = sections.findIndex((s) => s.id === id);
		if (idx !== -1) {
			setActive(idx);
			isClickScrolling = true;
			if (scrollLockTimer) clearTimeout(scrollLockTimer);
			scrollLockTimer = setTimeout(() => {
				isClickScrolling = false;
			}, 800);
		}
	};

	scrollTarget.addEventListener("scroll", onScroll, { passive: true });
	scrollTarget.addEventListener("wheel", cancelClickLock, { passive: true });
	scrollTarget.addEventListener("touchstart", cancelClickLock, {
		passive: true,
	});
	if (nav) nav.addEventListener("click", onNavClick as EventListener);
	window.addEventListener("bk-hash-nav", onHashNav);

	activeScrollSpyCleanup = () => {
		scrollTarget.removeEventListener("scroll", onScroll);
		scrollTarget.removeEventListener("wheel", cancelClickLock);
		scrollTarget.removeEventListener("touchstart", cancelClickLock);
		if (nav) nav.removeEventListener("click", onNavClick as EventListener);
		window.removeEventListener("bk-hash-nav", onHashNav);
		if (scrollLockTimer) clearTimeout(scrollLockTimer);
	};

	// Initialize active state (hash or initial scroll position)
	const initialHash = window.location.hash.slice(1);
	const initialIdx = initialHash
		? sections.findIndex((s) => s.id === initialHash)
		: -1;
	if (initialIdx !== -1) {
		setActive(initialIdx, false);
	} else {
		setActive(getScrollActiveIndex(), false);
	}
}

export function bkWireLastLessonTracking() {
	const path = window.location.pathname;
	const isChapterPage =
		document.querySelector(".bk-chapter-timeline, .bk-phone-catalogue") !==
		null;

	if (!isChapterPage) {
		const lessonPath = path.replace(/\/$/, "").split("/").pop();
		if (lessonPath) {
			const slug = lessonPath.replace(".html", "");
			localStorage.setItem("mr-md-last-lesson", slug);
		}
	} else {
		const lastLesson = localStorage.getItem("mr-md-last-lesson");
		for (const link of document.querySelectorAll<HTMLAnchorElement>(
			"[data-phone-lesson]",
		)) {
			const slug = link.dataset.phoneLesson;
			const status = link.querySelector(".bk-phone-lesson-status");
			if (status && localStorage.getItem(`mr-md-completed:${slug}`) === "true")
				status.textContent = " · Completed";
			const active = slug === lastLesson;
			link.classList.toggle("is-active", active);
			if (active) link.setAttribute("aria-current", "location");
			else link.removeAttribute("aria-current");
			if (!active) continue;
			if (status) status.textContent = " · In progress";
			const start =
				document.querySelector<HTMLAnchorElement>(".bk-phone-start");
			if (start) {
				start.href = link.href;
				start.querySelector("span")!.textContent = "Continue learning";
			}
		}

		const cards = document.querySelectorAll(".bk-timeline-card");
		const continueBtn = document.getElementById("bk-hero-continue-btn");
		let lastCardTitle = "";
		let lastCardHref = "";

		for (const card of cards) {
			const href = (card as HTMLAnchorElement).href;
			if (!href) continue;

			const cardUrl = new URL(href, window.location.href);
			const cardPath = cardUrl.pathname
				.replace(/\/$/, "")
				.split("/")
				.pop()
				?.replace(".html", "");

			if (
				cardPath &&
				localStorage.getItem(`mr-md-completed:${cardPath}`) === "true"
			) {
				card.classList.remove("bk-status-unread");
				card.classList.add("bk-status-read", "bk-status-completed");
				const label = card.querySelector(".bk-card-status-label");
				if (label) label.textContent = "Completed";
			}

			if (cardPath === lastLesson) {
				if (!bkIsPhone())
					card.scrollIntoView({ behavior: "auto", block: "center" });
				card.classList.add("bk-last-opened");
				const titleEl = card.querySelector(".bk-timeline-title");
				if (titleEl) lastCardTitle = titleEl.textContent?.trim() || "";
				lastCardHref = card.getAttribute("href") || "";
			}
		}

		if (continueBtn && lastCardTitle && lastCardHref) {
			continueBtn.setAttribute("href", lastCardHref);
			const span = continueBtn.querySelector("span");
			if (span) span.textContent = `Continue: ${lastCardTitle}`;
		}
	}
}

let activeScrollProgressCleanup: (() => void) | null = null;

export function bkWireScrollProgress() {
	if (activeScrollProgressCleanup) {
		activeScrollProgressCleanup();
		activeScrollProgressCleanup = null;
	}

	const main = document.querySelector<HTMLElement>(".bk-main");
	const progressBar = document.getElementById("bk-scroll-progress-bar");
	const percentText = document.getElementById("bk-reading-percent");
	if (!progressBar && !percentText) return;

	const target: EventTarget = main || window;

	const updateProgress = () => {
		const container = main || document.documentElement;
		const scrollTop = main ? main.scrollTop : window.scrollY;
		const scrollHeight = container.scrollHeight;
		const clientHeight = main ? main.clientHeight : window.innerHeight;
		const maxScroll = scrollHeight - clientHeight;

		let percent = 0;
		if (maxScroll > 0) {
			percent = Math.min(
				100,
				Math.max(0, Math.round((scrollTop / maxScroll) * 100)),
			);
		}

		if (progressBar) {
			progressBar.style.width = `${percent}%`;
		}
		if (percentText) {
			percentText.textContent = `${percent}%`;
		}

		// Mark lesson as completed in localStorage if percent >= 85
		if (percent >= 85) {
			const path = window.location.pathname;
			const isChapterPage =
				document.querySelector(".bk-chapter-timeline, .bk-phone-catalogue") !==
				null;
			if (!isChapterPage) {
				const lessonSlug = path
					.replace(/\/$/, "")
					.split("/")
					.pop()
					?.replace(".html", "");
				if (lessonSlug) {
					localStorage.setItem(`mr-md-completed:${lessonSlug}`, "true");
				}
			}
		}
	};

	let ticking = false;
	const onScroll = () => {
		if (!ticking) {
			requestAnimationFrame(() => {
				updateProgress();
				ticking = false;
			});
			ticking = true;
		}
	};

	target.addEventListener("scroll", onScroll, { passive: true });
	activeScrollProgressCleanup = () => {
		target.removeEventListener("scroll", onScroll);
	};

	updateProgress();
}
