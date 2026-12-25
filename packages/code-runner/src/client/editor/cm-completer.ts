import type {
	Completion,
	CompletionContext,
	CompletionResult,
} from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import {
	CPP_KEYWORDS,
	CPP_MEMBERS,
	JS_COMMON_METHODS,
	JS_KEYWORDS,
	JS_MEMBERS,
	PYTHON_COMMON_METHODS,
	PYTHON_GLOBALS,
	PYTHON_KEYWORDS,
	PYTHON_MEMBERS,
	RUST_GLOBALS,
	RUST_KEYWORDS,
	resolveEditorLangGroup,
} from "./language-dicts.js";

function isPythonModuleAvailable(
	code: string,
	receiver: string,
): string | null {
	if (PYTHON_MEMBERS[receiver]) {
		const directPattern = new RegExp(
			`\\b(import\\s+([^;\\n]+,)?\\s*${receiver}\\b|from\\s+${receiver}\\b)`,
		);
		if (directPattern.test(code)) return receiver;
	}
	for (const mod of Object.keys(PYTHON_MEMBERS)) {
		const aliasPattern = new RegExp(
			`\\bimport\\s+${mod}\\s+as\\s+${receiver}\\b`,
		);
		if (aliasPattern.test(code)) return mod;
	}
	return null;
}

export function isNodeInsideStringOrComment(node: SyntaxNode | null): boolean {
	let curr: SyntaxNode | null = node;
	let insideInterpolation = false;
	let insideString = false;
	let insideComment = false;

	while (curr) {
		if (
			curr.name === "FormatReplacement" ||
			curr.name === "Interpolation" ||
			curr.name === "InterpolationStart"
		) {
			insideInterpolation = true;
		}
		if (
			curr.name === "String" ||
			curr.name === "FormatString" ||
			curr.name === "TemplateString" ||
			curr.name === "StringLiteral" ||
			curr.name === "RawStringLiteral" ||
			curr.name === "CharacterLiteral"
		) {
			insideString = true;
		}
		if (
			curr.name === "LineComment" ||
			curr.name === "BlockComment" ||
			curr.name === "Comment"
		) {
			insideComment = true;
		}
		curr = curr.parent;
	}

	if (insideComment) return true;
	return insideString && !insideInterpolation;
}

export function createMrMdCompleter(lang: string) {
	const group = resolveEditorLangGroup(lang);

	return (context: CompletionContext): CompletionResult | null => {
		const tree = syntaxTree(context.state);
		const node = tree.resolveInner(context.pos, -1);
		if (isNodeInsideStringOrComment(node)) return null;

		const code = context.state.doc.toString();
		const textBefore = code.slice(0, context.pos);

		const memberMatch = textBefore.match(
			/(?:([a-zA-Z0-9_$]+(?:\.[a-zA-Z0-9_$]+)*))(\.|::)([a-zA-Z0-9_$]*)$/,
		);

		if (memberMatch) {
			const receiver = memberMatch[1];
			const sep = memberMatch[2];
			const prefix = memberMatch[3];
			if (/^\d+$/.test(receiver)) return null;

			let candidates: string[] = [];
			if (group === "javascript") {
				candidates =
					JS_MEMBERS[receiver] ?? (sep === "." ? JS_COMMON_METHODS : []);
			} else if (group === "python") {
				if (receiver === "self") {
					const matches = code.match(/\b[a-zA-Z_]\w{2,}\b/g) || [];
					candidates = Array.from(new Set(matches));
				} else {
					const availableMod = isPythonModuleAvailable(code, receiver);
					if (availableMod) {
						candidates = PYTHON_MEMBERS[availableMod] || [];
					} else if (!PYTHON_MEMBERS[receiver] && sep === ".") {
						candidates = PYTHON_COMMON_METHODS;
					}
				}
			} else if (group === "cpp" && (sep === "::" || sep === ".")) {
				candidates = CPP_MEMBERS[receiver] ?? [];
			}

			if (candidates.length > 0) {
				const options: Completion[] = candidates
					.filter((c) => c.toLowerCase().startsWith(prefix.toLowerCase()))
					.map((label) => ({
						label,
						type: "property",
						detail: "prop",
						boost: label.startsWith(prefix) ? 1 : 0,
					}));
				if (options.length > 0) {
					return {
						from: context.pos - prefix.length,
						options: options.slice(0, 10),
						validFor: /^[a-zA-Z0-9_$]*$/,
					};
				}
			}
			return null;
		}

		const word = context.matchBefore(/[a-zA-Z_$][a-zA-Z0-9_$]*/);
		if (!word || (word.from === word.to && !context.explicit)) return null;

		const prefix = word.text;
		const lowerPrefix = prefix.toLowerCase();
		const options: Completion[] = [];

		if (group === "javascript") {
			if (
				"console.log".startsWith(lowerPrefix) ||
				"clg".startsWith(lowerPrefix) ||
				"log".startsWith(lowerPrefix)
			) {
				options.push({
					label: "clg",
					displayLabel: "console.log()",
					type: "snippet",
					apply: "console.log()",
					detail: "snip",
					boost: 2,
				});
			}
			if ("function".startsWith(lowerPrefix) || "fn".startsWith(lowerPrefix)) {
				options.push({
					label: "fn",
					displayLabel: "function () {}",
					type: "snippet",
					apply: "function () {\n  \n}",
					detail: "snip",
					boost: 2,
				});
			}
			for (const kw of JS_KEYWORDS) {
				if (kw.toLowerCase().startsWith(lowerPrefix) && kw !== prefix) {
					options.push({ label: kw, type: "keyword", detail: "kw", boost: 1 });
				}
			}
			for (const globalObj of Object.keys(JS_MEMBERS)) {
				if (
					globalObj.toLowerCase().startsWith(lowerPrefix) &&
					globalObj !== prefix
				) {
					options.push({
						label: globalObj,
						type: "variable",
						detail: "var",
						boost: 1,
					});
				}
			}
		} else if (group === "python") {
			if ("print".startsWith(lowerPrefix) || "pri".startsWith(lowerPrefix)) {
				options.push({
					label: "print",
					type: "function",
					apply: "print()",
					detail: "fn",
					boost: 2,
				});
			}
			if ("def".startsWith(lowerPrefix)) {
				options.push({
					label: "def",
					type: "snippet",
					apply: "def function_name():\n    pass",
					detail: "snip",
					boost: 2,
				});
			}
			for (const kw of PYTHON_KEYWORDS) {
				if (kw.toLowerCase().startsWith(lowerPrefix) && kw !== prefix) {
					options.push({ label: kw, type: "keyword", detail: "kw", boost: 1 });
				}
			}
			for (const fn of PYTHON_GLOBALS) {
				if (fn.toLowerCase().startsWith(lowerPrefix) && fn !== prefix) {
					options.push({
						label: fn,
						type: "function",
						apply: `${fn}()`,
						detail: "fn",
						boost: 1,
					});
				}
			}
		} else if (group === "cpp") {
			if (
				"std::".startsWith(lowerPrefix) ||
				"std".startsWith(lowerPrefix) ||
				prefix === "s"
			) {
				options.push({
					label: "std::",
					type: "snippet",
					apply: "std::",
					detail: "snip",
					boost: 3,
				});
			}
			if (
				"std::cout".startsWith(lowerPrefix) ||
				"cout".startsWith(lowerPrefix)
			) {
				options.push({
					label: "cout",
					displayLabel: "std::cout",
					type: "snippet",
					apply: "std::cout <<  << std::endl;",
					detail: "snip",
					boost: 2,
				});
			}
			for (const kw of CPP_KEYWORDS) {
				if (kw.toLowerCase().startsWith(lowerPrefix) && kw !== prefix) {
					options.push({ label: kw, type: "keyword", detail: "kw", boost: 1 });
				}
			}
		} else if (group === "rust") {
			if ("println!".startsWith(lowerPrefix) || "pri".startsWith(lowerPrefix)) {
				options.push({
					label: "println!",
					type: "snippet",
					apply: 'println!("{}");',
					detail: "snip",
					boost: 2,
				});
			}
			for (const kw of [...RUST_KEYWORDS, ...RUST_GLOBALS]) {
				if (kw.toLowerCase().startsWith(lowerPrefix) && kw !== prefix) {
					options.push({ label: kw, type: "keyword", detail: "kw", boost: 1 });
				}
			}
		}

		const idMatches =
			code.slice(0, word.from).match(/\b[a-zA-Z_$][a-zA-Z0-9_$]{2,}\b/g) || [];
		const seen = new Set(options.map((o) => o.label));
		for (const id of idMatches) {
			if (
				id !== prefix &&
				!seen.has(id) &&
				id.toLowerCase().startsWith(lowerPrefix)
			) {
				seen.add(id);
				options.push({
					label: id,
					type: "variable",
					detail: "var",
					boost: id.startsWith(prefix) ? 1 : 0,
				});
			}
		}

		options.sort((a, b) => {
			const diff = (b.boost || 0) - (a.boost || 0);
			return diff !== 0 ? diff : a.label.localeCompare(b.label);
		});

		return {
			from: word.from,
			options: options.slice(0, 10),
			validFor: /^[a-zA-Z0-9_$]*$/,
		};
	};
}
