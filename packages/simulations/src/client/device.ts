export const BK_PHONE_MEDIA_QUERY =
	"(max-width: 767px), (max-height: 500px) and (pointer: coarse)";

export const BK_TOUCH_MEDIA_QUERY = "(pointer: coarse), (hover: none)";

export function bkIsPhone(): boolean {
	if (
		typeof window === "undefined" ||
		typeof window.matchMedia !== "function"
	) {
		return false;
	}
	try {
		return window.matchMedia(BK_PHONE_MEDIA_QUERY).matches;
	} catch {
		return false;
	}
}

export function bkIsTouch(): boolean {
	if (typeof window === "undefined") return false;
	if (typeof window.matchMedia === "function") {
		try {
			if (window.matchMedia(BK_TOUCH_MEDIA_QUERY).matches) return true;
		} catch {
			// ignore query parse failure
		}
	}
	return (
		"ontouchstart" in window ||
		(typeof navigator !== "undefined" && (navigator.maxTouchPoints || 0) > 0)
	);
}
