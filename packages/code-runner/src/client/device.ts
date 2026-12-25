export const BK_PHONE_MEDIA_QUERY =
	"(max-width: 767px), (max-height: 500px) and (pointer: coarse)";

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
