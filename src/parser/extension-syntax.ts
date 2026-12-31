import type { SourceLocation } from "../kit/types.js";
import type { BuildOptions, ExtensionBlock } from "../types.js";

/** Parse HTML-style attributes, respecting escaped quotes inside quoted values. */
export function parseAttributes(attrString: string): Record<string, string> {
	const attrs: Record<string, string> = Object.create(null);
	const regex =
		/([a-zA-Z0-9_:-]+)(?:=(?:(["'])((?:\\.|(?!\2)[\s\S])*)\2|([^\s"'=<>`]+)))?/g;
	for (const match of attrString.matchAll(regex)) {
		const [, key, quote, quoted, unquoted] = match;
		if (!key) continue;
		if (quoted !== undefined && quote) {
			const unescapeRe = quote === '"' ? /\\(["\\])/g : /\\(['\\])/g;
			attrs[key] = quoted.replace(unescapeRe, "$1");
		} else {
			attrs[key] = unquoted ?? "true";
		}
	}
	return attrs;
}

export function buildExtensionBlock(
	name: string,
	attrString: string,
	body: string,
	location?: SourceLocation,
): ExtensionBlock {
	const extAttrs = parseAttributes(attrString);
	return {
		type: "extension",
		name,
		props: extAttrs,
		body: body.trim(),
		...(extAttrs.src ? { src: extAttrs.src } : {}),
		...(location ? { location } : {}),
	};
}

export const SUPPORTED_TAGS = ["columns"];

export const BUILTIN_BLOCK_NAMES = new Set([
	"heading",
	"markdown",
	"section",
	"important",
	"warning",
	"tip",
	"note",
	"caution",
	"image",
	"media",
	"youtube",
	"columns",
]);

export const STANDARD_HTML_TAGS = new Set([
	"a",
	"abbr",
	"address",
	"article",
	"aside",
	"audio",
	"b",
	"blockquote",
	"br",
	"button",
	"canvas",
	"caption",
	"cite",
	"code",
	"col",
	"colgroup",
	"data",
	"datalist",
	"dd",
	"del",
	"details",
	"dfn",
	"dialog",
	"div",
	"dl",
	"dt",
	"em",
	"embed",
	"fieldset",
	"figcaption",
	"figure",
	"footer",
	"form",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"header",
	"hgroup",
	"hr",
	"i",
	"iframe",
	"img",
	"input",
	"ins",
	"kbd",
	"label",
	"legend",
	"li",
	"link",
	"main",
	"map",
	"mark",
	"menu",
	"meta",
	"meter",
	"nav",
	"noscript",
	"object",
	"ol",
	"optgroup",
	"option",
	"output",
	"p",
	"param",
	"picture",
	"pre",
	"progress",
	"q",
	"rp",
	"rt",
	"ruby",
	"s",
	"samp",
	"script",
	"section",
	"select",
	"small",
	"source",
	"span",
	"strong",
	"style",
	"sub",
	"summary",
	"sup",
	"svg",
	"table",
	"tbody",
	"td",
	"template",
	"textarea",
	"tfoot",
	"th",
	"thead",
	"time",
	"tr",
	"track",
	"u",
	"ul",
	"var",
	"video",
	"wbr",
]);

export function isExtensionTag(tag: string, options: BuildOptions): boolean {
	if (SUPPORTED_TAGS.includes(tag)) return false;
	return options.extensionRegistry
		? options.extensionRegistry.hasSyntaxBlock(tag)
		: !BUILTIN_BLOCK_NAMES.has(tag) && !STANDARD_HTML_TAGS.has(tag);
}

export function isExtensionDirective(
	name: string,
	options: BuildOptions,
): boolean {
	return options.extensionRegistry
		? options.extensionRegistry.hasSyntaxBlock(name)
		: !BUILTIN_BLOCK_NAMES.has(name);
}

export interface ParsedOpeningTag {
	tag: string;
	attrString: string;
	selfClosing: boolean;
	endIndex: number;
}

/** Parse `<tag ...>` or `<tag .../>` while respecting `>` inside quoted attribute values. */
export function parseOpeningTag(text: string): ParsedOpeningTag | null {
	const nameMatch = text.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
	if (!nameMatch) return null;
	const tag = nameMatch[1].toLowerCase();
	let i = nameMatch[0].length;
	let quote: '"' | "'" | null = null;
	while (i < text.length) {
		const ch = text[i];
		if (quote) {
			if (ch === "\\" && i + 1 < text.length) {
				i += 2;
				continue;
			}
			if (ch === quote) quote = null;
			i++;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			i++;
			continue;
		}
		if (ch === ">") {
			let end = i;
			let selfClosing = false;
			let j = i - 1;
			while (j >= nameMatch[0].length && /\s/.test(text[j])) j--;
			if (text[j] === "/") {
				selfClosing = true;
				end = j;
			}
			return {
				tag,
				attrString: text.slice(nameMatch[0].length, end).trim(),
				selfClosing,
				endIndex: i + 1,
			};
		}
		i++;
	}
	return null;
}

/** Match a single complete tag (`<tag .../>` or `<tag ...>...</tag>`) with nesting depth tracking. */
export function matchCompleteTag(
	text: string,
): { tag: string; attrString: string; body: string } | null {
	const open = parseOpeningTag(text);
	if (!open) return null;
	if (open.selfClosing) {
		return text.slice(open.endIndex).trim() === ""
			? { tag: open.tag, attrString: open.attrString, body: "" }
			: null;
	}
	const rest = text.slice(open.endIndex);
	const step = updateTagDepth(rest, open.tag, 1);
	if (step.depth !== 0 || step.closeStart === -1) return null;
	if (rest.slice(step.closeEnd).trim() !== "") return null;
	return {
		tag: open.tag,
		attrString: open.attrString,
		body: rest.slice(0, step.closeStart),
	};
}

export function updateTagDepth(
	raw: string,
	tag: string,
	initialDepth: number,
): {
	depth: number;
	closeStart: number;
	closeEnd: number;
} {
	let depth = initialDepth;
	const lowerTag = tag.toLowerCase();
	const closeTagRe = new RegExp(`^<\\/${lowerTag}\\s*>`, "i");
	let pos = 0;
	let atLineStart = true;
	let fenceChar: string | null = null;
	let fenceLen = 0;
	while (pos < raw.length) {
		if (atLineStart) {
			const lineEnd = raw.indexOf("\n", pos);
			const line = lineEnd === -1 ? raw.slice(pos) : raw.slice(pos, lineEnd);
			const fenceMatch = line.match(/^ {0,3}(`{3,}[^`\n]*|~{3,}[^\n]*)$/);
			if (fenceMatch) {
				const rawMarker = fenceMatch[1].match(/^(`{3,}|~{3,})/)?.[1] ?? "";
				if (!fenceChar && rawMarker) {
					fenceChar = rawMarker[0];
					fenceLen = rawMarker.length;
					pos = lineEnd === -1 ? raw.length : lineEnd + 1;
					atLineStart = true;
					continue;
				}
				if (
					fenceChar &&
					rawMarker[0] === fenceChar &&
					rawMarker.length >= fenceLen &&
					line.trim() === rawMarker
				) {
					fenceChar = null;
					fenceLen = 0;
					pos = lineEnd === -1 ? raw.length : lineEnd + 1;
					atLineStart = true;
					continue;
				}
			}
			if (fenceChar) {
				pos = lineEnd === -1 ? raw.length : lineEnd + 1;
				atLineStart = true;
				continue;
			}
		}
		if (raw[pos] === "\n") {
			pos++;
			atLineStart = true;
			continue;
		}
		atLineStart = false;
		if (raw.startsWith("<!--", pos)) {
			const commentEnd = raw.indexOf("-->", pos + 4);
			pos = commentEnd === -1 ? raw.length : commentEnd + 3;
			continue;
		}
		if (raw[pos] === "`") {
			let tickLen = 0;
			while (raw[pos + tickLen] === "`") tickLen++;
			const closer = "`".repeat(tickLen);
			const endTick = raw.indexOf(closer, pos + tickLen);
			pos = endTick === -1 ? pos + tickLen : endTick + tickLen;
			continue;
		}
		if (raw[pos] !== "<") {
			pos++;
			continue;
		}
		const slice = raw.slice(pos);
		const closeMatch = slice.match(closeTagRe);
		if (closeMatch) {
			depth--;
			if (depth === 0) {
				return {
					depth: 0,
					closeStart: pos,
					closeEnd: pos + closeMatch[0].length,
				};
			}
			pos += closeMatch[0].length;
			continue;
		}
		const openMatch = parseOpeningTag(slice);
		if (openMatch) {
			if (openMatch.tag === lowerTag && !openMatch.selfClosing) {
				depth++;
			}
			pos += openMatch.endIndex;
			continue;
		}
		pos++;
	}
	return { depth, closeStart: -1, closeEnd: -1 };
}

export function updateDirectiveDepth(
	raw: string,
	_name: string,
	initialDepth: number,
	fenceLenMin = 3,
): { depth: number; closeStart: number; afterClose: string } {
	const lines = raw.split("\n");
	let depth = initialDepth;
	let offset = 0;
	let fenceChar: string | null = null;
	let fenceLen = 0;
	const openRe = /^(:{3,})[a-z][a-z0-9_-]*(?:[ \t]+[^\n]*)?$/i;
	const closeRe = /^(:{3,})\s*$/;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (/^(?: {4}|\t)/.test(line)) {
			offset += line.length + 1;
			continue;
		}
		const trimmed = line.trim();
		const fenceMatch = line.match(/^ {0,3}(`{3,}[^`\n]*|~{3,}[^\n]*)$/);
		if (fenceMatch) {
			const rawMarker = fenceMatch[1].match(/^(`{3,}|~{3,})/)?.[1] ?? "";
			if (!fenceChar && rawMarker) {
				fenceChar = rawMarker[0];
				fenceLen = rawMarker.length;
				offset += line.length + 1;
				continue;
			}
			if (
				fenceChar &&
				rawMarker[0] === fenceChar &&
				rawMarker.length >= fenceLen &&
				line.trim() === rawMarker
			) {
				fenceChar = null;
				fenceLen = 0;
				offset += line.length + 1;
				continue;
			}
		}
		if (!fenceChar) {
			const openHit = trimmed.match(openRe);
			const closeHit = trimmed.match(closeRe);
			if (openHit) {
				depth++;
			} else if (closeHit && (depth > 1 || closeHit[1].length >= fenceLenMin)) {
				depth--;
				if (depth === 0) {
					return {
						depth: 0,
						closeStart: offset,
						afterClose: lines.slice(i + 1).join("\n"),
					};
				}
			}
		}
		offset += line.length + 1;
	}
	return { depth, closeStart: -1, afterClose: "" };
}
