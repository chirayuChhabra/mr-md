import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ENTRYPOINTS: Record<string, string> = {
	"mr-md": "dist/index.d.ts",
	"mr-md/kit": "dist/kit/index.d.ts",
	"mr-md/kit/client": "dist/kit/client.d.ts",
	"mr-md/kit/testing": "dist/kit/testing.d.ts",
	"mr-md/extensions": "dist/extensions/index.d.ts",
};

const ZERO_RUNTIME_BUNDLES = ["dist/kit/index.js", "dist/kit/client.js"];
const FORBIDDEN_RUNTIME_IMPORTS = [
	"node:",
	"dompurify",
	"isomorphic-dompurify",
	"shiki",
	"marked",
	"katex",
	"parse5",
	"zod",
	"@11ty/gray-matter",
];

const REPORT_PATH = path.resolve("api-surface.json");

function resolveDtsPath(fromFile: string, specifier: string): string | null {
	if (!specifier.startsWith(".")) return null;
	const base = path.resolve(path.dirname(fromFile), specifier);
	const stripped = base.replace(/\.(?:js|mjs|cjs|ts)$/i, "");
	for (const candidate of [
		`${stripped}.d.ts`,
		path.join(stripped, "index.d.ts"),
		base,
	]) {
		if (existsSync(candidate)) return candidate;
	}
	return null;
}

function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/\/\/[^\n]*/g, "");
}

function collectDtsExports(
	filePath: string,
	visited = new Set<string>(),
): Set<string> {
	const abs = path.resolve(filePath);
	const names = new Set<string>();
	if (visited.has(abs) || !existsSync(abs)) return names;
	visited.add(abs);

	const text = stripComments(readFileSync(abs, "utf8"));

	// Direct declarations: export [declare] (const|let|var|function|class|interface|type|enum) Name
	for (const m of text.matchAll(
		/\bexport\s+(?:declare\s+)?(?:abstract\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g,
	)) {
		names.add(m[1]);
	}

	// Named export lists: export [type] { A, type B as C } [from "..."]
	for (const m of text.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)) {
		for (const rawItem of m[1].split(",")) {
			const item = rawItem.trim().replace(/^type\s+/, "");
			if (!item) continue;
			const asParts = item.split(/\s+as\s+/);
			const exportedName = (asParts[1] ?? asParts[0]).trim();
			if (exportedName) names.add(exportedName);
		}
	}

	// Star re-exports: export * from "./foo.js"
	for (const m of text.matchAll(
		/\bexport\s+\*\s+from\s+["']([^"']+)["']/g,
	)) {
		const target = resolveDtsPath(abs, m[1]);
		if (target) {
			for (const name of collectDtsExports(target, visited)) {
				names.add(name);
			}
		}
	}

	return names;
}

function assertZeroRuntimeInvariants(): void {
	for (const rel of ZERO_RUNTIME_BUNDLES) {
		const abs = path.resolve(rel);
		if (!existsSync(abs)) {
			throw new Error(`Missing built kit bundle: ${rel}`);
		}
		const source = readFileSync(abs, "utf8");
		for (const m of source.matchAll(
			/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g,
		)) {
			const spec = m[1];
			if (
				FORBIDDEN_RUNTIME_IMPORTS.some(
					(bad) => spec === bad || spec.startsWith(bad),
				)
			) {
				throw new Error(
					`Zero-runtime violation: ${rel} imports "${spec}" at runtime.`,
				);
			}
		}
	}
}

function extractExports(): Record<string, string[]> {
	const surface: Record<string, string[]> = {};
	for (const [subpath, relFile] of Object.entries(ENTRYPOINTS)) {
		const abs = path.resolve(relFile);
		if (!existsSync(abs)) {
			throw new Error(
				`Missing declaration file "${relFile}". Run "bun build.ts" first.`,
			);
		}
		surface[subpath] = Array.from(collectDtsExports(abs)).sort();
	}
	return surface;
}

assertZeroRuntimeInvariants();

const update = process.argv.includes("--update");
const current = extractExports();
const serialized = `${JSON.stringify(current, null, 2)}\n`;

if (update) {
	writeFileSync(REPORT_PATH, serialized, "utf8");
	console.log(`Updated ${path.basename(REPORT_PATH)}`);
	process.exit(0);
}

if (!existsSync(REPORT_PATH)) {
	console.error(
		`Missing ${path.basename(REPORT_PATH)}. Run "bun run api:update" to generate it.`,
	);
	process.exit(1);
}

const baseline = JSON.parse(readFileSync(REPORT_PATH, "utf8")) as Record<
	string,
	string[]
>;
const diffs: string[] = [];

const allKeys = new Set([...Object.keys(baseline), ...Object.keys(current)]);
for (const key of Array.from(allKeys).sort()) {
	const prev = new Set(baseline[key] ?? []);
	const next = new Set(current[key] ?? []);
	for (const item of prev) {
		if (!next.has(item)) diffs.push(`- [${key}] removed export: ${item}`);
	}
	for (const item of next) {
		if (!prev.has(item)) diffs.push(`+ [${key}] added export: ${item}`);
	}
}

if (diffs.length > 0) {
	console.error("API surface drift detected:");
	for (const line of diffs) console.error(`  ${line}`);
	console.error('\nRun "bun run api:update" if this change is intentional.');
	process.exit(1);
}

console.log(
	`API surface verified (${Object.keys(current).length} entrypoints, zero-runtime bundles clean, zero drift).`,
);
