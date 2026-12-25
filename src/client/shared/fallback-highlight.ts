export function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#039;");
}

const TOKEN_PATTERN =
	/(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b(async|await|break|case|class|const|continue|def|default|elif|else|enum|export|false|fn|for|from|function|if|impl|import|in|int|let|match|mut|new|None|null|pub|return|self|struct|switch|true|True|False|try|typeof|undefined|var|void|while|yield)\b|\b([a-zA-Z_]\w*)(?=\s*\()/g;

/** Lightweight client-side syntax highlighter for the fallback textarea backdrop. */
export function highlightFallbackCode(code: string, _lang: string): string {
	let out = "";
	let last = 0;
	TOKEN_PATTERN.lastIndex = 0;
	for (const match of code.matchAll(TOKEN_PATTERN)) {
		const idx = match.index ?? 0;
		if (idx > last) {
			out += escapeHtml(code.slice(last, idx));
		}
		const text = match[0];
		const kind = match[1]
			? "comment"
			: match[2]
				? "string"
				: match[3]
					? "number"
					: match[4]
						? "keyword"
						: "function";
		out += `<span class="token ${kind}">${escapeHtml(text)}</span>`;
		last = idx + text.length;
	}
	if (last < code.length) {
		out += escapeHtml(code.slice(last));
	}
	return out;
}
