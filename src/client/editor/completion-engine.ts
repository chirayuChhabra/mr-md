import {
	type AutocompleteItem,
	type AutocompleteKind,
	CPP_KEYWORDS,
	CPP_MEMBERS,
	GO_KEYWORDS,
	GO_MEMBERS,
	JS_COMMON_METHODS,
	JS_GLOBALS,
	JS_KEYWORDS,
	JS_MEMBERS,
	LANGUAGE_SNIPPETS,
	PYTHON_COMMON_METHODS,
	PYTHON_GLOBALS,
	PYTHON_KEYWORDS,
	PYTHON_MEMBERS,
	RUST_GLOBALS,
	RUST_KEYWORDS,
	RUST_MEMBERS,
	resolveEditorLangGroup,
} from "./language-dicts.js";

export function extractBufferIdentifiers(
	code: string,
	currentWord: string,
): AutocompleteItem[] {
	const words = code.match(/\b[a-zA-Z_$][a-zA-Z0-9_$]{2,}\b/g) || [];
	const seen = new Set<string>();
	const items: AutocompleteItem[] = [];

	for (const word of words) {
		if (word !== currentWord && !seen.has(word)) {
			seen.add(word);
			items.push({
				label: word,
				kind: "variable",
				detail: "identifier",
			});
		}
	}
	return items;
}

export function isInsideStringOrComment(
	code: string,
	cursorPos: number,
	rawLang: string,
): boolean {
	const lang = rawLang.toLowerCase();
	const isPy = resolveEditorLangGroup(lang) === "python";

	let inDouble = false;
	let inSingle = false;
	let inTripleDouble = false;
	let inTripleSingle = false;
	let inBacktick = false;
	let inLineComment = false;
	let inBlockComment = false;
	let templateExprDepth = 0;

	for (let i = 0; i < cursorPos; i++) {
		const ch = code[i];
		const next = i + 1 < code.length ? code[i + 1] : "";
		const next2 = i + 2 < code.length ? code[i + 2] : "";

		if (inLineComment) {
			if (ch === "\n") inLineComment = false;
			continue;
		}
		if (inBlockComment) {
			if (ch === "*" && next === "/") {
				inBlockComment = false;
				i++;
			}
			continue;
		}
		if (inTripleDouble) {
			if (ch === "\\" && next) i++;
			else if (ch === '"' && next === '"' && next2 === '"') {
				inTripleDouble = false;
				i += 2;
			}
			continue;
		}
		if (inTripleSingle) {
			if (ch === "\\" && next) i++;
			else if (ch === "'" && next === "'" && next2 === "'") {
				inTripleSingle = false;
				i += 2;
			}
			continue;
		}
		if (inDouble) {
			if (ch === "\\" && next) i++;
			else if (ch === '"') inDouble = false;
			continue;
		}
		if (inSingle) {
			if (ch === "\\" && next) i++;
			else if (ch === "'") inSingle = false;
			continue;
		}
		if (inBacktick) {
			if (ch === "\\" && next) i++;
			else if (ch === "$" && next === "{") {
				templateExprDepth++;
				i++;
			} else if (ch === "`" && templateExprDepth === 0) {
				inBacktick = false;
			}
			continue;
		}
		if (templateExprDepth > 0 && ch === "}") {
			templateExprDepth--;
			if (templateExprDepth === 0) inBacktick = true;
			continue;
		}

		if (isPy) {
			if (ch === "#") {
				inLineComment = true;
				continue;
			}
		} else {
			if (ch === "/" && next === "/") {
				inLineComment = true;
				i++;
				continue;
			}
			if (ch === "/" && next === "*") {
				inBlockComment = true;
				i++;
				continue;
			}
			if (
				ch === "#" &&
				(lang === "bash" || lang === "sh" || lang === "ruby" || lang === "r")
			) {
				inLineComment = true;
				continue;
			}
		}

		if (isPy && ch === '"' && next === '"' && next2 === '"') {
			inTripleDouble = true;
			i += 2;
		} else if (isPy && ch === "'" && next === "'" && next2 === "'") {
			inTripleSingle = true;
			i += 2;
		} else if (ch === '"') {
			inDouble = true;
		} else if (ch === "'") {
			inSingle = true;
		} else if (ch === "`" && !isPy) {
			inBacktick = true;
		}
	}

	return (
		inDouble ||
		inSingle ||
		inTripleDouble ||
		inTripleSingle ||
		(inBacktick && templateExprDepth === 0) ||
		inLineComment ||
		inBlockComment
	);
}

export interface CompletionMatchResult {
	items: AutocompleteItem[];
	replaceStart: number;
	replaceEnd: number;
	prefix: string;
}

const KIND_ORDER: Record<AutocompleteKind, number> = {
	snippet: 0,
	keyword: 1,
	function: 2,
	property: 3,
	variable: 4,
};

export function getCompletions(
	code: string,
	cursorPos: number,
	rawLang: string,
): CompletionMatchResult | null {
	if (isInsideStringOrComment(code, cursorPos, rawLang)) return null;

	const group = resolveEditorLangGroup(rawLang);
	const textBeforeCursor = code.slice(0, cursorPos);

	const memberMatch = textBeforeCursor.match(
		/(?:([a-zA-Z0-9_$]+(?:\.[a-zA-Z0-9_$]+)*))(\.|::)([a-zA-Z0-9_$]*)$/,
	);

	if (memberMatch) {
		const receiver = memberMatch[1];
		const sep = memberMatch[2];
		const prefix = memberMatch[3];
		if (/^\d+$/.test(receiver)) return null;

		const replaceStart = cursorPos - prefix.length;
		const restOfWordMatch = code.slice(cursorPos).match(/^[a-zA-Z0-9_$]*/);
		const replaceEnd =
			cursorPos + (restOfWordMatch ? restOfWordMatch[0].length : 0);

		let candidates: string[] = [];
		if (group === "javascript") {
			candidates =
				JS_MEMBERS[receiver] ?? (sep === "." ? JS_COMMON_METHODS : []);
		} else if (group === "python") {
			candidates =
				receiver === "self"
					? extractBufferIdentifiers(code, "").map((b) => b.label)
					: (PYTHON_MEMBERS[receiver] ??
						(sep === "." ? PYTHON_COMMON_METHODS : []));
		} else if (group === "cpp" && (sep === "::" || sep === ".")) {
			candidates = CPP_MEMBERS[receiver] ?? [];
		} else if (group === "rust" && sep === "::") {
			candidates = RUST_MEMBERS[receiver] ?? [];
		} else if (group === "go" && sep === ".") {
			candidates = GO_MEMBERS[receiver] ?? [];
		}

		if (candidates.length > 0) {
			let filtered = candidates.filter((c) =>
				c.toLowerCase().startsWith(prefix.toLowerCase()),
			);
			if (prefix.length > 0) {
				filtered = filtered.sort((a, b) => {
					const aExact = a.startsWith(prefix);
					const bExact = b.startsWith(prefix);
					if (aExact !== bExact) return aExact ? -1 : 1;
					return a.localeCompare(b);
				});
			}
			if (filtered.length > 0) {
				return {
					items: filtered.slice(0, 10).map((label) => ({
						label,
						insertText: label,
						kind: "property",
						detail: `${receiver}${sep}${label}`,
					})),
					replaceStart,
					replaceEnd,
					prefix,
				};
			}
		}
	}

	const wordMatch = textBeforeCursor.match(/([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
	if (!wordMatch) return null;

	const prefix = wordMatch[1];
	if (prefix.length < 1) return null;

	const replaceStart = cursorPos - prefix.length;
	const restOfWordMatch = code.slice(cursorPos).match(/^[a-zA-Z0-9_$]*/);
	const replaceEnd =
		cursorPos + (restOfWordMatch ? restOfWordMatch[0].length : 0);
	const lowerPrefix = prefix.toLowerCase();

	const allItems: AutocompleteItem[] = [];
	const snippets = LANGUAGE_SNIPPETS[group] || [];
	for (const snip of snippets) {
		if (snip.label.toLowerCase().startsWith(lowerPrefix)) allItems.push(snip);
	}

	const globals =
		group === "javascript"
			? JS_GLOBALS
			: group === "python"
				? PYTHON_GLOBALS
				: group === "rust"
					? RUST_GLOBALS
					: [];
	for (const fn of globals) {
		if (fn.toLowerCase().startsWith(lowerPrefix)) {
			allItems.push({
				label: fn,
				insertText: fn.includes("!") || fn === "print" ? `${fn}($1)` : fn,
				kind: "function",
				detail: "built-in",
			});
		}
	}

	const keywords =
		group === "javascript"
			? JS_KEYWORDS
			: group === "python"
				? PYTHON_KEYWORDS
				: group === "cpp"
					? CPP_KEYWORDS
					: group === "rust"
						? RUST_KEYWORDS
						: group === "go"
							? GO_KEYWORDS
							: [];
	for (const kw of keywords) {
		if (kw.toLowerCase().startsWith(lowerPrefix)) {
			allItems.push({
				label: kw,
				insertText: kw,
				kind: "keyword",
				detail: "keyword",
			});
		}
	}

	const seen = new Set(allItems.map((i) => i.label));
	for (const item of extractBufferIdentifiers(code, prefix)) {
		if (
			item.label.toLowerCase().startsWith(lowerPrefix) &&
			!seen.has(item.label)
		) {
			seen.add(item.label);
			allItems.push(item);
		}
	}

	if (allItems.length === 0) return null;

	allItems.sort((a, b) => {
		const aExact = a.label.startsWith(prefix);
		const bExact = b.label.startsWith(prefix);
		if (aExact !== bExact) return aExact ? -1 : 1;
		if (a.kind === "snippet" && a.label === prefix) return -1;
		if (b.kind === "snippet" && b.label === prefix) return 1;
		const diff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
		if (diff !== 0) return diff;
		return a.label.length - b.label.length || a.label.localeCompare(b.label);
	});

	return { items: allItems.slice(0, 10), replaceStart, replaceEnd, prefix };
}
