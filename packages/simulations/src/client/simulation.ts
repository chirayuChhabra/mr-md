import { bkIsPhone } from "./device.js";
import type { SimulationFigureElement } from "./shared/contracts.js";
import { bkResumeSimulationIfPaused } from "./workspace.js";

type ControlElement = HTMLInputElement | HTMLSelectElement;

function escapeCssAttr(value: string): string {
	return typeof CSS !== "undefined" && typeof CSS.escape === "function"
		? CSS.escape(value)
		: value.replace(/["\\]/g, "\\$&");
}

function parseTypedVal(
	rawAttr: string | undefined | null,
	fallback: unknown,
): unknown {
	if (rawAttr !== undefined && rawAttr !== null) {
		try {
			return JSON.parse(rawAttr);
		} catch {
			return fallback;
		}
	}
	return fallback;
}

export function bkReadSimProps(figure: Element): Record<string, unknown> {
	const props: Record<string, unknown> = {};
	figure.querySelectorAll<ControlElement>("[data-bk-prop]").forEach((el) => {
		const propKey = el.dataset.bkProp || "";
		if (!propKey) return;
		if (el.tagName === "SELECT") {
			const select = el as HTMLSelectElement;
			const opt =
				select.selectedOptions?.[0] || select.options[select.selectedIndex];
			if (opt) {
				props[propKey] = parseTypedVal(opt.dataset.bkVal, opt.value);
			}
		} else if (el.type === "radio") {
			if ((el as HTMLInputElement).checked) {
				props[propKey] = parseTypedVal(el.dataset.bkVal, el.value);
			}
		} else if (el.type === "checkbox") {
			props[propKey] = (el as HTMLInputElement).checked;
		} else if (el.type === "range" || el.type === "number") {
			const trimmed = el.value.trim();
			const num = trimmed === "" ? Number.NaN : Number(trimmed);
			props[propKey] = Number.isFinite(num) ? num : el.value;
		} else {
			props[propKey] = el.value;
		}
	});
	return props;
}

export function updateSliderTrack(input: HTMLInputElement): void {
	if (input.type !== "range") return;
	const parsedMin = Number.parseFloat(input.min);
	const parsedMax = Number.parseFloat(input.max);
	const parsedVal = Number.parseFloat(input.value);
	const min = Number.isFinite(parsedMin) ? parsedMin : 0;
	const max = Number.isFinite(parsedMax) ? parsedMax : 100;
	const val = Number.isFinite(parsedVal) ? parsedVal : min;
	const percent =
		max <= min
			? 0
			: Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
	input.style.setProperty("--bk-track-fill", `${percent}%`);
}

export function bkApplyPropsToControls(
	figure: Element,
	props: Record<string, unknown>,
): void {
	if (!props || typeof props !== "object") return;
	for (const [key, val] of Object.entries(props)) {
		figure.querySelectorAll<ControlElement>("[data-bk-prop]").forEach((el) => {
			if (el.dataset.bkProp !== key) return;
			if (el.tagName === "SELECT") {
				const select = el as HTMLSelectElement;
				for (let i = 0; i < select.options.length; i++) {
					const opt = select.options[i];
					const optVal = parseTypedVal(opt.dataset.bkVal, opt.value);
					if (optVal === val) {
						select.selectedIndex = i;
						break;
					}
				}
			} else if (el.type === "radio") {
				const radioVal = parseTypedVal(el.dataset.bkVal, el.value);
				(el as HTMLInputElement).checked = radioVal === val;
			} else if (el.type === "checkbox") {
				(el as HTMLInputElement).checked = Boolean(val);
			} else if (el.type === "range" || el.type === "number") {
				el.value = String(val);
				if (el.type === "range") {
					updateSliderTrack(el as HTMLInputElement);
				}
				const safeKey = escapeCssAttr(key);
				const sync =
					el.parentElement?.querySelector<HTMLInputElement>("[data-bk-sync]") ||
					figure.querySelector<HTMLInputElement>(`[data-bk-sync="${safeKey}"]`);
				if (sync) {
					sync.value = String(val);
				}
			} else {
				el.value = String(val ?? "");
			}
		});
	}
}

export function bkGetCurrentProps(
	figure: SimulationFigureElement,
): Record<string, unknown> {
	if (!figure.__bkCurrentProps) {
		const controlsEl = figure.querySelector<HTMLElement>(".bk-sim-controls");
		let defaults: Record<string, unknown> = {};
		if (controlsEl?.dataset.bkDefaultProps) {
			try {
				defaults = JSON.parse(controlsEl.dataset.bkDefaultProps) as Record<
					string,
					unknown
				>;
			} catch {}
		}
		const visible = bkReadSimProps(figure);
		figure.__bkCurrentProps = { ...defaults, ...visible };
	}
	return figure.__bkCurrentProps;
}

export function bkMountSimulation(figure: SimulationFigureElement): void {
	if (bkIsPhone()) return;
	const slot = figure.querySelector(".bk-sim-frame-slot");
	const template = figure.querySelector<HTMLTemplateElement>(
		".bk-sim-frame-template",
	);
	if (slot && template && !slot.querySelector("iframe")) {
		const clone = template.content.cloneNode(true);
		slot.appendChild(clone);
		const iframe = slot.querySelector("iframe");
		const props = figure.__bkCurrentProps;
		if (iframe && props) {
			iframe.addEventListener(
				"load",
				() => {
					iframe.contentWindow?.postMessage(
						{ type: "bk:set-props", props },
						"*",
					);
				},
				{ once: true },
			);
		}
	}
}

export function bkUnmountSimulation(figure: Element): void {
	const slot = figure.querySelector(".bk-sim-frame-slot");
	if (slot) {
		const iframe = slot.querySelector("iframe");
		if (iframe?.contentWindow) {
			try {
				iframe.contentWindow.postMessage({ type: "bk:pause" }, "*");
			} catch {}
		}
		slot.replaceChildren();
	}
}

export function bkSyncAllSimulations(): void {
	const isPhone = bkIsPhone();
	document
		.querySelectorAll<SimulationFigureElement>(
			".bk-object:has(.bk-sim-workspace):not(.bk-steps-object):not(.bk-object--world)",
		)
		.forEach((fig) => {
			if (isPhone) {
				bkUnmountSimulation(fig);
			} else {
				bkMountSimulation(fig);
			}
		});
}

export function bkInitSimControls(): void {
	document
		.querySelectorAll<HTMLInputElement>('input[type="range"][data-bk-prop]')
		.forEach(updateSliderTrack);

	bkSyncAllSimulations();
}

export function bkWireSimControls(): void {
	bkSyncAllSimulations();
	const handler = (e: Event) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;
		const presetSelect = target.closest?.<HTMLSelectElement>(
			"select[data-bk-preset-select]",
		);
		if (presetSelect && e.type === "change") {
			const figure =
				presetSelect.closest<SimulationFigureElement>(".bk-object");
			if (!figure) return;
			const opt =
				presetSelect.selectedOptions?.[0] ||
				presetSelect.options[presetSelect.selectedIndex];
			const presetKey = opt?.value;
			if (!presetKey) return;

			let presetProps: Record<string, unknown> = {};
			if (opt?.dataset.bkPresetProps) {
				try {
					presetProps = JSON.parse(opt.dataset.bkPresetProps) as Record<
						string,
						unknown
					>;
				} catch {}
			}
			const current = bkGetCurrentProps(figure);
			const merged = { ...current, ...presetProps };
			figure.__bkCurrentProps = merged;

			bkApplyPropsToControls(figure, merged);

			presetSelect.value = presetKey;

			figure
				.querySelectorAll<HTMLElement>("[data-bk-preset]")
				.forEach((btn) => {
					if (btn.dataset.bkPreset === presetKey) {
						btn.classList.add("is-active");
					} else {
						btn.classList.remove("is-active");
					}
				});

			const iframe = figure.querySelector("iframe");
			iframe?.contentWindow?.postMessage(
				{ type: "bk:set-props", props: merged },
				"*",
			);
			bkResumeSimulationIfPaused(figure);
			return;
		}

		let propInput = target.closest?.<HTMLInputElement>("[data-bk-prop]");
		let syncInput = target.closest?.<HTMLInputElement>("[data-bk-sync]");

		if (syncInput && !propInput) {
			const propName = syncInput.dataset.bkSync || "";
			const safeName = escapeCssAttr(propName);
			propInput =
				syncInput.parentElement?.querySelector<HTMLInputElement>(
					`[data-bk-prop="${safeName}"]`,
				) ?? null;
			if (propInput) {
				const raw = syncInput.value.trim();
				let val = raw === "" ? Number.NaN : Number.parseFloat(raw);
				if (e.type === "change") {
					if (!Number.isFinite(val)) {
						val = Number.parseFloat(propInput.value);
						if (!Number.isFinite(val))
							val = Number.parseFloat(syncInput.min) || 0;
					}
					const min = Number.parseFloat(syncInput.min);
					const max = Number.parseFloat(syncInput.max);
					if (Number.isFinite(min) && val < min) val = min;
					if (Number.isFinite(max) && val > max) val = max;
					syncInput.value = String(val);
				} else if (!Number.isFinite(val)) {
					return;
				}
				propInput.value = String(val);
				updateSliderTrack(propInput);
			}
		} else if (propInput) {
			const propName = propInput.dataset.bkProp || "";
			const safeName = escapeCssAttr(propName);
			syncInput =
				propInput.parentElement?.querySelector<HTMLInputElement>(
					`[data-bk-sync="${safeName}"]`,
				) ?? null;
			if (syncInput && e.target !== syncInput) {
				syncInput.value = propInput.value;
			}
			updateSliderTrack(propInput);
		}

		if (!propInput) return;
		const figure = propInput.closest<SimulationFigureElement>(".bk-object");
		if (!figure) return;
		const iframe = figure.querySelector("iframe");
		if (!iframe) return;

		const current = bkGetCurrentProps(figure);
		const visible = bkReadSimProps(figure);
		const merged = { ...current, ...visible };
		figure.__bkCurrentProps = merged;

		figure.querySelectorAll("[data-bk-preset].is-active").forEach((btn) => {
			btn.classList.remove("is-active");
		});
		figure
			.querySelectorAll<HTMLSelectElement>("select[data-bk-preset-select]")
			.forEach((sel) => {
				sel.value = "";
			});

		iframe.contentWindow?.postMessage(
			{ type: "bk:set-props", props: merged },
			"*",
		);
		bkResumeSimulationIfPaused(figure);
	};

	const clickHandler = (e: Event) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;
		const actionBtn = target.closest?.<HTMLElement>("[data-bk-action]");
		if (actionBtn) {
			const figure = actionBtn.closest<SimulationFigureElement>(".bk-object");
			if (!figure) return;
			const actionKey = actionBtn.dataset.bkAction;
			const iframe = figure.querySelector("iframe");
			iframe?.contentWindow?.postMessage(
				{ type: "bk:action", action: actionKey },
				"*",
			);
			bkResumeSimulationIfPaused(figure);
			return;
		}

		const presetBtn = target.closest?.<HTMLElement>("[data-bk-preset]");
		if (presetBtn) {
			const figure = presetBtn.closest<SimulationFigureElement>(".bk-object");
			if (!figure) return;
			let presetProps: Record<string, unknown> = {};
			if (presetBtn.dataset.bkPresetProps) {
				try {
					presetProps = JSON.parse(presetBtn.dataset.bkPresetProps) as Record<
						string,
						unknown
					>;
				} catch {}
			}
			const current = bkGetCurrentProps(figure);
			const merged = { ...current, ...presetProps };
			figure.__bkCurrentProps = merged;

			bkApplyPropsToControls(figure, merged);

			figure.querySelectorAll("[data-bk-preset]").forEach((btn) => {
				if (btn === presetBtn) {
					btn.classList.add("is-active");
				} else {
					btn.classList.remove("is-active");
				}
			});

			const presetKey = presetBtn.dataset.bkPreset;
			if (presetKey) {
				figure
					.querySelectorAll<HTMLSelectElement>("select[data-bk-preset-select]")
					.forEach((sel) => {
						sel.value = presetKey;
					});
			}

			const iframe = figure.querySelector("iframe");
			iframe?.contentWindow?.postMessage(
				{ type: "bk:set-props", props: merged },
				"*",
			);
			bkResumeSimulationIfPaused(figure);
			return;
		}
	};

	document.addEventListener("input", handler, { passive: true });
	document.addEventListener("change", handler, { passive: true });
	document.addEventListener("click", clickHandler);
}
