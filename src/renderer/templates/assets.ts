import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Losslessly minify CSS via a state-machine lexer preserving strings, calc(), and descendant :pseudo selectors. */
export function minifyCss(css: string): string {
	const out: string[] = [];
	const len = css.length;
	let i = 0;
	let quote = "";
	let pendingSpace = false;

	const prevNonWs = (): string => {
		for (let j = out.length - 1; j >= 0; j--) {
			const c = out[j];
			if (c !== " ") return c;
		}
		return "";
	};

	while (i < len) {
		const ch = css[i];
		if (quote) {
			out.push(ch);
			if (ch === "\\" && i + 1 < len) {
				out.push(css[i + 1]);
				i += 2;
				continue;
			}
			if (ch === quote) quote = "";
			i++;
			continue;
		}
		if (ch === '"' || ch === "'") {
			if (pendingSpace) {
				const prev = prevNonWs();
				if (prev && !"{};,>~:".includes(prev)) out.push(" ");
				pendingSpace = false;
			}
			quote = ch;
			out.push(ch);
			i++;
			continue;
		}
		if (ch === "/" && i + 1 < len && css[i + 1] === "*") {
			const end = css.indexOf("*/", i + 2);
			i = end === -1 ? len : end + 2;
			pendingSpace = true;
			continue;
		}
		if (
			ch === " " ||
			ch === "\t" ||
			ch === "\n" ||
			ch === "\r" ||
			ch === "\f"
		) {
			pendingSpace = true;
			i++;
			continue;
		}
		if (ch === ";" && i + 1 < len) {
			// Peek past whitespace/comments; drop trailing semicolon before '}'
			let k = i + 1;
			while (k < len) {
				const nk = css[k];
				if (
					nk === " " ||
					nk === "\t" ||
					nk === "\n" ||
					nk === "\r" ||
					nk === "\f"
				) {
					k++;
					continue;
				}
				if (nk === "/" && k + 1 < len && css[k + 1] === "*") {
					const end = css.indexOf("*/", k + 2);
					k = end === -1 ? len : end + 2;
					continue;
				}
				break;
			}
			if (k < len && css[k] === "}") {
				pendingSpace = false;
				i++;
				continue;
			}
		}
		if (
			ch === "{" ||
			ch === "}" ||
			ch === ";" ||
			ch === "," ||
			ch === ">" ||
			ch === "~"
		) {
			pendingSpace = false;
			out.push(ch);
			i++;
			continue;
		}
		if (pendingSpace) {
			const prev = prevNonWs();
			if (prev && !"{};,>~:".includes(prev)) {
				out.push(" ");
			}
			pendingSpace = false;
		}
		out.push(ch);
		i++;
	}
	return out.join("").trim();
}

function readRawThemeParts(stylesDir: string): { key: string; raw: string } {
	const themePartsDir = path.join(stylesDir, "theme");
	if (fs.existsSync(themePartsDir)) {
		const files = fs
			.readdirSync(themePartsDir)
			.filter((f) => f.endsWith(".css"))
			.sort();
		const paths = files.map((f) => path.join(themePartsDir, f));
		const timelinePath = path.join(stylesDir, "measurement-timeline.css");
		if (fs.existsSync(timelinePath)) paths.push(timelinePath);
		const key = paths
			.map((p) => {
				const st = fs.statSync(p);
				return `${p}:${st.mtimeMs}:${st.size}`;
			})
			.join("|");
		const raw = paths.map((p) => fs.readFileSync(p, "utf-8")).join("\n");
		return { key, raw };
	}

	const paths = [path.join(stylesDir, "theme.css")];
	const timelinePath = path.join(stylesDir, "measurement-timeline.css");
	if (fs.existsSync(timelinePath)) paths.push(timelinePath);
	const key = paths
		.filter((p) => fs.existsSync(p))
		.map((p) => {
			const st = fs.statSync(p);
			return `${p}:${st.mtimeMs}:${st.size}`;
		})
		.join("|");
	const raw = paths
		.filter((p) => fs.existsSync(p))
		.map((p) => fs.readFileSync(p, "utf-8"))
		.join("\n");
	return { key, raw };
}

let cachedCss: { key: string; value: string; hash: string } | null = null;
const scriptCache = new Map<
	string,
	{ path: string; mtimeMs: number; size: number; value: string; hash: string }
>();

function readCachedBundle(filename: string): { value: string; hash: string } {
	let bundlePath = path.join(__dirname, "../../client", filename);
	if (!fs.existsSync(bundlePath)) {
		bundlePath = path.join(__dirname, "../../../dist/client", filename);
	}
	const st = fs.statSync(bundlePath);
	const cached = scriptCache.get(filename);
	if (
		cached &&
		cached.path === bundlePath &&
		cached.mtimeMs === st.mtimeMs &&
		cached.size === st.size
	) {
		return cached;
	}
	const value = fs.readFileSync(bundlePath, "utf-8");
	const hash = createHash("sha256").update(value).digest("hex").slice(0, 12);
	scriptCache.set(filename, {
		path: bundlePath,
		mtimeMs: st.mtimeMs,
		size: st.size,
		value,
		hash,
	});
	return { value, hash };
}

/** Read raw unminified theme CSS from source partials (used by source-inspection tests). */
export function rawThemeCSS(): string {
	const stylesDir = path.join(__dirname, "../../styles");
	const themePartsDir = path.join(stylesDir, "theme");
	if (fs.existsSync(themePartsDir)) {
		return fs
			.readdirSync(themePartsDir)
			.filter((f) => f.endsWith(".css"))
			.sort()
			.map((f) => fs.readFileSync(path.join(themePartsDir, f), "utf-8"))
			.join("\n");
	}
	return fs.readFileSync(path.join(stylesDir, "theme.css"), "utf-8");
}

function getCssEntry(): { value: string; hash: string } {
	const stylesDir = path.join(__dirname, "../../styles");
	const { key, raw } = readRawThemeParts(stylesDir);
	if (cachedCss && cachedCss.key === key) return cachedCss;
	const value = minifyCss(raw);
	const hash = createHash("sha256").update(value).digest("hex").slice(0, 12);
	cachedCss = { key, value, hash };
	return cachedCss;
}

export function pageCSS(): string {
	return getCssEntry().value;
}

export function clientScript(): string {
	return readCachedBundle("app.bundle.js").value;
}

export function cmEditorScript(): string {
	return readCachedBundle("cm-editor.bundle.js").value;
}

export function assetVersion(asset: "styles" | "client" | "cm"): string {
	if (asset === "styles") return getCssEntry().hash;
	if (asset === "cm") return readCachedBundle("cm-editor.bundle.js").hash;
	return readCachedBundle("app.bundle.js").hash;
}
