export interface MarimoImportStmt {
	startLine: number;
	endLine: number;
	fullLine: boolean;
	normalizedKey: string;
	boundNames: string[];
}

export interface AnalyzedPythonCell {
	imports: MarimoImportStmt[];
	nonImportNames: string[];
}

export interface MarimoCellInfo {
	code: string;
	name: string | null;
	inputs: string[];
	outputs: string[];
	isAsync: boolean;
	hideCode: boolean;
	lineCount: number;
}

export const PYTHON_KEYWORDS = new Set([
	"False",
	"None",
	"True",
	"and",
	"as",
	"assert",
	"async",
	"await",
	"break",
	"class",
	"continue",
	"def",
	"del",
	"elif",
	"else",
	"except",
	"finally",
	"for",
	"from",
	"global",
	"if",
	"import",
	"in",
	"is",
	"lambda",
	"nonlocal",
	"not",
	"or",
	"pass",
	"raise",
	"return",
	"try",
	"while",
	"with",
	"yield",
]);

type TokenKind =
	| "indent"
	| "ident"
	| "number"
	| "string"
	| "op"
	| "punct"
	| "newline";

interface PyToken {
	kind: TokenKind;
	value: string;
	line: number;
	col: number;
}

interface TokenizeResult {
	tokens: PyToken[];
	errors: string[];
}

const MULTI_OPS = [
	"//=",
	"**=",
	">>=",
	"<<=",
	"...",
	":=",
	"+=",
	"-=",
	"*=",
	"/=",
	"%=",
	"&=",
	"|=",
	"^=",
	"@=",
	"->",
	"==",
	"!=",
	"<=",
	">=",
	"**",
	"//",
	"<<",
	">>",
];

function isIdentStart(ch: string): boolean {
	return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isIdentPart(ch: string): boolean {
	return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function isDigit(ch: string): boolean {
	return ch >= "0" && ch <= "9";
}

function measureIndent(ws: string): number {
	let cols = 0;
	for (let i = 0; i < ws.length; i++) {
		cols += ws[i] === "\t" ? 8 - (cols % 8) : 1;
	}
	return cols;
}

function scanPythonString(
	source: string,
	start: number,
	lineStart: number,
	prefix: string,
	errors: string[],
): { end: number; line: number; colOffset: number } {
	const quoteChar = source[start];
	const isTriple =
		source[start + 1] === quoteChar && source[start + 2] === quoteChar;
	const quoteLen = isTriple ? 3 : 1;
	const isRaw = prefix.toLowerCase().includes("r");
	const isFString = prefix.toLowerCase().includes("f");

	let i = start + quoteLen;
	let line = lineStart;
	let lastNl = source.lastIndexOf("\n", start);

	const advanceChar = () => {
		if (source[i] === "\n") {
			line++;
			lastNl = i;
		}
		i++;
	};

	const scanFExpr = (): void => {
		let braceDepth = 1;
		while (i < source.length && braceDepth > 0) {
			const c = source[i];
			if (c === "\n" && !isTriple) {
				errors.push(`Line ${line + 1}: Unterminated f-string expression`);
				return;
			}
			if (c === "\\" && !isRaw) {
				advanceChar();
				if (i < source.length) advanceChar();
				continue;
			}
			if (c === "{") {
				braceDepth++;
				advanceChar();
				continue;
			}
			if (c === "}") {
				braceDepth--;
				advanceChar();
				continue;
			}
			if (c === "'" || c === '"') {
				const nested = scanPythonString(source, i, line, "", errors);
				i = nested.end;
				line = nested.line;
				lastNl = source.lastIndexOf("\n", Math.max(0, i - 1));
				continue;
			}
			if (c === "#") {
				while (i < source.length && source[i] !== "\n") i++;
				continue;
			}
			advanceChar();
		}
	};

	while (i < source.length) {
		const ch = source[i];
		if (!isRaw && ch === "\\") {
			advanceChar();
			if (i < source.length) {
				if (source[i] === "\r" && source[i + 1] === "\n") {
					i++;
				}
				advanceChar();
			}
			continue;
		}
		if (isTriple) {
			if (
				ch === quoteChar &&
				source[i + 1] === quoteChar &&
				source[i + 2] === quoteChar
			) {
				i += 3;
				return {
					end: i,
					line,
					colOffset: i - (lastNl + 1),
				};
			}
		} else {
			if (ch === "\n") {
				errors.push(`Line ${line + 1}: Unterminated string literal`);
				return {
					end: i,
					line,
					colOffset: i - (lastNl + 1),
				};
			}
			if (ch === quoteChar) {
				i += 1;
				return {
					end: i,
					line,
					colOffset: i - (lastNl + 1),
				};
			}
		}
		if (isFString && ch === "{") {
			if (source[i + 1] === "{") {
				i += 2;
				continue;
			}
			advanceChar();
			scanFExpr();
			continue;
		}
		if (isFString && ch === "}" && source[i + 1] === "}") {
			i += 2;
			continue;
		}
		advanceChar();
	}

	errors.push(`Line ${lineStart + 1}: Unterminated string literal`);
	return {
		end: i,
		line,
		colOffset: i - (lastNl + 1),
	};
}

export function tokenizePython(source: string): TokenizeResult {
	const tokens: PyToken[] = [];
	const errors: string[] = [];
	const bracketStack: { ch: string; line: number }[] = [];
	const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

	let i = 0;
	let line = 0;
	let lineStartOffset = 0;
	let atLogicalLineStart = true;

	while (i < source.length) {
		if (atLogicalLineStart && bracketStack.length === 0) {
			const wsStart = i;
			while (i < source.length && (source[i] === " " || source[i] === "\t")) {
				i++;
			}
			const next = source[i];
			if (next === "\r" || next === "\n") {
				if (next === "\r" && source[i + 1] === "\n") i++;
				i++;
				line++;
				lineStartOffset = i;
				continue;
			}
			if (next === "#") {
				while (i < source.length && source[i] !== "\n") i++;
				if (i < source.length && source[i] === "\n") {
					i++;
					line++;
					lineStartOffset = i;
				}
				continue;
			}
			if (i >= source.length) break;
			tokens.push({
				kind: "indent",
				value: String(measureIndent(source.slice(wsStart, i))),
				line,
				col: 0,
			});
			atLogicalLineStart = false;
			continue;
		}

		const ch = source[i];
		const col = i - lineStartOffset;

		if (ch === " " || ch === "\t") {
			i++;
			continue;
		}

		if (ch === "\\") {
			if (source[i + 1] === "\r" && source[i + 2] === "\n") {
				i += 3;
				line++;
				lineStartOffset = i;
				continue;
			}
			if (source[i + 1] === "\n") {
				i += 2;
				line++;
				lineStartOffset = i;
				continue;
			}
		}

		if (ch === "\r" || ch === "\n") {
			if (ch === "\r" && source[i + 1] === "\n") i++;
			if (bracketStack.length === 0 && !atLogicalLineStart) {
				tokens.push({ kind: "newline", value: "\n", line, col });
				atLogicalLineStart = true;
			}
			i++;
			line++;
			lineStartOffset = i;
			continue;
		}

		if (ch === "#") {
			while (i < source.length && source[i] !== "\n") i++;
			continue;
		}

		// String literal (with optional r/f/b/u prefixes up to 2 chars)
		let strPrefix = "";
		let quoteStart = -1;
		if (ch === "'" || ch === '"') {
			quoteStart = i;
		} else if (
			/[rfbuRFBU]/.test(ch) &&
			(source[i + 1] === "'" || source[i + 1] === '"')
		) {
			strPrefix = ch;
			quoteStart = i + 1;
		} else if (
			/[rfbuRFBU]/.test(ch) &&
			/[rfbuRFBU]/.test(source[i + 1] ?? "") &&
			(source[i + 2] === "'" || source[i + 2] === '"')
		) {
			strPrefix = source.slice(i, i + 2);
			quoteStart = i + 2;
		}

		if (quoteStart !== -1) {
			const startLine = line;
			const res = scanPythonString(source, quoteStart, line, strPrefix, errors);
			tokens.push({
				kind: "string",
				value: source.slice(i, res.end),
				line: startLine,
				col,
			});
			i = res.end;
			line = res.line;
			if (line !== startLine) {
				const lastNl = source.lastIndexOf("\n", Math.max(0, i - 1));
				lineStartOffset = lastNl + 1;
			}
			atLogicalLineStart = false;
			continue;
		}

		if (ch === "(" || ch === "[" || ch === "{") {
			bracketStack.push({ ch, line });
			tokens.push({ kind: "punct", value: ch, line, col });
			i++;
			atLogicalLineStart = false;
			continue;
		}

		if (ch === ")" || ch === "]" || ch === "}") {
			const top = bracketStack.pop();
			if (!top || pairs[top.ch] !== ch) {
				errors.push(`Line ${line + 1}: Unmatched '${ch}'`);
			}
			tokens.push({ kind: "punct", value: ch, line, col });
			i++;
			atLogicalLineStart = false;
			continue;
		}

		if (isIdentStart(ch)) {
			const start = i;
			i++;
			while (i < source.length && isIdentPart(source[i])) i++;
			tokens.push({
				kind: "ident",
				value: source.slice(start, i),
				line,
				col,
			});
			atLogicalLineStart = false;
			continue;
		}

		if (isDigit(ch) || (ch === "." && isDigit(source[i + 1] ?? ""))) {
			const start = i;
			if (
				ch === "0" &&
				(source[i + 1] === "x" ||
					source[i + 1] === "X" ||
					source[i + 1] === "b" ||
					source[i + 1] === "B" ||
					source[i + 1] === "o" ||
					source[i + 1] === "O")
			) {
				i += 2;
				while (i < source.length && /[0-9a-fA-F_]/.test(source[i])) i++;
			} else {
				while (i < source.length && /[0-9_]/.test(source[i])) i++;
				if (source[i] === "." && source[i + 1] !== ".") {
					i++;
					while (i < source.length && /[0-9_]/.test(source[i])) i++;
				}
				if (source[i] === "e" || source[i] === "E") {
					i++;
					if (source[i] === "+" || source[i] === "-") i++;
					while (i < source.length && /[0-9_]/.test(source[i])) i++;
				}
				if (source[i] === "j" || source[i] === "J") i++;
			}
			tokens.push({
				kind: "number",
				value: source.slice(start, i),
				line,
				col,
			});
			atLogicalLineStart = false;
			continue;
		}

		let matchedOp: string | null = null;
		for (const op of MULTI_OPS) {
			if (source.startsWith(op, i)) {
				matchedOp = op;
				break;
			}
		}
		if (matchedOp) {
			tokens.push({ kind: "op", value: matchedOp, line, col });
			i += matchedOp.length;
			atLogicalLineStart = false;
			continue;
		}

		if ("=:,.;+-*/%&|^~<>@".includes(ch)) {
			tokens.push({ kind: "op", value: ch, line, col });
			i++;
			atLogicalLineStart = false;
			continue;
		}

		i++;
		atLogicalLineStart = false;
	}

	if (!atLogicalLineStart && tokens.length > 0) {
		const last = tokens[tokens.length - 1];
		if (last.kind !== "newline") {
			tokens.push({ kind: "newline", value: "\n", line, col: 0 });
		}
	}

	for (const unclosed of bracketStack) {
		errors.push(`Line ${unclosed.line + 1}: Unclosed '${unclosed.ch}'`);
	}

	return { tokens, errors };
}

function splitTokensIntoLogicalLines(tokens: PyToken[]): {
	indent: number;
	tokens: PyToken[];
	startLine: number;
	endLine: number;
}[] {
	const lines: {
		indent: number;
		tokens: PyToken[];
		startLine: number;
		endLine: number;
	}[] = [];
	let curIndent = 0;
	let curTokens: PyToken[] = [];

	for (const tok of tokens) {
		if (tok.kind === "indent") {
			curIndent = Number(tok.value);
			continue;
		}
		if (tok.kind === "newline") {
			if (curTokens.length > 0) {
				lines.push({
					indent: curIndent,
					tokens: curTokens,
					startLine: curTokens[0].line,
					endLine: curTokens[curTokens.length - 1].line,
				});
				curTokens = [];
			}
			curIndent = 0;
			continue;
		}
		curTokens.push(tok);
	}
	if (curTokens.length > 0) {
		lines.push({
			indent: curIndent,
			tokens: curTokens,
			startLine: curTokens[0].line,
			endLine: curTokens[curTokens.length - 1].line,
		});
	}
	return lines;
}

function splitBySemicolon(tokens: PyToken[]): PyToken[][] {
	const stmts: PyToken[][] = [];
	let cur: PyToken[] = [];
	let depth = 0;
	for (const tok of tokens) {
		if (
			tok.kind === "punct" &&
			(tok.value === "(" || tok.value === "[" || tok.value === "{")
		) {
			depth++;
		} else if (
			tok.kind === "punct" &&
			(tok.value === ")" || tok.value === "]" || tok.value === "}")
		) {
			depth = Math.max(0, depth - 1);
		} else if (depth === 0 && tok.kind === "op" && tok.value === ";") {
			if (cur.length > 0) stmts.push(cur);
			cur = [];
			continue;
		}
		cur.push(tok);
	}
	if (cur.length > 0) stmts.push(cur);
	return stmts;
}

function extractTargetNamesFromTokens(tokens: PyToken[]): string[] {
	const names: string[] = [];
	let cur: PyToken[] = [];
	let depth = 0;

	const flushItem = () => {
		if (cur.length === 0) return;
		// Strip leading `*` / `**` and enclosing `(...)` / `[...]`
		let start = 0;
		let end = cur.length;
		while (
			start < end &&
			cur[start].kind === "op" &&
			cur[start].value === "*"
		) {
			start++;
		}
		while (
			start + 1 < end &&
			cur[start].kind === "punct" &&
			cur[end - 1].kind === "punct" &&
			((cur[start].value === "(" && cur[end - 1].value === ")") ||
				(cur[start].value === "[" && cur[end - 1].value === "]"))
		) {
			const sub = cur.slice(start + 1, end - 1);
			names.push(...extractTargetNamesFromTokens(sub));
			cur = [];
			return;
		}
		// Cut off type annotation `x: int` at depth 0
		let colonIdx = -1;
		let d = 0;
		for (let i = start; i < end; i++) {
			const t = cur[i];
			if (t.kind === "punct") {
				if (t.value === "(" || t.value === "[" || t.value === "{") d++;
				else d = Math.max(0, d - 1);
			} else if (d === 0 && t.kind === "op" && t.value === ":") {
				colonIdx = i;
				break;
			}
		}
		if (colonIdx !== -1) end = colonIdx;
		if (end - start === 1 && cur[start].kind === "ident") {
			const ident = cur[start].value;
			if (!PYTHON_KEYWORDS.has(ident)) names.push(ident);
		}
		cur = [];
	};

	for (const tok of tokens) {
		if (tok.kind === "punct") {
			if (tok.value === "(" || tok.value === "[" || tok.value === "{") depth++;
			else depth = Math.max(0, depth - 1);
		}
		if (depth === 0 && tok.kind === "op" && tok.value === ",") {
			flushItem();
			continue;
		}
		cur.push(tok);
	}
	flushItem();
	return names;
}

function parseImportTokens(tokens: PyToken[]): {
	normalizedKey: string;
	boundNames: string[];
} {
	const parts: string[] = [];
	for (const t of tokens) {
		if (t.kind === "punct" && (t.value === "(" || t.value === ")")) {
			continue;
		}
		parts.push(t.value);
	}
	const normalizedKey = parts
		.join(" ")
		.replace(/\s*\.\s*/g, ".")
		.replace(/\s*,\s*/g, ", ")
		.replace(/\s+/g, " ")
		.trim();

	const boundNames: string[] = [];
	const first = tokens[0];
	if (first?.kind !== "ident") {
		return { normalizedKey, boundNames };
	}

	if (first.value === "import") {
		const groups: PyToken[][] = [];
		let cur: PyToken[] = [];
		for (let i = 1; i < tokens.length; i++) {
			const t = tokens[i];
			if (t.kind === "op" && t.value === ",") {
				if (cur.length) groups.push(cur);
				cur = [];
			} else {
				cur.push(t);
			}
		}
		if (cur.length) groups.push(cur);

		for (const grp of groups) {
			const asIdx = grp.findIndex(
				(t) => t.kind === "ident" && t.value === "as",
			);
			if (asIdx !== -1 && grp[asIdx + 1]?.kind === "ident") {
				boundNames.push(grp[asIdx + 1].value);
			} else if (grp[0]?.kind === "ident") {
				boundNames.push(grp[0].value);
			}
		}
		return { normalizedKey, boundNames };
	}

	if (first.value === "from") {
		const importIdx = tokens.findIndex(
			(t) => t.kind === "ident" && t.value === "import",
		);
		if (importIdx === -1) return { normalizedKey, boundNames };
		const groups: PyToken[][] = [];
		let cur: PyToken[] = [];
		for (let i = importIdx + 1; i < tokens.length; i++) {
			const t = tokens[i];
			if (t.kind === "punct" && (t.value === "(" || t.value === ")")) continue;
			if (t.kind === "op" && t.value === ",") {
				if (cur.length) groups.push(cur);
				cur = [];
			} else {
				cur.push(t);
			}
		}
		if (cur.length) groups.push(cur);

		for (const grp of groups) {
			if (grp.length === 1 && grp[0].kind === "op" && grp[0].value === "*") {
				continue;
			}
			const asIdx = grp.findIndex(
				(t) => t.kind === "ident" && t.value === "as",
			);
			if (asIdx !== -1 && grp[asIdx + 1]?.kind === "ident") {
				boundNames.push(grp[asIdx + 1].value);
			} else if (grp[0]?.kind === "ident") {
				boundNames.push(grp[0].value);
			}
		}
	}

	return { normalizedKey, boundNames };
}

function findHeaderColonIndex(tokens: PyToken[]): number {
	let depth = 0;
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		if (t.kind === "punct") {
			if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
			else depth = Math.max(0, depth - 1);
		} else if (depth === 0 && t.kind === "op" && t.value === ":") {
			return i;
		}
	}
	return -1;
}

function collectWalrusNames(tokens: PyToken[], out: Set<string>): void {
	for (let i = 1; i < tokens.length; i++) {
		if (
			tokens[i].kind === "op" &&
			tokens[i].value === ":=" &&
			tokens[i - 1].kind === "ident"
		) {
			const name = tokens[i - 1].value;
			if (!name.startsWith("_") && !PYTHON_KEYWORDS.has(name)) {
				out.add(name);
			}
		}
	}
}

export function analyzePythonCell(code: string): AnalyzedPythonCell {
	const { tokens } = tokenizePython(code);
	const logicalLines = splitTokensIntoLogicalLines(tokens);
	const imports: MarimoImportStmt[] = [];
	const nonImportSet = new Set<string>();

	const scopeStack: { indent: number; kind: "module" | "local" }[] = [
		{ indent: 0, kind: "module" },
	];
	let pendingBlockKind: "module" | "local" | null = null;

	const addName = (name: string) => {
		if (name && !name.startsWith("_") && !PYTHON_KEYWORDS.has(name)) {
			nonImportSet.add(name);
		}
	};

	for (const lineEntry of logicalLines) {
		while (
			scopeStack.length > 1 &&
			lineEntry.indent < scopeStack[scopeStack.length - 1].indent
		) {
			scopeStack.pop();
		}
		if (
			pendingBlockKind &&
			lineEntry.indent > scopeStack[scopeStack.length - 1].indent
		) {
			scopeStack.push({ indent: lineEntry.indent, kind: pendingBlockKind });
		}
		pendingBlockKind = null;

		const inModuleScope = scopeStack[scopeStack.length - 1].kind === "module";
		if (!inModuleScope) continue;

		const stmts = splitBySemicolon(lineEntry.tokens);
		for (const stmt of stmts) {
			if (stmt.length === 0) continue;
			collectWalrusNames(stmt, nonImportSet);

			const first = stmt[0];
			const second = stmt[1];

			if (
				first.kind === "ident" &&
				(first.value === "import" || first.value === "from")
			) {
				const parsed = parseImportTokens(stmt);
				imports.push({
					startLine: lineEntry.startLine,
					endLine: lineEntry.endLine,
					fullLine: stmts.length === 1,
					normalizedKey: parsed.normalizedKey,
					boundNames: parsed.boundNames.filter((n) => !n.startsWith("_")),
				});
				continue;
			}

			// def / async def / class
			if (
				first.kind === "ident" &&
				((first.value === "def" && second?.kind === "ident") ||
					(first.value === "async" &&
						second?.kind === "ident" &&
						second.value === "def" &&
						stmt[2]?.kind === "ident") ||
					(first.value === "class" && second?.kind === "ident"))
			) {
				const defName = first.value === "async" ? stmt[2].value : second.value;
				addName(defName);
				const colonIdx = findHeaderColonIndex(stmt);
				if (colonIdx !== -1 && colonIdx === stmt.length - 1) {
					pendingBlockKind = "local";
				}
				continue;
			}

			// Control flow headers that stay in module scope
			const isFor =
				first.kind === "ident" &&
				(first.value === "for" ||
					(first.value === "async" &&
						second?.kind === "ident" &&
						second.value === "for"));
			if (isFor) {
				const startIdx = first.value === "async" ? 2 : 1;
				let inIdx = -1;
				let depth = 0;
				for (let k = startIdx; k < stmt.length; k++) {
					const t = stmt[k];
					if (t.kind === "punct") {
						if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
						else depth = Math.max(0, depth - 1);
					} else if (depth === 0 && t.kind === "ident" && t.value === "in") {
						inIdx = k;
						break;
					}
				}
				if (inIdx > startIdx) {
					for (const n of extractTargetNamesFromTokens(
						stmt.slice(startIdx, inIdx),
					)) {
						addName(n);
					}
				}
				const colonIdx = findHeaderColonIndex(stmt);
				if (colonIdx !== -1 && colonIdx === stmt.length - 1) {
					pendingBlockKind = "module";
				}
				continue;
			}

			const isWith =
				first.kind === "ident" &&
				(first.value === "with" ||
					(first.value === "async" &&
						second?.kind === "ident" &&
						second.value === "with"));
			if (isWith) {
				const colonIdx = findHeaderColonIndex(stmt);
				const headerEnd = colonIdx === -1 ? stmt.length : colonIdx;
				let depth = 0;
				for (let k = first.value === "async" ? 2 : 1; k < headerEnd; k++) {
					const t = stmt[k];
					if (t.kind === "punct") {
						if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
						else depth = Math.max(0, depth - 1);
					} else if (depth === 0 && t.kind === "ident" && t.value === "as") {
						const targetTokens: PyToken[] = [];
						let j = k + 1;
						let tDepth = 0;
						while (j < headerEnd) {
							const tj = stmt[j];
							if (tj.kind === "punct") {
								if (tj.value === "(" || tj.value === "[" || tj.value === "{")
									tDepth++;
								else tDepth = Math.max(0, tDepth - 1);
							} else if (tDepth === 0 && tj.kind === "op" && tj.value === ",") {
								break;
							}
							targetTokens.push(tj);
							j++;
						}
						for (const n of extractTargetNamesFromTokens(targetTokens)) {
							addName(n);
						}
						k = j;
					}
				}
				if (colonIdx !== -1 && colonIdx === stmt.length - 1) {
					pendingBlockKind = "module";
				}
				continue;
			}

			if (first.kind === "ident" && first.value === "except") {
				const colonIdx = findHeaderColonIndex(stmt);
				const headerEnd = colonIdx === -1 ? stmt.length : colonIdx;
				for (let k = 1; k < headerEnd - 1; k++) {
					if (
						stmt[k].kind === "ident" &&
						stmt[k].value === "as" &&
						stmt[k + 1].kind === "ident"
					) {
						addName(stmt[k + 1].value);
					}
				}
				if (colonIdx !== -1 && colonIdx === stmt.length - 1) {
					pendingBlockKind = "module";
				}
				continue;
			}

			if (
				first.kind === "ident" &&
				(first.value === "if" ||
					first.value === "elif" ||
					first.value === "else" ||
					first.value === "while" ||
					first.value === "try" ||
					first.value === "finally" ||
					first.value === "match" ||
					first.value === "case")
			) {
				const colonIdx = findHeaderColonIndex(stmt);
				if (colonIdx !== -1 && colonIdx === stmt.length - 1) {
					pendingBlockKind = "module";
				}
				continue;
			}

			if (first.kind === "ident" && first.value === "global") {
				for (let k = 1; k < stmt.length; k++) {
					if (stmt[k].kind === "ident") addName(stmt[k].value);
				}
				continue;
			}

			if (
				first.kind === "ident" &&
				first.value === "type" &&
				second?.kind === "ident" &&
				stmt.some((t) => t.kind === "op" && t.value === "=")
			) {
				addName(second.value);
				continue;
			}

			if (
				(first.kind === "op" && first.value === "@") ||
				(first.kind === "ident" && PYTHON_KEYWORDS.has(first.value))
			) {
				continue;
			}

			// Assignment(s) or bare type annotation `x: int` at depth 0
			let depth = 0;
			let segStart = 0;
			let sawAssign = false;
			for (let k = 0; k < stmt.length; k++) {
				const t = stmt[k];
				if (t.kind === "punct") {
					if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
					else depth = Math.max(0, depth - 1);
				} else if (depth === 0 && t.kind === "op" && t.value === "=") {
					sawAssign = true;
					for (const n of extractTargetNamesFromTokens(
						stmt.slice(segStart, k),
					)) {
						addName(n);
					}
					segStart = k + 1;
				}
			}
			if (
				!sawAssign &&
				stmt.length >= 3 &&
				stmt[0].kind === "ident" &&
				stmt[1].kind === "op" &&
				stmt[1].value === ":"
			) {
				addName(stmt[0].value);
			}
		}
	}

	return { imports, nonImportNames: Array.from(nonImportSet) };
}

function parseReturnOutputsFromTokens(tokens: PyToken[]): string[] {
	// tokens starts with `return`
	let body = tokens.slice(1);
	if (
		body.length >= 2 &&
		body[0].kind === "punct" &&
		body[0].value === "(" &&
		body[body.length - 1].kind === "punct" &&
		body[body.length - 1].value === ")"
	) {
		body = body.slice(1, -1);
	}
	const outputs: string[] = [];
	let cur: PyToken[] = [];
	let depth = 0;
	const flush = () => {
		if (
			cur.length === 1 &&
			cur[0].kind === "ident" &&
			!PYTHON_KEYWORDS.has(cur[0].value)
		) {
			outputs.push(cur[0].value);
		}
		cur = [];
	};
	for (const tok of body) {
		if (tok.kind === "punct") {
			if (tok.value === "(" || tok.value === "[" || tok.value === "{") depth++;
			else depth = Math.max(0, depth - 1);
		}
		if (depth === 0 && tok.kind === "op" && tok.value === ",") {
			flush();
			continue;
		}
		cur.push(tok);
	}
	flush();
	return outputs;
}

function parseSignatureFromTokens(tokens: PyToken[]): {
	isAsync: boolean;
	name: string | null;
	inputs: string[];
} {
	let idx = 0;
	const isAsync =
		tokens[idx]?.kind === "ident" && tokens[idx].value === "async";
	if (isAsync) idx++;
	if (tokens[idx]?.kind !== "ident" || tokens[idx].value !== "def") {
		return { isAsync: false, name: null, inputs: [] };
	}
	idx++;
	const rawName = tokens[idx]?.kind === "ident" ? tokens[idx].value : null;
	const name = rawName === "_" ? null : rawName;
	idx++;
	if (tokens[idx]?.kind !== "punct" || tokens[idx].value !== "(") {
		return { isAsync, name, inputs: [] };
	}
	idx++;
	let depth = 1;
	const paramTokens: PyToken[] = [];
	while (idx < tokens.length && depth > 0) {
		const t = tokens[idx];
		if (t.kind === "punct") {
			if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
			else if (t.value === ")" || t.value === "]" || t.value === "}") {
				depth--;
				if (depth === 0) break;
			}
		}
		paramTokens.push(t);
		idx++;
	}

	const inputs: string[] = [];
	let cur: PyToken[] = [];
	let pDepth = 0;
	const flushParam = () => {
		let pIdx = 0;
		while (
			pIdx < cur.length &&
			cur[pIdx].kind === "op" &&
			(cur[pIdx].value === "*" ||
				cur[pIdx].value === "**" ||
				cur[pIdx].value === "/")
		) {
			pIdx++;
		}
		if (pIdx < cur.length && cur[pIdx].kind === "ident") {
			const ident = cur[pIdx].value;
			if (!PYTHON_KEYWORDS.has(ident)) inputs.push(ident);
		}
		cur = [];
	};
	for (const tok of paramTokens) {
		if (tok.kind === "punct") {
			if (tok.value === "(" || tok.value === "[" || tok.value === "{") pDepth++;
			else pDepth = Math.max(0, pDepth - 1);
		}
		if (pDepth === 0 && tok.kind === "op" && tok.value === ",") {
			flushParam();
			continue;
		}
		cur.push(tok);
	}
	flushParam();

	return { isAsync, name, inputs };
}

function isAppCellDecorator(tokens: PyToken[]): {
	matched: boolean;
	hideCode: boolean;
} {
	if (
		tokens.length < 4 ||
		tokens[0].kind !== "op" ||
		tokens[0].value !== "@" ||
		tokens[1].kind !== "ident" ||
		tokens[1].value !== "app" ||
		tokens[2].kind !== "op" ||
		tokens[2].value !== "." ||
		tokens[3].kind !== "ident" ||
		tokens[3].value !== "cell"
	) {
		return { matched: false, hideCode: false };
	}
	let hideCode = false;
	for (let i = 4; i + 2 < tokens.length; i++) {
		if (
			tokens[i].kind === "ident" &&
			tokens[i].value === "hide_code" &&
			tokens[i + 1].kind === "op" &&
			tokens[i + 1].value === "=" &&
			tokens[i + 2].kind === "ident" &&
			tokens[i + 2].value === "True"
		) {
			hideCode = true;
			break;
		}
	}
	return { matched: true, hideCode };
}

function trimTrailingNewlines(text: string): string {
	let end = text.length;
	while (
		end > 0 &&
		(text.charCodeAt(end - 1) === 10 || text.charCodeAt(end - 1) === 13)
	) {
		end--;
	}
	return text.slice(0, end);
}

function countLines(text: string): number {
	const trimmed = trimTrailingNewlines(text);
	return trimmed ? trimmed.split(/\r?\n/).length : 0;
}

export function hasMarimoAppCells(source: string): boolean {
	const { tokens } = tokenizePython(source);
	const logicalLines = splitTokensIntoLogicalLines(tokens);
	return logicalLines.some(
		(l) => l.indent === 0 && isAppCellDecorator(l.tokens).matched,
	);
}

export function extractMarimoCellInfos(source: string): MarimoCellInfo[] {
	const { tokens } = tokenizePython(source);
	const logicalLines = splitTokensIntoLogicalLines(tokens);
	const hasAppCell = logicalLines.some(
		(l) => l.indent === 0 && isAppCellDecorator(l.tokens).matched,
	);
	if (!hasAppCell) {
		const normalized = trimTrailingNewlines(source);
		return [
			{
				code: normalized,
				name: null,
				inputs: [],
				outputs: [],
				isAsync: false,
				hideCode: false,
				lineCount: countLines(normalized),
			},
		];
	}

	const rawLines = source.split(/\r?\n/);
	const cells: MarimoCellInfo[] = [];

	for (let i = 0; i < logicalLines.length; i++) {
		const entry = logicalLines[i];
		if (entry.indent !== 0) continue;
		const dec = isAppCellDecorator(entry.tokens);
		if (!dec.matched) continue;

		// Skip any extra decorators stacked between @app.cell and def
		let j = i + 1;
		while (
			j < logicalLines.length &&
			logicalLines[j].indent === 0 &&
			logicalLines[j].tokens[0]?.kind === "op" &&
			logicalLines[j].tokens[0].value === "@"
		) {
			j++;
		}
		if (j >= logicalLines.length || logicalLines[j].indent !== 0) continue;
		const defLine = logicalLines[j];
		const sig = parseSignatureFromTokens(defLine.tokens);
		const defFirst = defLine.tokens[0];
		const isDefLine =
			defFirst?.kind === "ident" &&
			(defFirst.value === "def" ||
				(defFirst.value === "async" &&
					defLine.tokens[1]?.kind === "ident" &&
					defLine.tokens[1].value === "def"));
		if (!isDefLine) continue;

		// Collect logical lines belonging to this cell body (indent > 0)
		const bodyEntries: typeof logicalLines = [];
		let k = j + 1;
		while (k < logicalLines.length && logicalLines[k].indent > 0) {
			bodyEntries.push(logicalLines[k]);
			k++;
		}
		i = k - 1;
		if (bodyEntries.length === 0) continue;

		let bodyEndRawLine = bodyEntries[bodyEntries.length - 1].endLine;
		let outputs: string[] = [];
		const lastEntry = bodyEntries[bodyEntries.length - 1];
		const minBodyIndent = Math.min(...bodyEntries.map((b) => b.indent));
		if (
			lastEntry.indent === minBodyIndent &&
			lastEntry.tokens[0]?.kind === "ident" &&
			lastEntry.tokens[0].value === "return"
		) {
			outputs = parseReturnOutputsFromTokens(lastEntry.tokens);
			bodyEndRawLine = lastEntry.startLine - 1;
		}

		const bodyStartRawLine = defLine.endLine + 1;
		if (bodyEndRawLine < bodyStartRawLine) continue;

		const slice = rawLines.slice(bodyStartRawLine, bodyEndRawLine + 1);
		const firstNonEmpty = slice.find((l) => l.trim() !== "");
		if (!firstNonEmpty) continue;
		const indentLen = firstNonEmpty.match(/^[ \t]*/)?.[0].length ?? 0;
		const code = slice
			.map((l) => (l.length >= indentLen ? l.slice(indentLen) : l))
			.join("\n")
			.trim();
		if (code && code !== "pass") {
			cells.push({
				code,
				name: sig.name,
				inputs: sig.inputs,
				outputs,
				isAsync: sig.isAsync,
				hideCode: dec.hideCode,
				lineCount: countLines(code),
			});
		}
	}

	if (cells.length === 0) {
		const normalized = trimTrailingNewlines(source);
		return [
			{
				code: normalized,
				name: null,
				inputs: [],
				outputs: [],
				isAsync: false,
				hideCode: false,
				lineCount: countLines(normalized),
			},
		];
	}
	return cells;
}

export function validatePythonSyntax(source: string): string[] {
	const { tokens, errors } = tokenizePython(source);
	if (errors.length > 0) return errors;

	const logicalLines = splitTokensIntoLogicalLines(tokens);
	for (let i = 0; i < logicalLines.length; i++) {
		const entry = logicalLines[i];
		if (entry.indent === 0 && isAppCellDecorator(entry.tokens).matched) {
			let j = i + 1;
			while (
				j < logicalLines.length &&
				logicalLines[j].indent === 0 &&
				logicalLines[j].tokens[0]?.kind === "op" &&
				logicalLines[j].tokens[0].value === "@"
			) {
				j++;
			}
			const next = logicalLines[j];
			const isDef =
				next &&
				next.indent === 0 &&
				next.tokens[0]?.kind === "ident" &&
				(next.tokens[0].value === "def" ||
					(next.tokens[0].value === "async" &&
						next.tokens[1]?.kind === "ident" &&
						next.tokens[1].value === "def"));
			if (!isDef) {
				errors.push(
					`Line ${entry.startLine + 1}: @app.cell must decorate a function definition`,
				);
			}
		}
	}
	return errors;
}

/**
 * Strips top-level imports already seen in an earlier unified cell so shared
 * Marimo runtime cells do not trigger duplicate-definition errors.
 */
export function stripDuplicateImportsFromCell(
	code: string,
	analysis: AnalyzedPythonCell,
	seenImports: Set<string>,
): string {
	if (analysis.imports.length === 0) return code;
	const lines = code.split(/\r?\n/);
	const skipLine = new Set<number>();
	for (const imp of analysis.imports) {
		const isIndented = /^\s/.test(lines[imp.startLine] ?? "");
		if (isIndented) continue;
		if (seenImports.has(imp.normalizedKey)) {
			if (imp.fullLine) {
				for (let idx = imp.startLine; idx <= imp.endLine; idx++) {
					skipLine.add(idx);
				}
			}
		} else {
			seenImports.add(imp.normalizedKey);
		}
	}
	if (skipLine.size === 0) return code;
	return lines
		.filter((_, idx) => !skipLine.has(idx))
		.join("\n")
		.trim();
}

/**
 * Serializes cell bodies into a runnable Marimo `@app.cell` Python file.
 */
export function serializeMarimoNotebook(cells: string[]): string {
	const cellBlocks = cells.map((raw) => {
		const body = trimTrailingNewlines(raw);
		const lines = body ? body.split(/\r?\n/) : ["pass"];
		const indented = lines
			.map((line) => (line ? `    ${line}` : ""))
			.join("\n");
		const isAsync = /\bawait\b/.test(body);
		return `@app.cell\n${isAsync ? "async def" : "def"} _():\n${indented}\n    return`;
	});
	return [
		"import marimo",
		"",
		"app = marimo.App()",
		"",
		...cellBlocks.flatMap((block) => [block, ""]),
		'if __name__ == "__main__":',
		"    app.run()",
	].join("\n");
}

export function hashMarimoCells(cells: string[]): string {
	let hash = 0x811c9dc5;
	for (let c = 0; c < cells.length; c++) {
		const cell = cells[c];
		for (let i = 0; i < cell.length; i++) {
			hash ^= cell.charCodeAt(i);
			hash = Math.imul(hash, 0x01000193);
		}
		hash ^= 0xff;
		hash = Math.imul(hash, 0x01000193);
	}
	return `m${(hash >>> 0).toString(16)}`;
}
