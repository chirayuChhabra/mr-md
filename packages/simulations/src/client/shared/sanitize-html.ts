import createDOMPurify from "dompurify";

type WindowLike = Parameters<typeof createDOMPurify>[0];

let cachedWindow: unknown = null;
let cachedPurify: ReturnType<typeof createDOMPurify> | null = null;

function escapePlainText(raw: string): string {
	return raw
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function getPurifier(): ReturnType<typeof createDOMPurify> | null {
	if (
		typeof window === "undefined" ||
		typeof window.document?.createElement !== "function"
	) {
		return null;
	}
	if (cachedPurify && cachedWindow === window) {
		return cachedPurify;
	}
	cachedWindow = window;
	cachedPurify = createDOMPurify(window as unknown as WindowLike);
	return cachedPurify;
}

/** Sanitize HTML/MathML strings in the browser using DOMPurify without Node shim bloat. */
export function sanitizeBrowserHtml(raw: string): string {
	if (!raw) return "";
	const purifier = getPurifier();
	if (!purifier) {
		return escapePlainText(raw);
	}
	return purifier.sanitize(raw);
}
