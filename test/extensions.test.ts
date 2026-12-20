import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildFileAsync, buildProjectAsync } from "../src/compiler.js";
import { defineExtension } from "../src/extensions/types.js";

describe("Modular Extension System", () => {
	let tempRoot: string;

	beforeAll(() => {
		tempRoot = mkdtempSync(path.join(tmpdir(), "mrmd-ext-test-"));
	});

	afterAll(() => {
		rmSync(tempRoot, { recursive: true, force: true });
	});

	test("auto-discovers npm extension package, renders custom blocks, slots, head, client assets, and buildEnd output", async () => {
		const projDir = path.join(tempRoot, "npm-ext-proj");
		const pkgDir = path.join(projDir, "node_modules", "mr-md-ext-demo");
		mkdirSync(pkgDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "package.json"),
			JSON.stringify({
				name: "test-course",
				dependencies: { "mr-md-ext-demo": "1.0.0" },
			}),
		);

		writeFileSync(
			path.join(pkgDir, "package.json"),
			JSON.stringify({
				name: "mr-md-ext-demo",
				version: "1.0.0",
				type: "module",
				main: "./index.js",
				"mr-md": { extension: true },
			}),
		);

		writeFileSync(
			path.join(pkgDir, "demo.css"),
			".demo-card { border: 1px solid red; }\n",
		);
		writeFileSync(
			path.join(pkgDir, "client.js"),
			`window.MrMarkdown?.registerExtension("demo-card", { mount(el, props) { el.dataset.mounted = props.title || "yes"; } });\n`,
		);

		writeFileSync(
			path.join(pkgDir, "index.js"),
			`import { writeFileSync } from "node:fs";
import path from "node:path";
export default {
  name: "mr-md-ext-demo",
  apiVersion: 1,
  styles: ["./demo.css"],
  clientEntry: "./client.js",
  blocks: {
    "demo-card": {
      render(block) {
        const propsJson = JSON.stringify(block.props || {});
        return {
          html: '<div class="demo-card" data-mrmd-ext="demo-card" data-mrmd-props=\\'' + propsJson + '\\'><strong>' + (block.props?.title || '') + '</strong><p>' + block.body + '</p></div>',
          head: '<meta name="demo-card-present" content="true">',
        };
      },
    },
  },
  slots: {
    topBar() {
      return '<span class="demo-badge">LMS Connected</span>';
    },
    lessonFooter({ lesson }) {
      return '<div class="demo-footer">End of ' + (lesson?.meta.title || '') + '</div>';
    },
  },
  transformHtml(html) {
    return html.replace("</body>", "<!-- ext-transformed --></body>");
  },
  buildEnd({ outDir, chapter }) {
    writeFileSync(
      path.join(outDir, "ext-manifest.json"),
      JSON.stringify({ lessons: chapter?.lessons.map((l) => l.meta.slug) ?? [] }),
    );
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "01-intro.md"),
			`---
title: Intro Lesson
---

# Welcome

<demo-card title="Tag Card">Hello from tag</demo-card>

:::demo-card title="Directive Card"
Hello from directive
:::

<unregistered-prose-tag>Preserved prose</unregistered-prose-tag>
`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);
		const lessonHtml = readFileSync(path.join(outDir, "01-intro.html"), "utf8");

		// Custom tag + directive blocks rendered
		expect(lessonHtml).toContain(
			"<strong>Tag Card</strong><p>Hello from tag</p>",
		);
		expect(lessonHtml).toContain(
			"<strong>Directive Card</strong><p>Hello from directive</p>",
		);

		// Unregistered non-HTML tag stays in the markdown pipeline (not swallowed as an empty extension block)
		expect(lessonHtml).toContain("Preserved prose");

		// Per-block head injected and deduplicated
		const headMetaMatches = lessonHtml.match(
			/<meta name="demo-card-present" content="true">/g,
		);
		expect(headMetaMatches?.length).toBe(1);

		// Slots injected
		expect(lessonHtml).toContain(
			'<span class="demo-badge">LMS Connected</span>',
		);
		expect(lessonHtml).toContain(
			'<div class="demo-footer">End of Intro Lesson</div>',
		);

		// Extension CSS + clientEntry emitted & linked
		expect(
			existsSync(path.join(outDir, "assets/ext/mr-md-ext-demo/demo.css")),
		).toBe(true);
		expect(
			existsSync(path.join(outDir, "assets/ext/mr-md-ext-demo/client.js")),
		).toBe(true);
		expect(lessonHtml).toContain('href="assets/ext/mr-md-ext-demo/demo.css"');
		expect(lessonHtml).toContain('src="assets/ext/mr-md-ext-demo/client.js"');

		// transformHtml + buildEnd ran
		expect(lessonHtml).toContain("<!-- ext-transformed -->");
		const manifest = JSON.parse(
			readFileSync(path.join(outDir, "ext-manifest.json"), "utf8"),
		);
		expect(manifest.lessons).toEqual(["01-intro"]);
	}, 20000);

	test("supports full layout, chapterLayout, and AST transforms via mrmd.config.json", async () => {
		const projDir = path.join(tempRoot, "layout-ext-proj");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "custom-theme.mjs"),
			`export default {
  name: "custom-theme",
  apiVersion: 1,
  transformLesson(lesson) {
    lesson.meta.title = lesson.meta.title + " [Extended]";
    return lesson;
  },
  transformChapter(chapter) {
    chapter.meta.title = chapter.meta.title + " [Course]";
    return chapter;
  },
  layout({ lesson, bodyHtml }) {
    return "<!DOCTYPE html><html><body><main class=\\"custom-shell\\"><h1>" + lesson.meta.title + "</h1>" + bodyHtml + "</main></body></html>";
  },
  chapterLayout({ chapter }) {
    return "<!DOCTYPE html><html><body><section class=\\"custom-chapter\\"><h1>" + chapter.meta.title + "</h1></section></body></html>";
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({
				extensions: ["./custom-theme.mjs"],
			}),
		);

		writeFileSync(
			path.join(projDir, "01-start.md"),
			`---
title: Getting Started
---

Hello world!
`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);
		const lessonHtml = readFileSync(path.join(outDir, "01-start.html"), "utf8");
		const indexHtml = readFileSync(indexPath, "utf8");

		expect(lessonHtml).toContain('<main class="custom-shell">');
		expect(lessonHtml).toContain("<h1>Getting Started [Extended]</h1>");
		expect(lessonHtml).toContain("Hello world!");
		expect(indexHtml).toContain('<section class="custom-chapter">');
		expect(indexHtml).toContain("[Course]</h1>");
	}, 20000);

	test("buildFileAsync supports standalone single-file builds with inlined extension styles and scripts", async () => {
		const projDir = path.join(tempRoot, "single-file-ext");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(path.join(projDir, "widget.css"), ".sf-widget { color: teal; }\n");
		writeFileSync(
			path.join(projDir, "widget-client.ts"),
			`const badge: string = "standalone-ok";
(window as unknown as Record<string, unknown>).__sfWidget = badge;
`,
		);
		writeFileSync(
			path.join(projDir, "sf-ext.mjs"),
			`export default {
  name: "sf-ext",
  apiVersion: 1,
  styles: ["./widget.css"],
  clientEntry: "./widget-client.ts",
  blocks: {
    "sf-widget": {
      render(block) {
        return { html: '<div class="sf-widget">' + block.body + '</div>' };
      },
    },
  },
};
`,
		);
		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./sf-ext.mjs"] }),
		);
		const mdPath = path.join(projDir, "solo.md");
		writeFileSync(
			mdPath,
			`---
title: Solo Lesson
---

<sf-widget>Standalone content</sf-widget>
`,
		);

		const { outPath } = await buildFileAsync(mdPath);
		const html = readFileSync(outPath, "utf8");
		expect(html).toContain('<div class="sf-widget">Standalone content</div>');
		expect(html).toContain(".sf-widget { color: teal; }");
		expect(html).toContain("standalone-ok");
		expect(
			existsSync(path.join(path.dirname(outPath), "assets/ext")),
		).toBe(false);
	}, 20000);

	test("rejects mismatched apiVersion, missing assets, and invalid extension exports", async () => {
		const errProj = path.join(tempRoot, "error-cases");
		mkdirSync(errProj, { recursive: true });
		writeFileSync(
			path.join(errProj, "01-a.md"),
			`---
title: A
---

Hi
`,
		);

		// 1. API version mismatch
		writeFileSync(
			path.join(errProj, "bad-ver.mjs"),
			`export default { name: "bad-ver", apiVersion: 99 };`,
		);
		writeFileSync(
			path.join(errProj, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./bad-ver.mjs"] }),
		);
		await expect(buildProjectAsync(errProj)).rejects.toThrow(/API v99/);

		// 2. Missing style file
		writeFileSync(
			path.join(errProj, "missing-style.mjs"),
			`export default { name: "missing-style", apiVersion: 1, styles: ["./nope.css"] };`,
		);
		writeFileSync(
			path.join(errProj, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./missing-style.mjs"] }),
		);
		await expect(buildProjectAsync(errProj)).rejects.toThrow(/style not found/);

		// 3. Invalid export
		writeFileSync(
			path.join(errProj, "bad-export.mjs"),
			`export default 42;`,
		);
		writeFileSync(
			path.join(errProj, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./bad-export.mjs"] }),
		);
		await expect(buildProjectAsync(errProj)).rejects.toThrow(
			/must default-export an MrmdExtension/,
		);
	}, 20000);

	test("dev server mounts configureServer HTTP routes", async () => {
		const devProj = path.join(tempRoot, "dev-server-ext");
		mkdirSync(devProj, { recursive: true });
		writeFileSync(
			path.join(devProj, "srv-ext.mjs"),
			`export default {
  name: "srv-ext",
  apiVersion: 1,
  configureServer(server) {
    server.use("_ext/ping", () => Response.json({ ok: true, root: server.projectRoot }));
  },
};
`,
		);
		writeFileSync(
			path.join(devProj, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./srv-ext.mjs"] }),
		);
		writeFileSync(
			path.join(devProj, "01-home.md"),
			`---
title: Home
---

Hello dev server
`,
		);

		const cliPath = path.resolve(import.meta.dir, "..", "dist", "cli.js");
		const port = 4391;
		const proc = spawn(process.execPath, [cliPath, "dev", devProj], {
			cwd: devProj,
			env: { ...process.env, PORT: String(port) },
			stdio: ["ignore", "pipe", "pipe"],
		});

		try {
			let ready = false;
			const deadline = Date.now() + 10000;
			while (Date.now() < deadline) {
				try {
					const res = await fetch(`http://localhost:${port}/_ext/ping`);
					if (res.ok) {
						const body = (await res.json()) as { ok: boolean };
						expect(body.ok).toBe(true);
						ready = true;
						break;
					}
				} catch {
					// Server still starting
				}
				await new Promise((r) => setTimeout(r, 150));
			}
			expect(ready).toBe(true);
		} finally {
			proc.kill("SIGTERM");
			await new Promise<void>((resolve) => {
				proc.once("exit", () => resolve());
				setTimeout(resolve, 2000);
			}, 20000);
		}
	}, 20000);

	test("defineExtension sets apiVersion 1", () => {
		const ext = defineExtension({ name: "my-ext" });
		expect(ext.apiVersion).toBe(1);
		expect(ext.name).toBe("my-ext");
	});

	test("handles multi-paragraph tags/directives, unregistered directives, attributes, slot/block contexts, phone-app transformHtml, and style filename collisions", async () => {
		const projDir = path.join(tempRoot, "edge-cases-proj");
		mkdirSync(path.join(projDir, "a"), { recursive: true });
		mkdirSync(path.join(projDir, "b"), { recursive: true });

		writeFileSync(path.join(projDir, "a/panel.css"), ".a-panel { color: red; }\n");
		writeFileSync(path.join(projDir, "b/panel.css"), ".b-panel { color: blue; }\n");

		writeFileSync(
			path.join(projDir, "edge-ext.mjs"),
			`export default {
  name: "edge-ext",
  apiVersion: 1,
  styles: ["./a/panel.css", "./b/panel.css"],
  blocks: {
    "edge-box": {
      render(block, ctx) {
        return {
          html: '<div class="edge-box" data-lesson="' + (ctx.lesson?.meta.slug || '') + '" data-empty="' + (block.props.empty ?? '') + '" data-count="' + (block.props.count ?? '') + '">' + ctx.renderMarkdown(block.body) + '</div>',
        };
      },
    },
  },
  slots: {
    topBar({ lesson, chapter }) {
      return '<span class="slot-ctx" data-lesson="' + (lesson?.meta.slug || '') + '" data-chapter="' + (chapter?.meta.slug || '') + '"></span>';
    },
  },
  transformHtml(html) {
    return html.replace("</article>", '<div class="html-hook">hooked</div></article>');
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./edge-ext.mjs"] }),
		);

		writeFileSync(
			path.join(projDir, "01-edge.md"),
			`---
title: Edge Lesson
---

<edge-box empty="" count=5>

First tag paragraph

Second tag paragraph

</edge-box>

:::edge-box count=9

First dir paragraph

Second dir paragraph

:::

:::unregistered-dir
Keep this directive text
:::
`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);
		const lessonHtml = readFileSync(path.join(outDir, "01-edge.html"), "utf8");
		const indexHtml = readFileSync(indexPath, "utf8");
		const phoneApp = JSON.parse(
			readFileSync(path.join(outDir, "assets/phone-app.json"), "utf8"),
		) as { routes: Record<string, { main: string }> };

		// Multi-paragraph tag and directive both rendered with lesson context and accurate attributes
		expect(lessonHtml).toContain(
			'data-lesson="01-edge" data-empty="" data-count="5"',
		);
		expect(lessonHtml).toContain("<p>First tag paragraph</p>");
		expect(lessonHtml).toContain("<p>Second tag paragraph</p>");
		expect(lessonHtml).toContain('data-count="9"');
		expect(lessonHtml).toContain("<p>First dir paragraph</p>");
		expect(lessonHtml).toContain("<p>Second dir paragraph</p>");

		// Unregistered directive remains markdown prose
		expect(lessonHtml).toContain("Keep this directive text");

		// Slot contexts populated for both lesson and chapter
		expect(lessonHtml).toContain(
			'<span class="slot-ctx" data-lesson="01-edge" data-chapter=""></span>',
		);
		expect(indexHtml).toContain(
			'<span class="slot-ctx" data-lesson="" data-chapter="index"></span>',
		);

		// Disambiguated duplicate style filenames
		expect(
			existsSync(path.join(outDir, "assets/ext/edge-ext/panel.css")),
		).toBe(true);
		expect(
			existsSync(path.join(outDir, "assets/ext/edge-ext/1-panel.css")),
		).toBe(true);
		expect(lessonHtml).toContain('href="assets/ext/edge-ext/panel.css"');
		expect(lessonHtml).toContain('href="assets/ext/edge-ext/1-panel.css"');

		// transformHtml applied to phone-app.json routes
		expect(phoneApp.routes["01-edge.html"]?.main).toContain(
			'<div class="html-hook">hooked</div>',
		);
	}, 20000);

	test("standalone build escapes </script> and </style> and wrapped layout emits bk-engine-navigation meta", async () => {
		const projDir = path.join(tempRoot, "escape-and-meta");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "tricky.css"),
			'.x::after { content: "</style>"; }\n',
		);
		writeFileSync(
			path.join(projDir, "tricky.js"),
			`window.__trickyTag = "</script>";\n`,
		);
		writeFileSync(
			path.join(projDir, "wrap-ext.mjs"),
			`export default {
  name: "wrap-ext",
  apiVersion: 1,
  styles: ["./tricky.css"],
  clientEntry: "./tricky.js",
  layout({ defaultRender }) {
    return defaultRender().replace("</body>", '<footer class="wrapped">ok</footer></body>');
  },
};
`,
		);
		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./wrap-ext.mjs"] }),
		);
		const mdPath = path.join(projDir, "page.md");
		writeFileSync(
			mdPath,
			`---
title: Standalone Page
---

Body copy
`,
		);

		const { outPath } = await buildFileAsync(mdPath);
		const html = readFileSync(outPath, "utf8");
		expect(html).toContain('<meta name="bk-engine-navigation" content="document">');
		expect(html).toContain('<\\/style>');
		expect(html).toContain('<\\/script>');
		expect(html).toContain('<footer class="wrapped">ok</footer>');
	}, 20000);

	test("dev server busts local extension cache and runs configureServer cleanup on rebuild", async () => {
		const devProj = path.join(tempRoot, "dev-hot-ext");
		mkdirSync(devProj, { recursive: true });
		const extPath = path.join(devProj, "hot-ext.mjs");
		const cleanupMarker = path.join(devProj, "cleanup-count.txt");
		writeFileSync(cleanupMarker, "0");

		const writeExt = (version: string) =>
			writeFileSync(
				extPath,
				`import { readFileSync, writeFileSync } from "node:fs";
export default {
  name: "hot-ext",
  apiVersion: 1,
  configureServer(server) {
    server.use("_ext/ver", () => Response.json({ version: "${version}" }));
    return () => {
      const prev = Number(readFileSync(${JSON.stringify(cleanupMarker)}, "utf8"));
      writeFileSync(${JSON.stringify(cleanupMarker)}, String(prev + 1));
    };
  },
};
`,
			);

		writeExt("v1");
		writeFileSync(
			path.join(devProj, "mrmd.config.json"),
			JSON.stringify({ extensions: ["./hot-ext.mjs"] }),
		);
		writeFileSync(
			path.join(devProj, "01-home.md"),
			`---
title: Home
---

Hello
`,
		);

		const cliPath = path.resolve(import.meta.dir, "..", "dist", "cli.js");
		const port = 4392;
		const proc = spawn(process.execPath, [cliPath, "dev", devProj], {
			cwd: devProj,
			env: { ...process.env, PORT: String(port) },
			stdio: ["ignore", "pipe", "pipe"],
		});

		try {
			const waitForVersion = async (expected: string) => {
				const deadline = Date.now() + 10000;
				while (Date.now() < deadline) {
					try {
						const res = await fetch(`http://localhost:${port}/_ext/ver`);
						if (res.ok) {
							const body = (await res.json()) as { version: string };
							if (body.version === expected) return true;
						}
					} catch {
						// Server starting or rebuilding
					}
					await new Promise((r) => setTimeout(r, 150));
				}
				return false;
			};

			expect(await waitForVersion("v1")).toBe(true);
			writeExt("v2");
			expect(await waitForVersion("v2")).toBe(true);
			expect(Number(readFileSync(cleanupMarker, "utf8"))).toBeGreaterThanOrEqual(
				1,
			);
		} finally {
			proc.kill("SIGTERM");
			await new Promise<void>((resolve) => {
				proc.once("exit", () => resolve());
				setTimeout(resolve, 2000);
			});
		}
	}, 25000);
});
