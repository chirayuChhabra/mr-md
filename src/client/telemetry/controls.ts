import type { MeasurementRuntime } from "./types.js";

export function readControl(
	input: HTMLInputElement | HTMLSelectElement,
): unknown {
	if (input.type === "checkbox") return (input as HTMLInputElement).checked;
	const option =
		input.tagName === "SELECT"
			? (input as HTMLSelectElement).selectedOptions[0]
			: input;
	if (option?.hasAttribute("data-bk-val")) {
		try {
			return JSON.parse(option.getAttribute("data-bk-val") || "null");
		} catch {
			return input.value;
		}
	}
	if (["range", "number"].includes(input.type)) {
		const num = (input as HTMLInputElement).valueAsNumber;
		return Number.isFinite(num) ? num : null;
	}
	return input.value;
}

export function seedControls(r: MeasurementRuntime): void {
	r.controlValues.clear();
	for (const input of r.figure.querySelectorAll<
		HTMLInputElement | HTMLSelectElement
	>("[data-bk-prop]")) {
		if (input.type === "radio" && !input.checked) continue;
		r.controlValues.set(input.dataset.bkProp || "", readControl(input));
	}
}
