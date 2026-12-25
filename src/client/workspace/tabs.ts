export type InspectorTabKey = "controls" | "telemetry" | "timeline" | "graphs";

export const inspectorTabMemory = new WeakMap<Element, InspectorTabKey>();

export function bkSelectMeasurementView(
	figure: Element,
	view: "stats" | "graphs",
): void {
	for (const button of figure.querySelectorAll<HTMLElement>(
		"[data-measurement-view]",
	)) {
		button.setAttribute(
			"aria-pressed",
			String(button.dataset.measurementView === view),
		);
	}
	for (const panel of figure.querySelectorAll<HTMLElement>(
		"[data-measurement-panel]",
	)) {
		panel.hidden = panel.dataset.measurementPanel !== view;
	}
}

export function bkSelectInspectorTab(
	target: Element | string,
	tabKey: InspectorTabKey,
	shouldFocusTab = false,
): void {
	const figure =
		typeof target === "string"
			? document.getElementById(target)
			: (target.closest?.(".bk-object") as HTMLElement) ||
				(target as HTMLElement);

	if (!figure) return;
	if (tabKey === "graphs") {
		bkSelectMeasurementView(figure, "graphs");
		tabKey = "telemetry";
	}

	const tablist = figure.querySelector(".bk-sim-tablist");
	if (!tablist) return;

	const tabs = Array.from(
		tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
	);
	const panels = Array.from(
		figure.querySelectorAll<HTMLElement>('[role="tabpanel"]'),
	);

	const targetTab = tabs.find(
		(t) =>
			t.id.endsWith(`-tab-${tabKey}`) ||
			t.getAttribute("aria-controls")?.endsWith(`-panel-${tabKey}`),
	);

	if (!targetTab) return;
	inspectorTabMemory.set(figure, tabKey);

	tabs.forEach((tab) => {
		const isMatch = tab === targetTab;
		tab.setAttribute("aria-selected", isMatch ? "true" : "false");
		tab.setAttribute("tabindex", isMatch ? "0" : "-1");
		if (isMatch) tab.classList.add("is-active");
		else tab.classList.remove("is-active");
	});

	const targetPanelId = targetTab.getAttribute("aria-controls");
	panels.forEach((panel) => {
		const isMatch =
			panel.id === targetPanelId ||
			(tabKey === "controls" &&
				panel.classList.contains("bk-sim-tabpanel--controls")) ||
			(tabKey === "telemetry" &&
				panel.classList.contains("bk-sim-tabpanel--telemetry")) ||
			(tabKey === "timeline" &&
				panel.classList.contains("bk-sim-tabpanel--timeline"));
		if (isMatch) {
			panel.removeAttribute("hidden");
			panel.classList.add("is-active");
		} else {
			panel.setAttribute("hidden", "");
			panel.classList.remove("is-active");
		}
	});

	if (shouldFocusTab && typeof targetTab.focus === "function") {
		targetTab.focus();
	}
}

export function resolveTabKey(tab: HTMLButtonElement): InspectorTabKey {
	if (
		tab.id.endsWith("-tab-controls") ||
		tab.getAttribute("aria-controls")?.includes("controls")
	) {
		return "controls";
	}
	if (tab.id.endsWith("-tab-graphs")) return "graphs";
	if (tab.id.endsWith("-tab-timeline")) return "timeline";
	return "telemetry";
}

export function handleTabKeydown(
	e: KeyboardEvent,
	tab: HTMLButtonElement,
): void {
	const tablist = tab.closest(".bk-sim-tablist");
	if (!tablist) return;

	const tabs = Array.from(
		tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'),
	);
	const currentIndex = tabs.indexOf(tab);
	if (currentIndex === -1) return;

	let nextIndex: number | null = null;
	if (e.key === "ArrowRight" || e.key === "ArrowDown") {
		e.preventDefault();
		nextIndex = (currentIndex + 1) % tabs.length;
	} else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
		e.preventDefault();
		nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
	} else if (e.key === "Home") {
		e.preventDefault();
		nextIndex = 0;
	} else if (e.key === "End") {
		e.preventDefault();
		nextIndex = tabs.length - 1;
	}

	if (nextIndex === null) return;
	const nextTab = tabs[nextIndex];
	const figure = tablist.closest(".bk-object");
	if (figure && nextTab) {
		bkSelectInspectorTab(figure, resolveTabKey(nextTab), true);
	}
}
