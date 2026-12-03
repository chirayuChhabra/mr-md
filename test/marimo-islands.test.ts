import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "path";
import { parseLesson } from "../src/parser/mdx.js";
import { render } from "../src/renderer/index.js";
import {
	extractMarimoCells,
	hashMarimoCells,
	initHighlighter,
	preloadLanguagesFromMarkdown,
	renderMarimoCellsHtml,
} from "../src/renderer/markdown/index.js";
import { phoneRouteFromHtml } from "../src/renderer/phone-app.js";

describe("Marimo Islands", () => {
	let testDir: string;

	beforeEach(async () => {
		testDir = await mkdtemp(path.join(tmpdir(), "mr-md-marimo-"));
		await initHighlighter();
	});

	afterEach(async () => {
		await rm(testDir, { recursive: true, force: true }).catch(() => {});
	});

	test("renders python marimo fence as a shared reactive marimo-island", () => {
		const md = [
			"# Marimo Test",
			"",
			'```python marimo title="Slider cell"',
			"import marimo as mo",
			's = mo.ui.slider(1, 5, label="N")',
			"s",
			"```",
		].join("\n");

		const lesson = parseLesson(md, { contentBase: testDir });
		const html = render(lesson, { strict: true });

		expect(html).toContain('class="bk-marimo-island bk-marimo-island--framed"');
		expect(html).toContain('<span class="bk-marimo-title">Slider cell</span>');
		expect(html).toContain(
			'<marimo-island data-app-id="main" data-reactive="true">',
		);
		expect(html).toContain("<marimo-cell-output>");
		expect(html).toContain("<marimo-cell-code hidden");
		expect(html).toContain(encodeURIComponent("import marimo as mo"));
		expect(html).not.toContain('class="bk-marimo-source"');
	});

	test("renders bare python marimo fence inline without card chrome", () => {
		const md = ["```python marimo", 'mo.md("Hello")', "```"].join("\n");
		const lesson = parseLesson(md, { contentBase: testDir });
		const html = render(lesson, { strict: true });

		expect(html).toContain('class="bk-marimo-island"');
		expect(html).not.toContain(
			'class="bk-marimo-island bk-marimo-island--framed"',
		);
		expect(html).not.toContain('class="bk-marimo-header"');
	});

	test("supports marimo language alias and collapsible Python source", async () => {
		const md = ["```marimo code open", "x = 42", "x", "```"].join("\n");

		await preloadLanguagesFromMarkdown(md);
		const lesson = parseLesson(md, { contentBase: testDir });
		const html = render(lesson, { strict: true });

		expect(html).toContain(
			'<marimo-island data-app-id="main" data-reactive="true">',
		);
		expect(html).toContain('class="bk-marimo-code-toggle"');
		expect(html).toContain('aria-expanded="true"');
		expect(html).toContain('class="bk-marimo-source"');
		expect(html).toContain('data-marimo-view="full"');
		expect(html).not.toContain('class="bk-marimo-source" data-marimo-view="full" hidden');
		expect(html).toContain('class="bk-marimo-copy-btn"');
		expect(html).toContain('class="shiki mr-md"');
	});

	test("unifies non-colliding .py files with inline cells into one shared host runtime", () => {
		const notebookPy = [
			"import marimo",
			"app = marimo.App()",
			"",
			"@app.cell",
			"def _():",
			"    import marimo as mo",
			"    x = mo.ui.slider(1, 5)",
			"    x",
			"    return (x,)",
			"",
			"@app.cell",
			"def _(mo, x):",
			'    mo.md(f"Val: {x.value}")',
			"    return",
			"",
			'if __name__ == "__main__":',
			"    app.run()",
		].join("\n");

		fs.writeFileSync(path.join(testDir, "nb.py"), notebookPy);
		fs.writeFileSync(
			path.join(testDir, "nb.config.json"),
			JSON.stringify({ code: true, label: "Notebook Lab", height: 320 }),
		);

		const md = [
			"```python marimo",
			"import marimo as mo",
			"y = 10",
			"```",
			"",
			"![Ignored](./nb.py)",
		].join("\n");
		const lesson = parseLesson(md, { contentBase: testDir });
		expect(lesson.blocks.some((b) => b.type === "marimo")).toBe(true);

		const html = render(lesson, { strict: true, contentBase: testDir });
		expect(html).toContain('data-bk-src="./nb.py"');
		expect(html).toContain('data-marimo-mode="unified"');
		expect(html).not.toContain('<iframe class="bk-marimo-frame"');
		expect(html).toContain('<span class="bk-marimo-title">Notebook Lab</span>');
		expect(html).toContain('class="bk-marimo-source"');
		expect(html).toContain('data-marimo-view="cells"');
		expect(html).toContain('class="bk-marimo-source-file">nb.py</span>');
		expect(html).toContain('data-marimo-view-target="cells"');
		expect(html).toContain('data-marimo-view-target="full"');
		expect(html).toContain('class="bk-marimo-cell-index">Cell 1</span>');
		expect(html).toContain('class="bk-marimo-cell-index">Cell 2</span>');
		expect(html).toContain('class="bk-marimo-io bk-marimo-io--out"');
		expect(html).toContain('class="bk-marimo-io bk-marimo-io--in"');
		expect(html).toContain('class="bk-marimo-cell-copy"');
		expect(html).toContain('aria-expanded="false"');
		expect(html).not.toContain(encodeURIComponent("return (x,)"));
		// Duplicate `import marimo as mo` is stripped from the merged .py cell.
		const importMatches = html.match(
			new RegExp(encodeURIComponent("import marimo as mo"), "g"),
		);
		expect(importMatches?.length).toBe(1);
	});

	test("isolates embedded .py files when isolated=true or when top-level names collide", () => {
		fs.writeFileSync(
			path.join(testDir, "first.py"),
			["x = 1", "x"].join("\n"),
		);
		fs.writeFileSync(
			path.join(testDir, "second.py"),
			["x = 2", "x"].join("\n"),
		);
		fs.writeFileSync(
			path.join(testDir, "explicit.py"),
			["z = 3", "z"].join("\n"),
		);
		fs.writeFileSync(
			path.join(testDir, "explicit.config.json"),
			JSON.stringify({ isolated: true, height: 320 }),
		);

		const md = [
			"![First](./first.py)",
			"",
			"![Second](./second.py)",
			"",
			"![Explicit](./explicit.py)",
		].join("\n");
		const lesson = parseLesson(md, { contentBase: testDir });
		const html = render(lesson, { strict: true, contentBase: testDir });

		expect(html).toContain('data-marimo-mode="unified"');
		expect(html).toContain('data-marimo-mode="isolated"');
		expect(html).toContain('sandbox="allow-scripts"');
		expect(html).toContain("height:320px");
		expect(html).toContain("marimo-bk-theme");
		expect(html).toContain('rel="preconnect" href="https://cdn.jsdelivr.net"');
		expect(html).toContain('rel="preconnect" href="https://wasm.marimo.app"');
		expect(html).toContain('rel="modulepreload"');
		expect(html).toContain('rel="preload" as="style"');
		expect(html.match(/ srcdoc="/g)?.length).toBe(1);
		expect(html.match(/ data-bk-marimo-srcdoc="/g)?.length).toBe(1);

		const single = renderMarimoCellsHtml(extractMarimoCells("x = 1\nx"), {
			isolated: true,
			frameId: "f0",
		});
		expect(single).not.toContain("MutationObserver");
		expect(hashMarimoCells(["x = 1"])).not.toBe(hashMarimoCells(["x = 2"]));
	});

	test("throws in strict mode when embedded .py file is missing", () => {
		const md = "![Missing](./does-not-exist.py)";
		const lesson = parseLesson(md, { contentBase: testDir });
		expect(() =>
			render(lesson, { strict: true, contentBase: testDir }),
		).toThrow(/Missing TEXT content/);
	});

	test("supports isolated and height flags on inline fences and auto-isolates colliding inline cells", () => {
		const md = [
			'```python marimo title="First"',
			"shared_var = 1",
			"shared_var",
			"```",
			"",
			'```python marimo title="Colliding"',
			"shared_var = 2",
			"shared_var",
			"```",
			"",
			'```python marimo isolated height=180 title="Explicit Isolated"',
			"other_var = 3",
			"other_var",
			"```",
		].join("\n");

		const lesson = parseLesson(md, { contentBase: testDir });
		const html = render(lesson, { strict: true, contentBase: testDir });

		expect(html).not.toContain("data-bk-marimo-slot");
		expect(html).toContain('data-bk-marimo-frame="marimo-inline-1"');
		expect(html).toContain('data-bk-marimo-frame="marimo-inline-2"');
		expect(html).toContain("height:180px");
		expect(html.match(/ srcdoc="/g)?.length).toBe(1);
		expect(html.match(/ data-bk-marimo-srcdoc="/g)?.length).toBe(1);
	});

	test("replaces isolated marimo iframes (including lazy frames) with phone notice in phone routes", () => {
		fs.writeFileSync(path.join(testDir, "a.py"), "x = 1\nx\n");
		fs.writeFileSync(
			path.join(testDir, "a.config.json"),
			JSON.stringify({ isolated: true, code: true, label: "Lab A" }),
		);
		fs.writeFileSync(path.join(testDir, "b.py"), "y = 2\ny\n");
		fs.writeFileSync(
			path.join(testDir, "b.config.json"),
			JSON.stringify({ isolated: true, label: "Lab B" }),
		);

		const md = ["![A](./a.py)", "", "![B](./b.py)"].join("\n");
		const lesson = parseLesson(md, { contentBase: testDir });
		const html = render(lesson, { strict: true, contentBase: testDir });
		const route = phoneRouteFromHtml(html, "Marimo Phone", false);

		expect(route.main).not.toContain("<iframe");
		expect(route.main).not.toContain("data-bk-marimo-srcdoc");
		expect(route.main).toContain("bk-phone-sim-notice");
		expect(route.main).toContain("Lab A");
		expect(route.main).toContain("bk-marimo-source");
	});
});
