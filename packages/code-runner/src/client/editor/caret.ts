const MIRROR_PROPERTIES = [
	"boxSizing",
	"width",
	"height",
	"overflowX",
	"overflowY",
	"borderTopWidth",
	"borderRightWidth",
	"borderBottomWidth",
	"borderLeftWidth",
	"borderStyle",
	"paddingTop",
	"paddingRight",
	"paddingBottom",
	"paddingLeft",
	"fontStyle",
	"fontVariant",
	"fontWeight",
	"fontStretch",
	"fontSize",
	"fontSizeAdjust",
	"lineHeight",
	"fontFamily",
	"textAlign",
	"textTransform",
	"textIndent",
	"textDecoration",
	"letterSpacing",
	"wordSpacing",
	"tabSize",
	"whiteSpace",
	"wordBreak",
	"wordWrap",
] as const;

let cachedMirror: HTMLDivElement | null = null;

function getMirrorDiv(): HTMLDivElement {
	if (cachedMirror && document.body.contains(cachedMirror)) {
		return cachedMirror;
	}
	const div = document.createElement("div");
	div.id = "__bk_caret_mirror";
	div.style.position = "absolute";
	div.style.top = "0";
	div.style.left = "-9999px";
	div.style.visibility = "hidden";
	div.style.pointerEvents = "none";
	document.body.appendChild(div);
	cachedMirror = div;
	return div;
}

export function getCaretCoordinates(
	element: HTMLTextAreaElement,
	position: number,
): { top: number; left: number; lineHeight: number } {
	const mirror = getMirrorDiv();
	const computed = window.getComputedStyle(element);

	for (const prop of MIRROR_PROPERTIES) {
		(mirror.style as unknown as Record<string, string>)[prop] = (
			computed as unknown as Record<string, string>
		)[prop];
	}

	mirror.style.position = "absolute";
	mirror.style.visibility = "hidden";
	mirror.style.pointerEvents = "none";
	mirror.style.top = "0";
	mirror.style.left = "-9999px";
	mirror.textContent = element.value.substring(0, position);

	const span = document.createElement("span");
	span.textContent = element.value.substring(position) || ".";
	mirror.appendChild(span);

	const borderTop = parseInt(computed.borderTopWidth || "0", 10) || 0;
	const borderLeft = parseInt(computed.borderLeftWidth || "0", 10) || 0;
	const lineHeight = parseInt(computed.lineHeight || "20", 10) || 20;

	return {
		top: span.offsetTop + borderTop,
		left: span.offsetLeft + borderLeft,
		lineHeight: Math.max(lineHeight, span.offsetHeight || 20),
	};
}
