const COPY_SVG =
	'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const CHECK_SVG =
	'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';

export function bkInitCodeCopy(): void {
	document.querySelectorAll("pre > code").forEach((code) => {
		if (code.closest("[data-mrmd-no-code-copy]")) return;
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

		if (container.querySelector(".bk-copy-btn")) return;

		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "bk-copy-btn";
		btn.innerHTML = COPY_SVG;
		btn.setAttribute("aria-label", "Copy code");
		btn.title = "Copy code";
		container.appendChild(btn);
	});
}

const copyResetTimers = new WeakMap<
	HTMLElement,
	ReturnType<typeof setTimeout>
>();

export function bkWireCodeCopy(): void {
	document.addEventListener("click", async (e) => {
		const target = e.target as HTMLElement | null;
		const btn = target?.closest?.(".bk-copy-btn") as HTMLElement | null;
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
			btn.innerHTML = CHECK_SVG;
			btn.classList.add("copied");
			const prevTimer = copyResetTimers.get(btn);
			if (prevTimer) clearTimeout(prevTimer);
			copyResetTimers.set(
				btn,
				setTimeout(() => {
					copyResetTimers.delete(btn);
					btn.innerHTML = COPY_SVG;
					btn.classList.remove("copied");
				}, 2000),
			);
		} catch (err) {
			console.error("Failed to copy", err);
		}
	});
}

function applyCodeVariant(block: HTMLElement, index: string): void {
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

export function bkInitCodeVariants(): void {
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

export function bkWireCodeVariants(): void {
	document.addEventListener("change", (e) => {
		const target = e.target as HTMLElement | null;
		const select = target?.closest?.(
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
