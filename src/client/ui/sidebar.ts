import { bkIsPhone, bkSyncDeviceAttributes, bkWatchDevice } from "../device.js";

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
	function readStorage(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}

	function writeStorage(key: string, value: string): void {
		try {
			localStorage.setItem(key, value);
		} catch {}
	}

	syncPhoneNavigation();
	const shell = document.querySelector(".bk-shell");
	const saved = readStorage("bk-sidebar-collapsed");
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
			writeStorage("bk-sidebar-collapsed", "false");
		} else {
			currentShell.setAttribute("data-collapsed", "true");
			writeStorage("bk-sidebar-collapsed", "true");
		}
		updateToggleState(!isCollapsed);
	}

	document.addEventListener("click", (e) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;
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
			if (
				isDrawerViewport() &&
				currentShell?.hasAttribute("data-mobile-open")
			) {
				dismissDrawer();
				return;
			}
			currentShell?.setAttribute("data-collapsed", "true");
			writeStorage("bk-sidebar-collapsed", "true");
			updateToggleState(false);
		} else if (target.closest("#bk-sidebar-expand")) {
			currentShell?.removeAttribute("data-collapsed");
			writeStorage("bk-sidebar-collapsed", "false");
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
		if (readStorage("bk-sidebar-collapsed") === "true" && !isDrawerViewport()) {
			currentShell?.setAttribute("data-collapsed", "true");
		}
		if (!onPhoneDrawerAction) renderDrawer(null, false);
	});
	wiredDrawer = renderDrawer;
	return wiredDrawer;
}
