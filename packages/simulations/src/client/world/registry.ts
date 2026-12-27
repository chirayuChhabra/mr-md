import type {
	WorldFigureElement,
	WorldPortalData,
	WorldTransition,
} from "./types.js";

export const RIM_CIRCUMFERENCE = 887.3;

export const registeredPortals = new Map<Element, WorldPortalData>();
const transitionRegistry = new Map<string, WorldTransition>();

export const worldState: { activeFigure: WorldFigureElement | null } = {
	activeFigure: null,
};

export function bkRegisterWorldTransition(
	id: string,
	definition: WorldTransition,
): void {
	if (!id || !definition) return;
	transitionRegistry.set(id, definition);
}

if (typeof window !== "undefined") {
	(
		window as Window & {
			bkRegisterWorldTransition?: typeof bkRegisterWorldTransition;
		}
	).bkRegisterWorldTransition = bkRegisterWorldTransition;
}

export function getRegisteredTransition(
	id: string,
): WorldTransition | undefined {
	return transitionRegistry.get(id);
}

export function parseRgb(colorStr: string): [number, number, number] {
	if (!colorStr) return [56, 189, 248];
	if (colorStr.startsWith("#")) {
		const hex = colorStr.replace("#", "");
		if (hex.length === 3) {
			return [
				parseInt(hex[0] + hex[0], 16),
				parseInt(hex[1] + hex[1], 16),
				parseInt(hex[2] + hex[2], 16),
			];
		}
		if (hex.length >= 6) {
			return [
				parseInt(hex.substring(0, 2), 16),
				parseInt(hex.substring(2, 4), 16),
				parseInt(hex.substring(4, 6), 16),
			];
		}
	}
	const m = colorStr.match(/(\d+),\s*(\d+),\s*(\d+)/);
	if (m) {
		return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
	}
	if (typeof document !== "undefined") {
		try {
			const c = document.createElement("canvas");
			c.width = 1;
			c.height = 1;
			const cx = c.getContext("2d");
			if (cx) {
				cx.fillStyle = colorStr;
				cx.fillRect(0, 0, 1, 1);
				const d = cx.getImageData(0, 0, 1, 1).data;
				if (d[3] > 0) return [d[0], d[1], d[2]];
			}
		} catch {}
	}
	return [56, 189, 248];
}
