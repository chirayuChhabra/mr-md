import { afterEach, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderLesson } from "mr-md/kit/testing";
import { buildProjectAsync } from "../../../src/compiler.js";
import marimoExtension, {
	extractMarimoCells,
	isMarimoCodeFence,
	MARIMO_SW_FILENAME,
	rewriteMarimoWorkerScript,
	validatePythonSyntax,
} from "../src/index.js";

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
	tmpDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tmpDirs.length > 0) {
		const dir = tmpDirs.pop();
		if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
	}
});

describe("@mr-md/marimo extension", () => {
	test("recognizes marimo code fences and extracts cells", () => {
		expect(isMarimoCodeFence("marimo")).toBe(true);
		expect(isMarimoCodeFence("python marimo code open")).toBe(true);
		expect(isMarimoCodeFence("py marimo")).toBe(true);
		expect(isMarimoCodeFence("python run")).toBe(false);
		expect(isMarimoCodeFence("js")).toBe(false);

		const cells = extractMarimoCells("x = 1\nprint(x)");
		expect(cells).toHaveLength(1);
		expect(cells[0]).toContain("x = 1");
		expect(validatePythonSyntax("x = 1 + 2")).toEqual([]);
		expect(validatePythonSyntax("def broken(:").length).toBeGreaterThan(0);
	});

	test("default export is a valid MrmdExtension factory", () => {
		const ext = marimoExtension({ assetBase: "https://cdn.example.com/marimo" });
		expect(ext.name).toBe("@mr-md/marimo");
		expect(ext.apiVersion).toBe(1);
		expect(ext.styles).toEqual(["./dist/styles/marimo.css"]);
		expect(ext.clientEntry).toBe("./dist/client.bundle.js");
	});

	test("builds inline marimo fences, .py embeds, <marimo> blocks, and emits service worker", async () => {
		const projectDir = makeTempDir("mrmd-marimo-ext-");
		const outDir = path.join(projectDir, "out");
		mkdirSync(projectDir, { recursive: true });

		mkdirSync(path.join(projectDir, "node_modules", "@mr-md"), {
			recursive: true,
		});
		symlinkSync(
			path.resolve("packages/marimo"),
			path.join(projectDir, "node_modules", "@mr-md", "marimo"),
			"junction",
		);

		writeFileSync(
			path.join(projectDir, "mrmd.config.json"),
			JSON.stringify(
				{
					title: "Marimo Ext Test",
					extensions: ["@mr-md/marimo"],
				},
				null,
				2,
			),
		);

		writeFileSync(
			path.join(projectDir, "wave.py"),
			"import marimo as mo\nfreq = mo.ui.slider(1, 10, value=3)\nfreq\n",
		);
		writeFileSync(
			path.join(projectDir, "wave.config.json"),
			JSON.stringify({ label: "Wave Explorer", code: true, open: true }),
		);

		writeFileSync(
			path.join(projectDir, "01-marimo.md"),
			[
				"# Marimo Lesson",
				"",
				"```python marimo code",
				"a = 42",
				"a",
				"```",
				"",
				"![Wave Lab](./wave.py)",
				"",
				'<marimo src="./wave.py" isolated height="300" />',
			].join("\n"),
		);

		await buildProjectAsync(projectDir, { outDir, isDev: true });

		const html = readFileSync(path.join(outDir, "01-marimo.html"), "utf-8");
		expect(html).toContain("bk-marimo-island");
		expect(html).toContain("<marimo-island");
		expect(html).toContain("Wave Explorer");
		expect(html).toContain("iframe class=\"bk-marimo-frame\"");
		expect(html).toContain('data-bk-theme-frame="true"');
		expect(html).toContain('name="bk-marimo-cdn-base"');
		expect(html).toContain(
			'rel="modulepreload" href="/__bk_marimo/npm/@marimo-team/islands@',
		);
		expect(html).not.toContain(
			'https://cdn.jsdelivr.net/npm/@marimo-team/islands@',
		);
		expect(html).toContain("assets/ext/mr-md-marimo/marimo.css");
		expect(html).toContain("assets/ext/mr-md-marimo/client.bundle.js");
		expect(existsSync(path.join(outDir, MARIMO_SW_FILENAME))).toBe(true);

		const indexHtml = readFileSync(path.join(outDir, "index.html"), "utf-8");
		expect(indexHtml).toContain('name="bk-marimo-prewarm"');
		expect(indexHtml).toContain('name="bk-marimo-cdn-base"');
	});

	test("rewrites worker script to guard snapshot worker boot and enable warm snapshots", () => {
		const sample =
			"const nu=tu();fu.send(`ready`,{});return this.pyodide=r,t.end(`ok`),r";
		const rewritten = rewriteMarimoWorkerScript(sample);
		expect(rewritten).toContain("__bkWorkerAccel");
		expect(rewritten).toContain(
			"const nu=self.name===`__bkSnap`?Promise.resolve():tu();",
		);
		expect(rewritten).toContain(
			"self.name!==`__bkSnap`&&fu.send(`ready`,{});",
		);
		expect(rewritten).toContain("warm-v");
	});

	test("registers dev server routes for service worker and asset proxy", async () => {
		const ext = marimoExtension();
		const routes = new Map<
			string,
			(req: Request) => Response | Promise<Response>
		>();
		ext.configureServer?.({
			projectRoot: process.cwd(),
			use(prefix, handler) {
				routes.set(prefix, handler);
			},
			onClose() {},
			hot: { send() {} },
		});

		expect(routes.has(`/${MARIMO_SW_FILENAME}`)).toBe(true);
		expect(routes.has("/__bk_marimo")).toBe(true);

		const swRes = await routes.get(`/${MARIMO_SW_FILENAME}`)!(
			new Request(`http://localhost:3000/${MARIMO_SW_FILENAME}`),
		);
		expect(swRes.status).toBe(200);
		expect(swRes.headers.get("Content-Type")).toContain("javascript");
		expect(await swRes.text()).toContain("fetch");
	});

	test("coexists cleanly with @mr-md/code-runner in the same extensions array", async () => {
		const projectDir = makeTempDir("mrmd-marimo-and-runner-");
		const outDir = path.join(projectDir, "out");
		mkdirSync(projectDir, { recursive: true });

		mkdirSync(path.join(projectDir, "node_modules", "@mr-md"), {
			recursive: true,
		});
		symlinkSync(
			path.resolve("packages/code-runner"),
			path.join(projectDir, "node_modules", "@mr-md", "code-runner"),
			"junction",
		);
		symlinkSync(
			path.resolve("packages/marimo"),
			path.join(projectDir, "node_modules", "@mr-md", "marimo"),
			"junction",
		);

		writeFileSync(
			path.join(projectDir, "mrmd.config.json"),
			JSON.stringify(
				{
					title: "Combined Extensions",
					extensions: [
						["@mr-md/code-runner", { remote: "wandbox" }],
						"@mr-md/marimo",
					],
				},
				null,
				2,
			),
		);

		writeFileSync(
			path.join(projectDir, "01-combined.md"),
			[
				"# Combined",
				"",
				"```js run",
				"console.log('runner');",
				"```",
				"",
				"```python marimo",
				"x = 7",
				"x",
				"```",
				"",
				"```python",
				"plain_static = True",
				"```",
			].join("\n"),
		);

		await buildProjectAsync(projectDir, { outDir });

		const html = readFileSync(path.join(outDir, "01-combined.html"), "utf-8");
		expect(html).toContain("bk-code-runner");
		expect(html).toContain("bk-marimo-island");
		expect(html).toContain("<marimo-island");
		expect(html).toContain("bk-code-block");
		expect(html).toContain("assets/ext/mr-md-code-runner/runner.css");
		expect(html).toContain("assets/ext/mr-md-marimo/marimo.css");
	});

	test("rejects .py paths that escape contentBase", async () => {
		const outerDir = makeTempDir("mrmd-marimo-outer-");
		const lessonDir = path.join(outerDir, "lesson");
		mkdirSync(lessonDir, { recursive: true });
		writeFileSync(path.join(outerDir, "secret.py"), "secret = 'nope'\n");

		await expect(
			renderLesson('# Escape\n\n<marimo src="../secret.py" />\n', {
				extensions: [marimoExtension()],
				projectRoot: lessonDir,
			}),
		).rejects.toThrow(/escapes lesson directory/);
	});
});
