import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { logger } from "./logger.js";
import { getOriginalCwd } from "./utils.js";

const VALID_NPM_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

function sanitizeExtensionSlug(raw: string): string {
	const clean = raw
		.trim()
		.toLowerCase()
		.replace(/^@[^/]+\//, "")
		.replace(/[^a-z0-9-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	if (!clean) {
		throw new Error(`Invalid extension name: "${raw}"`);
	}
	return clean;
}

export interface ScaffoldExtensionResult {
	dir: string;
	packageName: string;
	blockName: string;
	files: string[];
}

export function scaffoldExtension(
	rawName: string,
	parentDir: string,
): ScaffoldExtensionResult {
	const trimmed = rawName.trim();
	if (!trimmed) {
		throw new Error("Extension name is required.");
	}
	const slug = sanitizeExtensionSlug(trimmed);
	const blockName = slug.replace(/^mr-md-ext-/, "") || "widget";
	const packageName = trimmed.startsWith("@")
		? trimmed.toLowerCase()
		: trimmed.startsWith("mr-md-ext-")
			? trimmed.toLowerCase()
			: `mr-md-ext-${slug}`;

	if (!VALID_NPM_NAME_RE.test(packageName)) {
		throw new Error(
			`Invalid package name "${packageName}". Use lowercase letters, numbers, hyphens, or a valid @scope/name.`,
		);
	}
	if (packageName.startsWith("@mr-md/")) {
		throw new Error(
			`Scope "@mr-md/" is reserved for first-party extensions. Choose another name (e.g. "${slug}").`,
		);
	}

	const targetDir = path.resolve(parentDir, slug);
	if (existsSync(targetDir)) {
		throw new Error(`Target directory already exists: ${targetDir}`);
	}

	const pkgLit = JSON.stringify(packageName);
	const blockLit = JSON.stringify(blockName);

	const files: Record<string, string> = {
		"package.json": `${JSON.stringify(
			{
				name: packageName,
				version: "0.1.0",
				type: "module",
				main: "./dist/index.js",
				types: "./dist/index.d.ts",
				exports: {
					".": {
						types: "./dist/index.d.ts",
						import: "./dist/index.js",
						default: "./dist/index.js",
					},
				},
				files: ["dist"],
				"mr-md": {
					extension: true,
				},
				scripts: {
					build:
						"bun build ./src/index.ts --outdir ./dist --target node --format esm --external mr-md && bun build ./src/client.ts --outdir ./dist --target browser --format esm --external mr-md/kit/client",
					typecheck: "bunx tsc --noEmit",
					test: "bun test",
				},
				peerDependencies: {
					"mr-md": ">=4.0.0-alpha.4",
				},
			},
			null,
			2,
		)}\n`,
		"tsconfig.json": `${JSON.stringify(
			{
				compilerOptions: {
					target: "ES2022",
					module: "NodeNext",
					moduleResolution: "NodeNext",
					rootDir: "./src",
					outDir: "./dist",
					declaration: true,
					strict: true,
					esModuleInterop: true,
					skipLibCheck: true,
				},
				include: ["src/**/*.ts", "test/**/*.ts"],
				exclude: ["node_modules", "dist"],
			},
			null,
			2,
		)}\n`,
		"src/index.ts": `import { defineBlock, defineExtension, escAttr, escHtml } from "mr-md/kit";

export default defineExtension({
	name: ${pkgLit},
	clientEntry: "./dist/client.js",
	blocks: {
		[${blockLit}]: defineBlock({
			island: { hydrate: "visible" },
			render(block, ctx) {
				const title = ctx.props.title ?? ${blockLit};
				const body = ctx.renderMarkdown(block.body);
				return {
					html: \`<section class="mrmd-ext-\${escAttr(${blockLit})}" data-title="\${escAttr(title)}"><h3>\${escHtml(title)}</h3>\${body}</section>\`,
					phone: \`<section class="mrmd-ext-\${escAttr(${blockLit})}-phone"><h3>\${escHtml(title)}</h3>\${body}</section>\`,
					text: title,
				};
			},
		}),
	},
});
`,
		"src/client.ts": `import { setupExtension, useMrmd } from "mr-md/kit/client";

setupExtension(${pkgLit}, {
	lifecycle: {
		mount(el, props) {
			const mrmd = useMrmd();
			el.dataset.mountedOn = mrmd.page.slug;
			if (typeof props.title === "string") {
				el.dataset.hydratedTitle = props.title;
			}
			return () => {
				delete el.dataset.mountedOn;
			};
		},
	},
});
`,
		"test/extension.test.ts": `import { describe, expect, test } from "bun:test";
import { renderLesson } from "mr-md/kit/testing";
import extension from "../src/index.js";

describe(${pkgLit}, () => {
	test("renders block for desktop, phone, and search", async () => {
		const result = await renderLesson(
			${JSON.stringify(`# Demo\n\n:::${blockName} title="Hello"\nInside body.\n:::\n`)},
			{ extensions: [extension] },
		);
		expect(result.html).toContain(${JSON.stringify(`data-mrmd-island="${blockName}"`)});
		expect(result.html).toContain("data-mrmd-props=");
		expect(result.phone).toContain(${JSON.stringify(`mrmd-ext-${blockName}-phone`)});
		expect(result.text).toContain("Hello");
		expect(result.diagnostics).toEqual([]);
	});
});
`,
		"playground/mrmd.config.json": `${JSON.stringify(
			{
				title: `${blockName} Playground`,
				extensions: [".."],
			},
			null,
			2,
		)}\n`,
		"playground/01-demo.md": `# ${blockName} Demo

:::${blockName} title="Interactive Block"
Edit **src/index.ts**, run \`bun run build\`, and preview with \`mr-md dev playground\`.
:::
`,
	};

	const written: string[] = [];
	for (const [relPath, content] of Object.entries(files)) {
		const fullPath = path.join(targetDir, relPath);
		mkdirSync(path.dirname(fullPath), { recursive: true });
		writeFileSync(fullPath, content, "utf8");
		written.push(fullPath);
	}

	return { dir: targetDir, packageName, blockName, files: written };
}

function isMrmdResolvableFrom(dir: string): boolean {
	try {
		createRequire(path.join(dir, "package.json")).resolve("mr-md/kit");
		return true;
	} catch {
		return false;
	}
}

export async function runExt(args: string[]): Promise<void> {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(
			"Usage: mr-md ext create <name> [parent-directory]\n\nScaffold a new mr-md extension with dual Node/Bun build output, island mount, test suite, and playground.",
		);
		process.exit(0);
	}
	const subcommand = args[0];
	if (subcommand !== "create") {
		logger.error("Usage: mr-md ext create <name> [parent-directory]");
		process.exit(1);
	}
	const positional = args.slice(1).filter((a) => !a.startsWith("-"));
	const name = positional[0];
	const parentDir = positional[1]
		? path.resolve(getOriginalCwd(), positional[1])
		: getOriginalCwd();
	if (!name) {
		logger.error("Usage: mr-md ext create <name> [parent-directory]");
		process.exit(1);
	}
	const result = scaffoldExtension(name, parentDir);
	const relDir = path.relative(getOriginalCwd(), result.dir) || result.dir;
	logger.info(`Created extension "${result.packageName}" in ${relDir}`);
	if (!isMrmdResolvableFrom(result.dir)) {
		logger.info(`Install:   cd ${relDir} && bun add -d mr-md`);
	}
	logger.info(`Build:     cd ${relDir} && bun run build`);
	logger.info(`Run tests: cd ${relDir} && bun test`);
	logger.info(`Preview:   mr-md dev ${path.join(relDir, "playground")}`);
}
