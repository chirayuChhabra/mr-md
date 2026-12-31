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
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, autoDiscoverExtensions: true }),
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
  permissions: ["rawHtml"],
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" },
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./sf-ext.mjs"] }),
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./bad-ver.mjs"] }),
		);
		await expect(buildProjectAsync(errProj)).rejects.toThrow(/API v99/);

		// 2. Missing style file
		writeFileSync(
			path.join(errProj, "missing-style.mjs"),
			`export default { name: "missing-style", apiVersion: 1, styles: ["./nope.css"] };`,
		);
		writeFileSync(
			path.join(errProj, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./missing-style.mjs"] }),
		);
		await expect(buildProjectAsync(errProj)).rejects.toThrow(/style not found/);

		// 3. Invalid export
		writeFileSync(
			path.join(errProj, "bad-export.mjs"),
			`export default 42;`,
		);
		writeFileSync(
			path.join(errProj, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./bad-export.mjs"] }),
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./srv-ext.mjs"] }),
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./edge-ext.mjs"] }),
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./wrap-ext.mjs"] }),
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
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./hot-ext.mjs"] }),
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

	test("supports beforeParse and markdown hooks for code fences, chaining, inline syntax, and math", async () => {
		const projDir = path.join(tempRoot, "pipeline-hooks-proj");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "ext-marimo.js"),
			`export default {
  name: "marimo-ext",
  apiVersion: 1,
  async beforeParse(source) {
    return source.replaceAll("{{GREETING}}", "Hello from beforeParse");
  },
  markdown() {
    return {
      renderer: {
        code(token) {
          if (token.lang === "python marimo") {
            return '<div class="marimo-cell" data-mrmd-ext="marimo">' + token.text.trim() + '</div>';
          }
          return false;
        },
      },
    };
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "ext-wiki.js"),
			`export default {
  name: "wiki-ext",
  apiVersion: 1,
  markdown() {
    return {
      extensions: [{
        name: "wikiLink",
        level: "inline",
        start(src) { return src.indexOf("[["); },
        tokenizer(src) {
          const match = /^\\[\\[([^\\]]+)\\]\\]/.exec(src);
          if (!match) return undefined;
          return { type: "wikiLink", raw: match[0], label: match[1].trim() };
        },
        renderer(token) {
          return '<a class="wiki-link" href="#' + token.label.toLowerCase() + '">' + token.label + '</a>';
        },
      }],
    };
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" },
				title: "Hooks Course",
				extensions: ["./ext-marimo.js", "./ext-wiki.js"],
			}),
		);

		writeFileSync(
			path.join(projDir, "01-hooks.md"),
			`---
title: Hooks Demo
---

{{GREETING}} with [[Graphs]] and math $x^2$.

\`\`\`python marimo
import marimo as mo
mo.md("hi")
\`\`\`

\`\`\`js
const regular = 1;
\`\`\`

- Nested fence:
  \`\`\`python marimo
  mo.md("nested")
  \`\`\`
`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);
		const html = readFileSync(path.join(outDir, "01-hooks.html"), "utf8");

		// Stage 1: beforeParse ran
		expect(html).toContain("Hello from beforeParse");
		expect(html).not.toContain("{{GREETING}}");

		// Stage 2: marimo code fence intercepted (top-level AND nested inside list)
		expect(html).toContain(
			'<div class="marimo-cell" data-mrmd-ext="marimo">import marimo as mo',
		);
		expect(html).toContain('mo.md("nested")</div>');

		// Fallback via `return false` preserves Mr. Markdown's default Shiki code block
		expect(html).toContain("bk-code-block");
		expect(html).toContain("shiki");
		expect(html).toContain("regular");

		// Stage 2: second extension's custom inline tokenizer ran alongside KaTeX
		expect(html).toContain('<a class="wiki-link" href="#graphs">Graphs</a>');
		expect(html).toContain("katex");

		// Also verify buildFileAsync runs beforeParse + markdown hooks
		const soloPath = path.join(projDir, "solo.md");
		writeFileSync(soloPath, "---\ntitle: Solo\n---\n\n{{GREETING}}\n\n```python marimo\nprint(1)\n```\n");
		const soloRes = await buildFileAsync(soloPath);
		const soloHtml = readFileSync(soloRes.outPath, "utf8");
		expect(soloHtml).toContain("Hello from beforeParse");
		expect(soloHtml).toContain('<div class="marimo-cell" data-mrmd-ext="marimo">print(1)</div>');
	});

	test("chains competing markdown code renderers, caches markdown() per options, and passes extensionRegistry to transformChapter", async () => {
		const projDir = path.join(tempRoot, "chain-and-cache-proj");
		mkdirSync(projDir, { recursive: true });

		let sqlFactoryCalls = 0;
		let chapterSawRegistry = false;

		const extA = defineExtension({
			name: "fence-a",
			markdown() {
				return {
					renderer: {
						code(token) {
							if (token.lang === "python marimo") {
								return `<div class="ext-a">${token.text.trim()}</div>`;
							}
							return false;
						},
					},
				};
			},
		});

		const extB = defineExtension({
			name: "fence-b",
			markdown() {
				sqlFactoryCalls++;
				return {
					renderer: {
						code(token) {
							if (token.lang === "sql live") {
								return `<div class="ext-b">${token.text.trim()}</div>`;
							}
							return false;
						},
					},
				};
			},
		});

		const chapterExt = defineExtension({
			name: "chapter-inspector",
			transformChapter(chapter, { options }) {
				chapterSawRegistry = Boolean(options.extensionRegistry);
				return chapter;
			},
		});

		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { defaultExtensions } = await import("../src/stdlib/index.js");
		const registry = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of [...defaultExtensions]) {
			registry.register(ext, undefined, { builtin: true });
		}
		for (const ext of [extA, extB, chapterExt]) {
			registry.register(ext);
		}

		writeFileSync(
			path.join(projDir, "01-chain.md"),
			`---
title: Chain Test
---

\`\`\`python marimo
a = 1
\`\`\`

<div class="callout-wrap"></div>

\`\`\`sql live
SELECT 1;
\`\`\`

\`\`\`rust
fn main() {}
\`\`\`
`,
		);

		const indexPath = await buildProjectAsync(projDir, {
			extensionRegistry: registry,
		});
		const html = readFileSync(
			path.join(path.dirname(indexPath), "01-chain.html"),
			"utf8",
		);

		expect(chapterSawRegistry).toBe(true);
		expect(html).toContain('<div class="ext-a">a = 1</div>');
		expect(html).toContain('<div class="ext-b">SELECT 1;</div>');
		expect(html).toContain("bk-code-block");
		expect(html).toContain("shiki");
		// Calling mdToHtml twice with the same options hits WeakMap cache
		const { mdToHtml } = await import("../src/renderer/markdown/sanitize.js");
		const sharedOpts = { extensionRegistry: registry };
		const beforeCalls = sqlFactoryCalls;
		mdToHtml("```sql live\nSELECT 2;\n```", sharedOpts);
		mdToHtml("```sql live\nSELECT 3;\n```", sharedOpts);
		expect(sqlFactoryCalls - beforeCalls).toBe(1);
	});

	test("confines extension assets to baseDir, disambiguates colliding IDs, and sanitizes dot names", async () => {
		const { emitExtensionAssets } = await import(
			"../src/extensions/assets.js"
		);
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const sandbox = path.join(tempRoot, "asset-security");
		const extDir = path.join(sandbox, "ext");
		const outsideDir = path.join(sandbox, "outside");
		mkdirSync(extDir, { recursive: true });
		mkdirSync(outsideDir, { recursive: true });
		writeFileSync(path.join(outsideDir, "secret.css"), "body{color:red}");
		writeFileSync(path.join(extDir, "safe.css"), "body{color:green}");
		const { symlinkSync } = await import("node:fs");
		symlinkSync(
			path.join(outsideDir, "secret.css"),
			path.join(extDir, "link.css"),
		);

		const traversalReg = new ExtensionRegistry({ mode: "trusted" });
		traversalReg.register(
			defineExtension({ name: "trav-ext", styles: ["../outside/secret.css"] }),
			extDir,
		);
		await expect(
			emitExtensionAssets(traversalReg, path.join(sandbox, "out-1")),
		).rejects.toThrow(/escapes extension directory/);

		const symlinkReg = new ExtensionRegistry({ mode: "trusted" });
		symlinkReg.register(
			defineExtension({ name: "sym-ext", styles: ["link.css"] }),
			extDir,
		);
		await expect(
			emitExtensionAssets(symlinkReg, path.join(sandbox, "out-2")),
		).rejects.toThrow(/escapes extension directory/);

		const dirReg = new ExtensionRegistry({ mode: "trusted" });
		dirReg.register(
			defineExtension({ name: "dir-ext", styles: ["."] }),
			extDir,
		);
		await expect(
			emitExtensionAssets(dirReg, path.join(sandbox, "out-3")),
		).rejects.toThrow(/escapes extension directory|must be a file/);

		const collideReg = new ExtensionRegistry({ mode: "trusted" });
		collideReg.register(
			defineExtension({ name: "my/ext", styles: ["safe.css"] }),
			extDir,
		);
		collideReg.register(
			defineExtension({ name: "my-ext", styles: ["safe.css"] }),
			extDir,
		);
		collideReg.register(
			defineExtension({ name: "..", styles: ["safe.css"] }),
			extDir,
		);
		const emitted = await emitExtensionAssets(
			collideReg,
			path.join(sandbox, "out-4"),
		);
		const hrefs = emitted.map((a) => a.href);
		expect(new Set(hrefs).size).toBe(3);
		expect(hrefs[2]).toStartWith("assets/ext/ext/");
	});

	test("rejects duplicate/empty extension names, attributes hook errors, and supports mdInline()", async () => {
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { loadExtensionRegistry } = await import(
			"../src/extensions/loader.js"
		);
		const { mdInline } = await import("../src/renderer/markdown/sanitize.js");

		const reg = new ExtensionRegistry({ mode: "trusted" });
		expect(() => reg.register(defineExtension({ name: "   " }))).toThrow(
			/non-empty/,
		);
		reg.register(defineExtension({ name: "dup-ext" }));
		expect(() => reg.register(defineExtension({ name: "dup-ext" }))).toThrow(
			/Duplicate extension name: "dup-ext"/,
		);

		const boomReg = new ExtensionRegistry({ mode: "trusted" });
		boomReg.register(
			defineExtension({
				name: "boom-ext",
				beforeParse() {
					throw new Error("bad parse");
				},
				slots: {
					head() {
						throw new Error("bad slot");
					},
				},
				transformHtml() {
					throw new Error("bad html");
				},
			}),
		);
		await expect(boomReg.beforeParse("hi", { options: {} })).rejects.toThrow(
			/Extension "boom-ext" failed in beforeParse: bad parse/,
		);
		expect(() => boomReg.renderSlot("head", { options: {} })).toThrow(
			/Extension "boom-ext" failed in slots\.head: bad slot/,
		);
		await expect(boomReg.transformHtml("<p></p>", { options: {} })).rejects.toThrow(
			/Extension "boom-ext" failed in transformHtml: bad html/,
		);

		// Dedupes equivalent local specifiers and passes settings to factory default exports
		const dedupDir = path.join(tempRoot, "dedup-factory");
		mkdirSync(dedupDir, { recursive: true });
		const factoryPath = path.join(dedupDir, "factory-ext.mjs");
		writeFileSync(
			factoryPath,
			`export default (settings = {}) => ({
  name: "factory-ext",
  apiVersion: 1,
  permissions: ["rawHtml"],
  setup({ settings: s }) {
    if (s.fail) throw new Error("setup boom");
  },
  slots: {
    head() { return '<meta name="factory-mode" content="' + (settings.mode || "none") + '">'; }
  }
});
`,
		);
		const loaded = await loadExtensionRegistry({
			projectRoot: dedupDir,
			config: {
				extensionSecurity: { mode: "trusted" },
				extensions: [["./factory-ext.mjs", { mode: "prod" }], factoryPath],
			},
		});
		expect(loaded.getLoaded().length).toBe(1);
		expect(loaded.renderSlot("head", { options: {} })).toContain(
			'content="prod"',
		);
		await expect(
			loadExtensionRegistry({
				projectRoot: dedupDir,
				config: { extensions: [["./factory-ext.mjs", { fail: true }]] },
			}),
		).rejects.toThrow(/Extension "factory-ext" failed in setup: setup boom/);

		// mdInline runs extension markdown() hooks
		const inlineReg = new ExtensionRegistry({ mode: "trusted" });
		inlineReg.register(
			defineExtension({
				name: "inline-tag",
				markdown() {
					return {
						extensions: [
							{
								name: "badge",
								level: "inline",
								start(src: string) {
									return src.indexOf("@");
								},
								tokenizer(src: string) {
									const match = /^@([a-z]+)/.exec(src);
									if (!match) return undefined;
									return { type: "badge", raw: match[0], label: match[1] };
								},
								renderer(token: { label?: string }) {
									return `<span class="badge">${token.label}</span>`;
								},
							},
						],
					};
				},
			}),
		);
		expect(
			mdInline("hello @new", { extensionRegistry: inlineReg }),
		).toBe('hello <span class="badge">new</span>');
	});

	test("handles > in attrs, nested tags/directives, ::: inside code fences, trailing text, and chapter beforeParse", async () => {
		const { parseLesson } = await import("../src/parser/mdx.js");
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { defaultExtensions } = await import("../src/stdlib/index.js");

		const reg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			reg.register(ext, undefined, { builtin: true });
		}
		reg.register(
			defineExtension({
				name: "syntax-ext",
				beforeParse(src) {
					return src.replaceAll("__CHAP_TOKEN__", "ExpandedFromBeforeParse");
				},
				transformLesson(lesson) {
					return {
						...lesson,
						meta: { ...lesson.meta, eyebrow: "TransformedLesson" },
					};
				},
				blocks: {
					box: {
						render(block) {
							const b = block as {
								props?: Record<string, string>;
								body?: string;
							};
							return {
								html: `<div class="box" data-expr="${b.props?.expr ?? ""}">${b.body ?? ""}</div>`,
							};
						},
					},
				},
			}),
		);

		const lesson = parseLesson(
			`---
title: Syntax Edge Cases
---

<box expr="a > b"><box expr="inner">Nested</box></box>

:::box expr="d1"
\`\`\`text
:::
\`\`\`

:::box expr="inner-dir"
Inner text
:::
:::
After directive
`,
			{ extensionRegistry: reg },
		);

		expect(lesson.blocks[0]).toMatchObject({
			type: "extension",
			name: "box",
			props: { expr: "a > b" },
			body: '<box expr="inner">Nested</box>',
		});
		expect(lesson.blocks[1]).toMatchObject({
			type: "extension",
			name: "box",
			props: { expr: "d1" },
		});
		expect((lesson.blocks[1] as { body: string }).body).toContain(
			"Inner text",
		);
		expect(lesson.blocks[2]).toMatchObject({
			type: "markdown",
		});
		expect((lesson.blocks[2] as { src: string }).src).toContain(
			"After directive",
		);

		// buildFileAsync on chapter .md index runs beforeParse & transformLesson on linked lessons
		const chapDir = path.join(tempRoot, "chapter-async-hooks");
		mkdirSync(chapDir, { recursive: true });
		writeFileSync(
			path.join(chapDir, "lesson-a.md"),
			`---\ntitle: Lesson A\n---\n\n__CHAP_TOKEN__\n`,
		);
		const chapPath = path.join(chapDir, "index.md");
		writeFileSync(
			chapPath,
			`---\ntitle: Test Chapter\nchapter: true\n---\n\n- [Lesson A](./lesson-a.md)\n`,
		);
		const built = await buildFileAsync(chapPath, { extensionRegistry: reg });
		const lessonHtml = readFileSync(
			path.join(path.dirname(built.outPath), "lesson-a.html"),
			"utf8",
		);
		expect(lessonHtml).toContain("ExpandedFromBeforeParse");
		expect(lessonHtml).toContain("TransformedLesson");
	});

	test("dev server runs setup() once on startup, catches throwing routes with 500, and awaits shutdown cleanup", async () => {
		const devProj = path.join(tempRoot, "dev-lifecycle-fixes");
		mkdirSync(devProj, { recursive: true });
		const setupLog = path.join(devProj, "setup.txt");
		const cleanupLog = path.join(devProj, "cleanup.txt");
		writeFileSync(setupLog, "0");
		writeFileSync(cleanupLog, "0");

		writeFileSync(
			path.join(devProj, "life-ext.mjs"),
			`import { readFileSync, writeFileSync } from "node:fs";
export default {
  name: "life-ext",
  apiVersion: 1,
  setup() {
    const n = Number(readFileSync(${JSON.stringify(setupLog)}, "utf8"));
    writeFileSync(${JSON.stringify(setupLog)}, String(n + 1));
  },
  configureServer(server) {
    server.use("/_ext/boom", () => { throw new Error("route exploded"); });
    return async () => {
      await new Promise((r) => setTimeout(r, 80));
      writeFileSync(${JSON.stringify(cleanupLog)}, "done");
    };
  },
};
`,
		);
		writeFileSync(
			path.join(devProj, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./life-ext.mjs"] }),
		);
		writeFileSync(
			path.join(devProj, "01-home.md"),
			"---\ntitle: Home\n---\n\nHello\n",
		);

		const cliPath = path.resolve(import.meta.dir, "..", "dist", "cli.js");
		const port = 4395;
		const proc = spawn(process.execPath, [cliPath, "dev", devProj], {
			cwd: devProj,
			env: { ...process.env, PORT: String(port) },
			stdio: ["ignore", "pipe", "pipe"],
		});

		try {
			let res: Response | undefined;
			const deadline = Date.now() + 10000;
			while (Date.now() < deadline) {
				try {
					res = await fetch(`http://localhost:${port}/_ext/boom`);
					break;
				} catch {
					await new Promise((r) => setTimeout(r, 150));
				}
			}
			expect(res?.status).toBe(500);
			expect(await res?.text()).toContain("route exploded");
			expect(Number(readFileSync(setupLog, "utf8"))).toBe(1);
		} finally {
			proc.kill("SIGTERM");
			await new Promise<void>((resolve) => {
				proc.once("exit", () => resolve());
				setTimeout(resolve, 3000);
			});
		}
		if (process.platform !== "win32") {
			// Node/Bun kill("SIGTERM") terminates immediately on Windows without running signal handlers.
			expect(readFileSync(cleanupLog, "utf8")).toBe("done");
		}
	}, 25000);

	test("resolves local extension directories and ignores closing tag inside fenced code blocks", async () => {
		const { loadExtensionRegistry } = await import(
			"../src/extensions/loader.js"
		);
		const { parseLesson } = await import("../src/parser/mdx.js");

		const projDir = path.join(tempRoot, "dir-ext-and-code-fence");
		const extDir = path.join(projDir, "my-dir-ext");
		mkdirSync(extDir, { recursive: true });
		writeFileSync(
			path.join(extDir, "index.mjs"),
			`export default { name: "dir-ext", apiVersion: 1, blocks: { box: { render: (b) => ({ html: '<div>' + (b.body || '') + '</div>' }) } } };\n`,
		);
		const reg = await loadExtensionRegistry({
			projectRoot: projDir,
			config: { extensionSecurity: { mode: "trusted" }, extensions: ["./my-dir-ext"] },
		});
		expect(reg.hasBlock("box")).toBe(true);

		const badDir = path.join(projDir, "bad-dir-ext");
		mkdirSync(badDir, { recursive: true });
		writeFileSync(
			path.join(badDir, "package.json"),
			JSON.stringify({ main: "../outside.js" }),
		);
		writeFileSync(path.join(projDir, "outside.js"), "export default {};\n");
		await expect(
			loadExtensionRegistry({
				projectRoot: projDir,
				config: { extensions: ["./bad-dir-ext"] },
			}),
		).rejects.toThrow(/escapes directory/);

		const lesson = parseLesson(
			`---
title: Code Fence Tag
---

<box>

\`\`\`html
</box>
\`\`\`

real end
</box>
`,
			{ extensionRegistry: reg },
		);
		expect(lesson.blocks).toHaveLength(1);
		expect(lesson.blocks[0]).toMatchObject({ type: "extension", name: "box" });
		expect((lesson.blocks[0] as { body: string }).body).toContain("real end");
	});

	test("covers independent audit regressions: builtin block isolation, chapter assets, symlink/import confinement, mdInline callers, JSX/CSS assets, exports/async factory, parser edge cases, navItems, and data-bk-src", async () => {
		const { symlinkSync } = await import("node:fs");
		const { emitExtensionAssets } = await import(
			"../src/extensions/assets.js"
		);
		const { loadExtensionRegistry } = await import(
			"../src/extensions/loader.js"
		);
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { parseLesson } = await import("../src/parser/mdx.js");
		const { renderBlock } = await import("../src/renderer/blocks/index.js");
		const { renderMedia } = await import("../src/renderer/blocks/media.js");
		const { defaultExtensions } = await import("../src/stdlib/index.js");

		// 1. autoDiscoverExtensions defaults to false
		const autoProj = path.join(tempRoot, "auto-off-proj");
		const autoPkgDir = path.join(autoProj, "node_modules", "mr-md-ext-off");
		mkdirSync(autoPkgDir, { recursive: true });
		writeFileSync(
			path.join(autoProj, "package.json"),
			JSON.stringify({ dependencies: { "mr-md-ext-off": "1.0.0" } }),
		);
		writeFileSync(
			path.join(autoPkgDir, "package.json"),
			JSON.stringify({
				name: "mr-md-ext-off",
				main: "./index.js",
				"mr-md": { extension: true },
			}),
		);
		writeFileSync(
			path.join(autoPkgDir, "index.js"),
			`export default { name: "mr-md-ext-off", apiVersion: 1 };\n`,
		);
		const defaultReg = await loadExtensionRegistry({ projectRoot: autoProj });
		expect(defaultReg.getLoaded()).toHaveLength(0);

		// 2. Built-in block names (<section>, :::note) are NOT hijacked; <quiz> is extension-owned
		const stdReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			stdReg.register(ext, undefined, { builtin: true });
		}
		const builtinLesson = parseLesson(
			`---\ntitle: Builtins\n---\n\n<section>\nHello world\n</section>\n\n:::note\nA note\n:::\n`,
			{ extensionRegistry: stdReg },
		);
		for (const b of builtinLesson.blocks) {
			expect(b.type).not.toBe("extension");
		}
		expect(() =>
			builtinLesson.blocks.forEach((b, i) =>
				renderBlock(b, i, { extensionRegistry: stdReg }),
			),
		).not.toThrow();

		// 3. buildFileAsync on chapter .md emits external extension assets (no 404s)
		const chapAssetDir = path.join(tempRoot, "chap-file-assets");
		mkdirSync(chapAssetDir, { recursive: true });
		writeFileSync(path.join(chapAssetDir, "ext.css"), ".audit{color:teal}");
		writeFileSync(
			path.join(chapAssetDir, "ext.mjs"),
			`export default { name: "chap-asset-ext", apiVersion: 1, styles: ["./ext.css"] };\n`,
		);
		writeFileSync(
			path.join(chapAssetDir, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./ext.mjs"] }),
		);
		writeFileSync(
			path.join(chapAssetDir, "l1.md"),
			"---\ntitle: L1\n---\n\nHello\n",
		);
		const chapIndexMd = path.join(chapAssetDir, "index.md");
		writeFileSync(
			chapIndexMd,
			"---\ntitle: Chap\nchapter: true\n---\n\n- [L1](./l1.md)\n",
		);
		const chapBuilt = await buildFileAsync(chapIndexMd);
		const chapOutDir = path.dirname(chapBuilt.outPath);
		const chapHtml = readFileSync(chapBuilt.outPath, "utf8");
		expect(chapHtml).toContain('href="assets/ext/chap-asset-ext/ext.css"');
		expect(
			existsSync(path.join(chapOutDir, "assets/ext/chap-asset-ext/ext.css")),
		).toBe(true);

		// 4. index.mjs symlink escape rejected + exports field + dir/index dedup + async factory
		const loaderDir = path.join(tempRoot, "loader-hardening");
		const symExtDir = path.join(loaderDir, "sym-ext");
		const expExtDir = path.join(loaderDir, "exp-ext");
		mkdirSync(symExtDir, { recursive: true });
		mkdirSync(expExtDir, { recursive: true });
		writeFileSync(
			path.join(loaderDir, "outside-ext.mjs"),
			`export default { name: "outside", apiVersion: 1 };\n`,
		);
		symlinkSync(
			path.join(loaderDir, "outside-ext.mjs"),
			path.join(symExtDir, "index.mjs"),
		);
		await expect(
			loadExtensionRegistry({
				projectRoot: loaderDir,
				config: { extensions: ["./sym-ext"] },
			}),
		).rejects.toThrow(/escapes directory/);

		writeFileSync(
			path.join(expExtDir, "package.json"),
			JSON.stringify({
				name: "exp-ext",
				type: "module",
				exports: { ".": { import: "./src/entry.mjs" } },
			}),
		);
		mkdirSync(path.join(expExtDir, "src"), { recursive: true });
		writeFileSync(
			path.join(expExtDir, "src/entry.mjs"),
			`export default async (opts = {}) => ({ name: "exp-ext", apiVersion: 1, permissions: ["rawHtml"], slots: { head: () => '<meta name="exp" content="' + (opts.v || "cfg") + '">' } });\n`,
		);
		const expReg = await loadExtensionRegistry({
			projectRoot: loaderDir,
			config: {
				extensionSecurity: { mode: "trusted" },
				extensions: ["./exp-ext", "./exp-ext/src/entry.mjs"],
			},
			extra: [["./exp-ext", { v: "extra" }]],
		});
		expect(expReg.getLoaded()).toHaveLength(1);
		expect(expReg.renderSlot("head", { options: {} })).toContain(
			'content="extra"',
		);

		// 5. Bun.build import escape + case-insensitive IDs + .jsx -> .js + standalone CSS output
		const assetDir = path.join(tempRoot, "asset-hardening");
		const leakExt = path.join(assetDir, "leak-ext");
		const jsxExt = path.join(assetDir, "jsx-ext");
		mkdirSync(leakExt, { recursive: true });
		mkdirSync(jsxExt, { recursive: true });
		writeFileSync(
			path.join(assetDir, "secret.js"),
			`export const SECRET = "LEAKED";\n`,
		);
		writeFileSync(
			path.join(leakExt, "entry.js"),
			`import { SECRET } from "../secret.js"; console.log(SECRET);\n`,
		);
		const leakReg = new ExtensionRegistry({ mode: "trusted" });
		leakReg.register(
			defineExtension({ name: "leak-ext", clientEntry: "./entry.js" }),
			leakExt,
		);
		await expect(
			emitExtensionAssets(leakReg, path.join(assetDir, "out-leak")),
		).rejects.toThrow(/escapes extension directory/);

		writeFileSync(path.join(jsxExt, "style.css"), ".w{display:flex}");
		writeFileSync(
			path.join(jsxExt, "widget.jsx"),
			`import "./style.css"; console.log("ok");\n`,
		);
		const jsxReg = new ExtensionRegistry({ mode: "trusted" });
		jsxReg.register(
			defineExtension({ name: "MyExt", clientEntry: "./widget.jsx" }),
			jsxExt,
		);
		jsxReg.register(
			defineExtension({ name: "myext", styles: ["./style.css"] }),
			jsxExt,
		);
		const jsxAssets = await emitExtensionAssets(
			jsxReg,
			path.join(assetDir, "out-jsx"),
			{ standalone: true },
		);
		const scriptAsset = jsxAssets.find((a) => a.kind === "script");
		expect(scriptAsset?.href.endsWith(".js")).toBe(true);
		const inlinedCss = jsxAssets.filter(
			(a) => a.kind === "style" && a.inlineContent?.includes(".w"),
		);
		expect(inlinedCss.length).toBeGreaterThanOrEqual(2);
		const ids = jsxAssets.map((a) => a.href.split("/")[2].toLowerCase());
		expect(ids.some((id) => id !== "myext")).toBe(true);

		// 6. mdInline wired in renderMedia + ctx.renderMarkdown merges navItems + data-bk-src guard
		const inlineReg = new ExtensionRegistry({ mode: "trusted" });
		inlineReg.register(
			defineExtension({
				name: "inline-wiring-ext",
				markdown() {
					return {
						extensions: [
							{
								name: "atag",
								level: "inline",
								start: (s: string) => s.indexOf("@"),
								tokenizer(s: string) {
									const m = /^@([a-z]+)/.exec(s);
									return m ? { type: "atag", raw: m[0], label: m[1] } : undefined;
								},
								renderer: (t: { label?: string }) =>
									`<mark class="tag">${t.label}</mark>`,
							},
						],
					};
				},
				blocks: {
					panel: {
						render(block, ctx) {
							const b = block as { body?: string };
							return {
								html: `<div class="panel">${ctx.renderMarkdown(b.body || "")}</div>`,
							};
						},
					},
				},
			}),
		);
		const mediaOut = renderMedia(
			{ type: "media", kind: "audio", src: "a.mp3", caption: "see @new" },
			0,
			{ extensionRegistry: inlineReg, strict: false },
		);
		expect(mediaOut.html).toContain('<mark class="tag">new</mark>');

		const panelRes = inlineReg.renderBlock(
			{
				type: "extension",
				name: "panel",
				props: {},
				body: "## Inside Heading\n\nBody",
			},
			0,
			{ extensionRegistry: inlineReg },
		);
		expect(panelRes?.navItems?.some((n) => n.label === "Inside Heading")).toBe(
			true,
		);

		const urlBlockHtml = renderBlock(
			{
				type: "extension",
				name: "panel",
				props: {},
				body: "hi",
				src: "https://example.com/app",
			},
			0,
			{ extensionRegistry: inlineReg },
		);
		expect(urlBlockHtml.html).not.toContain("data-bk-src");

		// 7. Parser edge cases: comment/inline code inside tag, trailing text after </box>, indented :::, 4-colon fence, adjacent directives, null-proto attrs
		const edgeReg = new ExtensionRegistry({ mode: "trusted" });
		edgeReg.register(
			defineExtension({
				name: "edge-syntax",
				blocks: {
					box: { render: (b) => ({ html: `<div>${(b as { body?: string }).body ?? ""}</div>` }) },
				},
			}),
		);
		const edgeLesson = parseLesson(
			`---
title: Edge Syntax
---

<box data:key="v">

<!-- </box> -->

\`</box>\`

kept
</box> trailing line

::::box
    :::
still inside
::::

:::box
first
:::
:::box
second
:::
`,
			{ extensionRegistry: edgeReg },
		);
		expect(edgeLesson.blocks[0]).toMatchObject({
			type: "extension",
			name: "box",
		});
		expect((edgeLesson.blocks[0] as { body: string }).body).toContain("kept");
		expect(
			Object.getPrototypeOf(
				(edgeLesson.blocks[0] as { props: Record<string, string> }).props,
			),
		).toBeNull();
		expect(
			(edgeLesson.blocks[0] as { props: Record<string, string> }).props[
				"data:key"
			],
		).toBe("v");
		expect(edgeLesson.blocks[1].type).toBe("markdown");
		expect((edgeLesson.blocks[1] as { src: string }).src.trim()).toBe(
			"trailing line",
		);
		expect(edgeLesson.blocks[2]).toMatchObject({
			type: "extension",
			name: "box",
		});
		expect((edgeLesson.blocks[2] as { body: string }).body).toContain(
			"still inside",
		);
		expect(edgeLesson.blocks[3]).toMatchObject({
			type: "extension",
			name: "box",
			body: "first",
		});
		expect(edgeLesson.blocks[4]).toMatchObject({
			type: "extension",
			name: "box",
			body: "second",
		});
	});

	test("covers second audit regressions: standalone:false CSS import, onLoad confinement, single-token fake closes, nested distinct directives, duplicate heading IDs, quote-aware data-bk-src, chapter slug collision, and dist exports", async () => {
		const { symlinkSync } = await import("node:fs");
		const { emitExtensionAssets } = await import(
			"../src/extensions/assets.js"
		);
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { parseLesson } = await import("../src/parser/mdx.js");
		const { renderBlock } = await import("../src/renderer/blocks/index.js");

		// 1. standalone: false + clientEntry importing CSS does not collide on entry.js
		const cssBundleDir = path.join(tempRoot, "nonstandalone-css-import");
		mkdirSync(cssBundleDir, { recursive: true });
		writeFileSync(path.join(cssBundleDir, "other.css"), ".x{color:blue}");
		writeFileSync(
			path.join(cssBundleDir, "entry.ts"),
			`import "./other.css"; console.log("hi");\n`,
		);
		const cssReg = new ExtensionRegistry({ mode: "trusted" });
		cssReg.register(
			defineExtension({ name: "css-imp-ext", clientEntry: "./entry.ts" }),
			cssBundleDir,
		);
		const cssOutDir = path.join(tempRoot, "nonstandalone-css-out");
		const emittedAssets = await emitExtensionAssets(cssReg, cssOutDir, {
			standalone: false,
		});
		expect(emittedAssets.some((a) => a.kind === "script")).toBe(true);
		expect(emittedAssets.some((a) => a.kind === "style")).toBe(true);
		expect(
			existsSync(path.join(cssOutDir, "assets/ext/css-imp-ext/entry.js")),
		).toBe(true);

		// 2. confineImportsPlugin blocks sub/package.json main escape and sub/index.tsx symlink escape
		const escRoot = path.join(tempRoot, "onload-escape");
		const escExt = path.join(escRoot, "ext");
		const escSubPkg = path.join(escExt, "subpkg");
		const escSubTsx = path.join(escExt, "subtsx");
		mkdirSync(escSubPkg, { recursive: true });
		mkdirSync(escSubTsx, { recursive: true });
		writeFileSync(
			path.join(escRoot, "secret.js"),
			`export const S = "LEAK_PKG";\n`,
		);
		writeFileSync(
			path.join(escRoot, "secret.tsx"),
			`export const T = "LEAK_TSX";\n`,
		);
		writeFileSync(
			path.join(escSubPkg, "package.json"),
			JSON.stringify({ main: "../../secret.js" }),
		);
		writeFileSync(
			path.join(escExt, "pkg-entry.js"),
			`import { S } from "./subpkg"; console.log(S);\n`,
		);
		const pkgEscReg = new ExtensionRegistry({ mode: "trusted" });
		pkgEscReg.register(
			defineExtension({ name: "pkg-esc", clientEntry: "./pkg-entry.js" }),
			escExt,
		);
		await expect(
			emitExtensionAssets(pkgEscReg, path.join(escRoot, "out-pkg"), {
				standalone: true,
			}),
		).rejects.toThrow(/escapes extension directory/);

		symlinkSync(
			path.join(escRoot, "secret.tsx"),
			path.join(escSubTsx, "index.tsx"),
		);
		writeFileSync(
			path.join(escExt, "tsx-entry.js"),
			`import { T } from "./subtsx"; console.log(T);\n`,
		);
		const tsxEscReg = new ExtensionRegistry({ mode: "trusted" });
		tsxEscReg.register(
			defineExtension({ name: "tsx-esc", clientEntry: "./tsx-entry.js" }),
			escExt,
		);
		await expect(
			emitExtensionAssets(tsxEscReg, path.join(escRoot, "out-tsx"), {
				standalone: true,
			}),
		).rejects.toThrow(/escapes extension directory/);

		// 3. Single-token tags with backticks/comments/tilde fences + nested distinct directives
		const tagReg = new ExtensionRegistry({ mode: "trusted" });
		tagReg.register(
			defineExtension({
				name: "tag-nested",
				blocks: {
					"my-card": { render: (b) => ({ html: `<div>${(b as { body?: string }).body ?? ""}</div>` }) },
					outer: { render: (b) => ({ html: `<div>${(b as { body?: string }).body ?? ""}</div>` }) },
					inner: { render: (b) => ({ html: `<div>${(b as { body?: string }).body ?? ""}</div>` }) },
				},
			}),
		);
		const nestedLesson = parseLesson(
			`---
title: Nested Cases
---

<my-card>
Use \`</my-card>\` to close it.
</my-card>

<my-card>
<!-- </my-card> -->
hello
</my-card>

<my-card>
~~~
</my-card>
~~~
</my-card>

:::outer
:::inner
hello
:::
world
:::
`,
			{ extensionRegistry: tagReg },
		);
		expect(nestedLesson.blocks).toHaveLength(4);
		expect(nestedLesson.blocks[0]).toMatchObject({ type: "extension", name: "my-card" });
		expect(nestedLesson.blocks[1]).toMatchObject({ type: "extension", name: "my-card" });
		expect(nestedLesson.blocks[2]).toMatchObject({ type: "extension", name: "my-card" });
		expect(nestedLesson.blocks[3]).toMatchObject({ type: "extension", name: "outer" });
		expect((nestedLesson.blocks[3] as { body: string }).body).toContain("world");

		// 4. Duplicate heading IDs avoided when ctx.renderMarkdown() is called twice in one block
		const multiMdReg = new ExtensionRegistry({ mode: "trusted" });
		multiMdReg.register(
			defineExtension({
				name: "multi-md",
				blocks: {
					split: {
						render(_b, ctx) {
							return {
								html:
									ctx.renderMarkdown("## Details\nA") +
									ctx.renderMarkdown("## Details\nB"),
							};
						},
					},
				},
			}),
		);
		const splitRes = multiMdReg.renderBlock(
			{ type: "extension", name: "split", props: {}, body: "" },
			0,
			{ extensionRegistry: multiMdReg },
		);
		expect(splitRes?.html).toContain('id="bk-details-0"');
		expect(splitRes?.html).toContain('id="bk-details-1"');
		expect(splitRes?.navItems).toHaveLength(2);

		// 5. Quote-aware data-bk-src does not duplicate existing attr when > appears in earlier attr
		const quoteRes = renderBlock(
			{ type: "extension", name: "split", props: {}, body: "", src: "demo.js" },
			0,
			{},
			() => ({ html: '<div title="a>b" data-bk-src="mine.js">hi</div>' }),
		);
		expect(quoteRes.html).toBe('<div title="a>b" data-bk-src="mine.js">hi</div>');

		// 6. buildFileAsync chapter mode rejects reserved/duplicate slug: index
		const slugChapDir = path.join(tempRoot, "slug-collision-chap");
		mkdirSync(slugChapDir, { recursive: true });
		writeFileSync(
			path.join(slugChapDir, "home.md"),
			"---\ntitle: Home\nslug: index\n---\n\nCollide\n",
		);
		const slugChapMd = path.join(slugChapDir, "chapter.md");
		writeFileSync(
			slugChapMd,
			"---\ntitle: Collide Chapter\nchapter: true\n---\n\n- [Home](./home.md)\n",
		);
		await expect(buildFileAsync(slugChapMd)).rejects.toThrow(
			/Duplicate or reserved lesson slug: index/,
		);

		// 7. Built dist/ entrypoints resolve cleanly
		const distExt = await import("../dist/extensions/index.js");
		const distStd = await import("../dist/stdlib/index.js");
		expect(distExt.MRMD_EXTENSION_API_VERSION).toBe(1);
		expect(typeof distExt.defineExtension).toBe("function");
		expect(Array.isArray(distStd.defaultExtensions)).toBe(true);
	});

	test("covers third audit regressions: .mjs/.TS clientEntry names, CSS dedup, @mr-md/ reservation, validate-before-setup, cross-block heading IDs, tag attr/trailing text, nested exports, markdown error blame, columns code, data-bk-src, and inline backtick fence", async () => {
		const { emitExtensionAssets } = await import(
			"../src/extensions/assets.js"
		);
		const { loadExtensionRegistry } = await import(
			"../src/extensions/loader.js"
		);
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { parseLesson } = await import("../src/parser/mdx.js");
		const { renderBlock } = await import("../src/renderer/blocks/index.js");
		const { defaultExtensions } = await import("../src/stdlib/index.js");

		// 1. .mjs, .cjs, and uppercase .TS emit matching .js hrefs
		const nameDir = path.join(tempRoot, "entry-ext-names");
		mkdirSync(nameDir, { recursive: true });
		writeFileSync(path.join(nameDir, "widget.mjs"), "console.log('mjs');\n");
		writeFileSync(path.join(nameDir, "upper.TS"), "console.log('TS');\n");
		writeFileSync(path.join(nameDir, "widget.css"), ".w{color:red}");
		writeFileSync(
			path.join(nameDir, "dup.js"),
			"import './widget.css'; console.log('dup');\n",
		);
		const nameReg = new ExtensionRegistry({ mode: "trusted" });
		nameReg.register(
			defineExtension({ name: "ext-mjs", clientEntry: "./widget.mjs" }),
			nameDir,
		);
		nameReg.register(
			defineExtension({ name: "ext-ts", clientEntry: "./upper.TS" }),
			nameDir,
		);
		nameReg.register(
			defineExtension({
				name: "ext-dup-css",
				styles: ["./widget.css"],
				clientEntry: "./dup.js",
			}),
			nameDir,
		);
		const nameOut = path.join(nameDir, "out");
		const nameAssets = await emitExtensionAssets(nameReg, nameOut, {
			standalone: false,
		});
		const mjsScript = nameAssets.find((a) =>
			a.href.startsWith("assets/ext/ext-mjs/"),
		);
		const tsScript = nameAssets.find((a) =>
			a.href.startsWith("assets/ext/ext-ts/"),
		);
		expect(mjsScript?.href).toBe("assets/ext/ext-mjs/widget.js");
		expect(tsScript?.href).toBe("assets/ext/ext-ts/upper.js");
		expect(existsSync(path.join(nameOut, mjsScript?.href ?? ""))).toBe(true);
		expect(existsSync(path.join(nameOut, tsScript?.href ?? ""))).toBe(true);
		const dupStyles = nameAssets.filter(
			(a) =>
				a.kind === "style" && a.href.startsWith("assets/ext/ext-dup-css/"),
		);
		expect(new Set(dupStyles.map((a) => a.href)).size).toBe(dupStyles.length);

		// 2. @mr-md/stdlib is reserved and built-in override keeps hasSyntaxBlock false
		const spoofReg = new ExtensionRegistry({ mode: "trusted" });
		expect(() =>
			spoofReg.register(defineExtension({ name: "@mr-md/stdlib" })),
		).toThrow(/reserved for built-in/);
		for (const ext of defaultExtensions) {
			spoofReg.register(ext, undefined, { builtin: true });
		}
		spoofReg.register(
			defineExtension({
				name: "override-note",
				blocks: { note: { render: () => ({ html: "<div>x</div>" }) } },
			}),
		);
		expect(spoofReg.hasSyntaxBlock("note")).toBe(false);

		// 3. setup() does NOT run when apiVersion/name/duplicate validation fails
		let setupRan = false;
		const badDir = path.join(tempRoot, "bad-ver-setup");
		mkdirSync(badDir, { recursive: true });
		await expect(
			loadExtensionRegistry({
				projectRoot: badDir,
				extra: [
					{
						name: "bad-ver",
						apiVersion: 99 as unknown as 1,
						setup() {
							setupRan = true;
						},
					},
				],
			}),
		).rejects.toThrow(/targets API v99/);
		expect(setupRan).toBe(false);

		// 4. Nested conditional exports and no fallback to main when exports lacks "."
		const expDir = path.join(tempRoot, "nested-exports");
		const nestedPkg = path.join(expDir, "nested");
		const noDotPkg = path.join(expDir, "nodot");
		mkdirSync(nestedPkg, { recursive: true });
		mkdirSync(noDotPkg, { recursive: true });
		writeFileSync(
			path.join(nestedPkg, "package.json"),
			JSON.stringify({
				exports: { ".": { import: { types: "./ext.d.ts", default: "./ext.mjs" } } },
			}),
		);
		writeFileSync(
			path.join(nestedPkg, "ext.mjs"),
			`export default { name: "nested-exp", apiVersion: 1 };\n`,
		);
		const nestedLoaded = await loadExtensionRegistry({
			projectRoot: expDir,
			config: { extensionSecurity: { mode: "trusted" }, extensions: ["./nested"] },
		});
		expect(nestedLoaded.getLoaded()).toHaveLength(1);

		writeFileSync(
			path.join(noDotPkg, "package.json"),
			JSON.stringify({
				exports: { "./sub": "./sub.mjs" },
				main: "./fallback.mjs",
			}),
		);
		writeFileSync(
			path.join(noDotPkg, "fallback.mjs"),
			`export default { name: "should-not-load", apiVersion: 1 };\n`,
		);
		await expect(
			loadExtensionRegistry({
				projectRoot: expDir,
				config: { extensions: ["./nodot"] },
			}),
		).rejects.toThrow(/no index file or main entry/);

		// 5. Cross-block heading IDs stay unique + markdown() error blames owning extension
		const idReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			idReg.register(ext, undefined, { builtin: true });
		}
		idReg.register(
			defineExtension({
				name: "id-box",
				blocks: {
					box: {
						render(b, ctx) {
							return { html: ctx.renderMarkdown((b as { body?: string }).body ?? "") };
						},
					},
				},
			}),
		);
		const lessonObj = {
			meta: { title: "IDs", slug: "ids" },
			blocks: [
				{ type: "extension" as const, name: "box", props: {}, body: "## Summary" },
				{ type: "extension" as const, name: "box", props: {}, body: "## Summary" },
			],
		};
		const r1 = idReg.renderBlock(lessonObj.blocks[0], 0, { extensionRegistry: idReg }, lessonObj);
		const r2 = idReg.renderBlock(lessonObj.blocks[1], 1, { extensionRegistry: idReg }, lessonObj);
		expect(r1?.html).toContain('id="bk-summary-0"');
		expect(r2?.html).toContain('id="bk-summary-1"');

		const throwMdReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			throwMdReg.register(ext, undefined, { builtin: true });
		}
		throwMdReg.register(
			defineExtension({
				name: "throw-md",
				markdown() {
					return {
						renderer: {
							paragraph() {
								throw new Error("boom in marked renderer");
							},
						},
					};
				},
			}),
		);
		expect(() =>
			throwMdReg.renderBlock(
				{ type: "markdown", src: "hello" },
				0,
				{ extensionRegistry: throwMdReg },
			),
		).toThrow(/Extension "throw-md" failed in markdown: boom in marked renderer/);

		// 6. Parser: </card> inside nested attr, trailing text after single-token tag, inline triple backticks
		const cardReg = new ExtensionRegistry({ mode: "trusted" });
		cardReg.register(
			defineExtension({
				name: "card-ext",
				blocks: {
					card: {
						render: (b) => ({
							html: `<div>${(b as { body?: string }).body ?? ""}</div>`,
						}),
					},
				},
			}),
		);
		const cardLesson = parseLesson(
			`---
title: Card Edge Cases
---

<card>

<div title="</card>">ok</div>

</card>

<card><div title="</card>">single</div></card>

<card>hello
</card>
after

<card>
\`\`\`inline\`\`\`
</card>
`,
			{ extensionRegistry: cardReg },
		);
		expect(cardLesson.blocks[0]).toMatchObject({ type: "extension", name: "card" });
		expect((cardLesson.blocks[0] as { body: string }).body).toContain("ok");
		expect(cardLesson.blocks[1]).toMatchObject({ type: "extension", name: "card" });
		expect((cardLesson.blocks[1] as { body: string }).body).toContain("single");
		expect(cardLesson.blocks[2]).toMatchObject({ type: "extension", name: "card", body: "hello" });
		expect(cardLesson.blocks[3].type).toBe("markdown");
		expect((cardLesson.blocks[3] as { src: string }).src.trim()).toBe("after");
		expect(cardLesson.blocks[4]).toMatchObject({ type: "extension", name: "card" });

		// 7. data-bk-src skips protocol-relative URLs and single-sentence markdown
		const protoRes = renderBlock(
			{ type: "extension", name: "card", props: {}, body: "x", src: "//example.com/a.js" },
			0,
			{},
			() => ({ html: "<div>x</div>" }),
		);
		expect(protoRes.html).not.toContain("data-bk-src");
		const proseRes = renderBlock(
			{ type: "markdown", src: "Hello world." },
			0,
			{},
			() => ({ html: "<p>Hello world.</p>" }),
		);
		expect(proseRes.html).not.toContain("data-bk-src");

		// 8. columns code block runs extension markdown() code renderer
		const colReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			colReg.register(ext, undefined, { builtin: true });
		}
		colReg.register(
			defineExtension({
				name: "col-code-ext",
				markdown() {
					return {
						renderer: {
							code(token) {
								return `<pre class="custom-col-code">${token.text}</pre>`;
							},
						},
					};
				},
			}),
		);
		const colOut = colReg.renderBlock(
			{ type: "columns", columns: [{ code: "let x = 1;" }] },
			0,
			{ extensionRegistry: colReg },
		);
		expect(colOut?.html).toContain('class="custom-col-code"');
	});

	test("covers fourth audit regressions: registry-less built-in blocks, onLoad node_modules confinement, shared heading IDs across markdown/callouts/extensions, hooks error blame, and trimmed names", async () => {
		const { symlinkSync } = await import("node:fs");
		const { emitExtensionAssets } = await import(
			"../src/extensions/assets.js"
		);
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);
		const { parseLesson } = await import("../src/parser/mdx.js");
		const { renderBlock } = await import("../src/renderer/blocks/index.js");
		const { defaultExtensions } = await import("../src/stdlib/index.js");

		// 1. Registry-less parseLesson ignores built-in block names (no crash on render)
		const rawLesson = parseLesson(
			`---\ntitle: No Registry\n---\n\n:::note\nignore\n:::\n`,
		);
		for (const b of rawLesson.blocks) {
			expect(b.type).not.toBe("extension");
		}
		expect(() =>
			rawLesson.blocks.forEach((b, i) => renderBlock(b, i, {})),
		).not.toThrow();

		// Extension block matching a built-in name never dispatches to built-in AST renderer
		const guardReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			guardReg.register(ext, undefined, { builtin: true });
		}
		expect(
			guardReg.renderBlock(
				{ type: "extension", name: "note", props: {}, body: "x" },
				0,
				{ extensionRegistry: guardReg },
			),
		).toBeUndefined();

		// 2. onLoad blocks symlinks pointing into another node_modules outside baseDir
		const nmRoot = path.join(tempRoot, "nm-bypass");
		const nmExt = path.join(nmRoot, "ext");
		const nmExtSub = path.join(nmExt, "node_modules");
		const nmOther = path.join(nmRoot, "other", "node_modules");
		mkdirSync(nmExtSub, { recursive: true });
		mkdirSync(nmOther, { recursive: true });
		writeFileSync(
			path.join(nmOther, "sneaky.js"),
			`export const X = "LEAKED_OTHER_NM";\n`,
		);
		symlinkSync(
			path.join(nmOther, "sneaky.js"),
			path.join(nmExtSub, "sneaky.js"),
		);
		writeFileSync(
			path.join(nmExt, "entry.js"),
			`import { X } from "sneaky.js"; console.log(X);\n`,
		);
		const nmReg = new ExtensionRegistry({ mode: "trusted" });
		nmReg.register(
			defineExtension({ name: "nm-ext", clientEntry: "./entry.js" }),
			nmExt,
		);
		await expect(
			emitExtensionAssets(nmReg, path.join(nmRoot, "out"), {
				standalone: true,
			}),
		).rejects.toThrow(/escapes extension directory/);

		// 3. Heading IDs stay unique across top-level markdown, callouts, and ctx.renderMarkdown()
		const sharedReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			sharedReg.register(ext, undefined, { builtin: true });
		}
		sharedReg.register(
			defineExtension({
				name: "notebox-ext",
				blocks: {
					notebox: {
						render(b, ctx) {
							return {
								html: ctx.renderMarkdown((b as { body?: string }).body ?? ""),
							};
						},
					},
				},
			}),
		);
		const sharedLesson = {
			meta: { title: "Shared IDs", slug: "shared-ids" },
			blocks: [
				{ type: "markdown" as const, src: "## Intro\n\nText" },
				{
					type: "extension" as const,
					name: "notebox",
					props: {},
					body: "## Intro",
				},
				{ type: "note" as const, src: "## Intro" },
			],
		};
		const opts = { extensionRegistry: sharedReg };
		const mHtml =
			sharedReg.renderBlock(sharedLesson.blocks[0], 0, opts, sharedLesson)
				?.html ?? "";
		const eHtml =
			sharedReg.renderBlock(sharedLesson.blocks[1], 1, opts, sharedLesson)
				?.html ?? "";
		const cHtml =
			sharedReg.renderBlock(sharedLesson.blocks[2], 2, opts, sharedLesson)
				?.html ?? "";
		expect(mHtml).toContain('id="bk-intro-0"');
		expect(eHtml).toContain('id="bk-intro-1"');
		expect(cHtml).toContain('id="bk-intro-2"');

		// 4. hooks.preprocess error blames owning extension + trimmed name stored
		const hookReg = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			hookReg.register(ext, undefined, { builtin: true });
		}
		hookReg.register(
			defineExtension({
				name: "  bad-hook-ext  ",
				markdown() {
					return {
						hooks: {
							preprocess() {
								throw new Error("boom in preprocess");
							},
						},
					};
				},
			}),
		);
		expect(
			hookReg.getLoaded().find((l) => l.extension.name === "bad-hook-ext"),
		).toBeDefined();
		expect(() =>
			hookReg.renderBlock(
				{ type: "markdown", src: "hello" },
				0,
				{ extensionRegistry: hookReg },
			),
		).toThrow(/Extension "bad-hook-ext" failed in markdown: boom in preprocess/);
	});

	test("handles escaped quotes in tag attributes and deduplicates object extensions in extra", async () => {
		const { parseLesson } = await import("../src/parser/mdx.js");
		const { loadExtensionRegistry } = await import(
			"../src/extensions/loader.js"
		);
		const { defaultExtensions } = await import("../src/stdlib/index.js");
		const parsed = parseLesson(
			`---\ntitle: Escaped\n---\n\n<demo-card label="a \\"quoted\\" value" alt='it\\'s ok'>body</demo-card>\n`,
		);
		const extBlock = parsed.blocks.find((b) => b.type === "extension");
		expect(extBlock).toBeDefined();
		if (extBlock && extBlock.type === "extension") {
			expect(extBlock.props.label).toBe('a "quoted" value');
			expect(extBlock.props.alt).toBe("it's ok");
		}

		const firstObj = defineExtension({
			name: "dup-obj",
			blocks: {
				"dup-tag": { render: () => ({ html: "<div>v1</div>" }) },
			},
		});
		const secondObj = defineExtension({
			name: "dup-obj",
			blocks: {
				"dup-tag": { render: () => ({ html: "<div>v2</div>" }) },
			},
		});
		const reg = await loadExtensionRegistry({
			config: { extensionSecurity: { mode: "trusted" } },
			projectRoot: tempRoot,
			builtins: defaultExtensions,
			extra: [firstObj, secondObj],
		});
		const rendered = reg.renderBlock(
			{ type: "extension", name: "dup-tag", props: {}, body: "" },
			0,
			{ extensionRegistry: reg },
		);
		expect(rendered?.html).toBe("<div>v2</div>");
	});

	test("native right-side extension bar is hidden when empty, excludes builtins and non-opted-in extensions, escapes metadata, sanitizes SVG icons, and enforces slots permission", async () => {
		const { ExtensionRegistry } = await import("../src/extensions/registry.js");
		const { renderLayout } = await import("../src/renderer/templates/layout.js");
		const { defaultExtensions } = await import("../src/stdlib/index.js");

		// 1. Empty / structural / builtin extensions -> bar is NOT rendered at all
		const emptyReg = new ExtensionRegistry();
		for (const builtin of defaultExtensions) {
			emptyReg.register(builtin, undefined, { builtin: true });
		}
		emptyReg.register(
			defineExtension({
				name: "structural-ext",
				permissions: ["parse", "blocks"],
				blocks: {
					"struct-box": { render: () => ({ html: "<div>ok</div>" }) },
				},
			}),
		);
		const emptyHtml = renderLayout(
			"Empty",
			undefined,
			"",
			"<p>Body</p>",
			{ extensionRegistry: emptyReg, standalone: false },
		);
		expect(emptyHtml).not.toContain("bk-ext-bar");

		// 2. Opt-in builtin is still excluded
		const builtinOptInReg = new ExtensionRegistry();
		builtinOptInReg.register(
			defineExtension({
				name: "@mr-md/fake-builtin",
				activityBar: { id: "x", label: "Builtin", icon: "B" },
			}),
			undefined,
			{ builtin: true },
		);
		expect(builtinOptInReg.getActivityBarItems()).toEqual([]);

		// 3. Permission enforcement in restricted mode
		const deniedReg = new ExtensionRegistry({ mode: "restricted" });
		deniedReg.register(
			defineExtension({
				name: "no-slots-ext",
				permissions: ["parse"],
				activityBar: { id: "open", label: "Open", icon: "O" },
			}),
		);
		expect(() => deniedReg.getActivityBarItems()).toThrow(
			/denied permission "slots"/,
		);

		// 4. Allowed extensions render sorted, escaped, and with DOMPurify-sanitized icons
		const activeReg = new ExtensionRegistry({ mode: "restricted" });
		activeReg.register(
			defineExtension({
				name: "notes-ext",
				permissions: ["slots"],
				activityBar: {
					id: 'notes"x',
					label: 'Study <Notes> "Pro"',
					icon: '<svg viewBox="0 0 24 24" onclick="alert(1)"><script>window.pwn=1</script><path d="M4 4h16v16H4z"/></svg>',
					order: 20,
				},
			}),
		);
		activeReg.register(
			defineExtension({
				name: "bad-icon-ext",
				permissions: ["slots"],
				activityBar: {
					id: "bad",
					label: "Fallback Tool",
					icon: '<img src=x onerror="alert(1)">',
					order: 10,
				},
			}),
		);
		const html = renderLayout(
			"With Bar",
			undefined,
			"",
			"<p>Body</p>",
			{ extensionRegistry: activeReg, standalone: false },
		);
		expect(html).toContain('<aside class="bk-ext-bar" id="bk-ext-bar" aria-label="Extensions">');
		// Ordered: bad-icon-ext (10) before notes-ext (20)
		expect(html.indexOf('data-mrmd-ext-action="bad-icon-ext"')).toBeLessThan(
			html.indexOf('data-mrmd-ext-action="notes-ext"'),
		);
		// Placed inside .bk-body after .bk-main
		expect(html.indexOf("</main>")).toBeLessThan(html.indexOf('id="bk-ext-bar"'));
		// Escaped metadata
		expect(html).toContain('data-mrmd-action-id="notes&quot;x"');
		expect(html).toContain('aria-label="Study &lt;Notes&gt; &quot;Pro&quot;"');
		expect(html).toContain('title="Study &lt;Notes&gt; &quot;Pro&quot;"');
		// Sanitized SVG & malicious icon fallback
		expect(html).not.toContain("<script>window.pwn=1</script>");
		expect(html).not.toContain('onclick="alert(1)"');
		expect(html).not.toContain("onerror=");
		expect(html).toContain('<path d="M4 4h16v16H4z"></path>');
		expect(html).toContain('<span class="bk-ext-bar-icon" aria-hidden="true">F</span>');
	});

	test("validates apiVersion integer range against MRMD_MIN_EXTENSION_API_VERSION..MRMD_EXTENSION_API_VERSION", async () => {
		const {
			ExtensionRegistry,
			MRMD_EXTENSION_API_VERSION,
			MRMD_MIN_EXTENSION_API_VERSION,
		} = await import("../src/extensions/index.js");

		expect(MRMD_MIN_EXTENSION_API_VERSION).toBe(1);
		expect(MRMD_EXTENSION_API_VERSION).toBe(1);

		const reg = new ExtensionRegistry();
		reg.register(defineExtension({ name: "v-default" }));
		reg.register({ name: "v-explicit", apiVersion: 1 });

		for (const badVersion of [0, 2, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(() =>
				reg.register({ name: `bad-${String(badVersion)}`, apiVersion: badVersion }),
			).toThrow(/supported range is v1\.\.v1/);
		}
	});

	test("allows hoisted ancestor node_modules bare imports, blocks escapes, and supports prebuilt .js/.mjs entries without Bun", async () => {
		const { symlinkSync } = await import("node:fs");
		const { emitExtensionAssets } = await import(
			"../src/extensions/assets.js"
		);
		const { ExtensionRegistry } = await import(
			"../src/extensions/registry.js"
		);

		// Monorepo layout: hoisted packages live in workspace/node_modules while extension is in workspace/packages/ext
		const monoRoot = path.join(tempRoot, "hoisted-monorepo");
		const hoistedPkg = path.join(monoRoot, "node_modules", "hoisted-ui");
		const scopedPkg = path.join(monoRoot, "node_modules", "@acme", "math-kit");
		const extDir = path.join(monoRoot, "packages", "my-ext");
		mkdirSync(hoistedPkg, { recursive: true });
		mkdirSync(scopedPkg, { recursive: true });
		mkdirSync(extDir, { recursive: true });

		writeFileSync(
			path.join(hoistedPkg, "package.json"),
			JSON.stringify({ name: "hoisted-ui", type: "module", main: "./index.js" }),
		);
		writeFileSync(
			path.join(hoistedPkg, "helper.js"),
			`export const TAG = "HOISTED_HELPER_OK";\n`,
		);
		writeFileSync(
			path.join(hoistedPkg, "index.js"),
			`import { TAG } from "./helper.js";\nexport const UI = TAG + ":INDEX";\n`,
		);
		writeFileSync(
			path.join(scopedPkg, "package.json"),
			JSON.stringify({ name: "@acme/math-kit", type: "module", main: "./index.js" }),
		);
		writeFileSync(
			path.join(scopedPkg, "index.js"),
			`export const DOUBLE = (n) => n * 2;\n`,
		);
		writeFileSync(
			path.join(monoRoot, "secret.js"),
			`export const SECRET = "DO_NOT_LEAK";\n`,
		);

		// 1. Bare imports into hoisted ancestor node_modules bundle cleanly
		writeFileSync(
			path.join(extDir, "hoisted-client.js"),
			`import { UI } from "hoisted-ui";\nimport { DOUBLE } from "@acme/math-kit";\nwindow.__hoisted = UI + ":" + DOUBLE(21);\n`,
		);
		const okReg = new ExtensionRegistry();
		okReg.register(
			defineExtension({ name: "hoisted-ext", clientEntry: "./hoisted-client.js" }),
			extDir,
		);
		const okAssets = await emitExtensionAssets(
			okReg,
			path.join(monoRoot, "out-ok"),
			{ standalone: true },
		);
		const bundledJs = okAssets.find((a) => a.kind === "script")?.inlineContent ?? "";
		expect(bundledJs).toContain("HOISTED_HELPER_OK");
		expect(bundledJs).toContain(":INDEX");

		// 2. Relative escape to hoisted node_modules or secret is still blocked
		writeFileSync(
			path.join(extDir, "rel-escape.js"),
			`import { UI } from "../../node_modules/hoisted-ui/index.js";\nconsole.log(UI);\n`,
		);
		const relEscReg = new ExtensionRegistry();
		relEscReg.register(
			defineExtension({ name: "rel-esc", clientEntry: "./rel-escape.js" }),
			extDir,
		);
		await expect(
			emitExtensionAssets(relEscReg, path.join(monoRoot, "out-rel"), {
				standalone: true,
			}),
		).rejects.toThrow(/escapes extension directory/);

		// 3. Relative symlink escape is still blocked
		symlinkSync(
			path.join(monoRoot, "secret.js"),
			path.join(extDir, "sym-secret.js"),
		);
		writeFileSync(
			path.join(extDir, "sym-client.js"),
			`import { SECRET } from "./sym-secret.js";\nconsole.log(SECRET);\n`,
		);
		const symEscReg = new ExtensionRegistry();
		symEscReg.register(
			defineExtension({ name: "sym-esc", clientEntry: "./sym-client.js" }),
			extDir,
		);
		await expect(
			emitExtensionAssets(symEscReg, path.join(monoRoot, "out-sym"), {
				standalone: true,
			}),
		).rejects.toThrow(/escapes extension directory/);

		// 4. Bare specifier with traversal (..) and URL scheme imports are blocked
		writeFileSync(
			path.join(extDir, "url-client.js"),
			`import "https://evil.example/payload.js";\n`,
		);
		const urlReg = new ExtensionRegistry();
		urlReg.register(
			defineExtension({ name: "url-esc", clientEntry: "./url-client.js" }),
			extDir,
		);
		await expect(
			emitExtensionAssets(urlReg, path.join(monoRoot, "out-url"), {
				standalone: true,
			}),
		).rejects.toThrow(/escapes extension directory/);

		// 5. Node portability: prebuilt .js/.mjs works with disableBundler, while .ts/.tsx/.jsx gives clear error
		writeFileSync(
			path.join(extDir, "prebuilt.mjs"),
			`window.__prebuilt = "node-portable";\n`,
		);
		writeFileSync(
			path.join(extDir, "prebuilt-island.mjs"),
			`export default function mount(el) { el.dataset.ok = "1"; }\n`,
		);
		const nodeReg = new ExtensionRegistry();
		nodeReg.register(
			defineExtension({
				name: "node-prebuilt",
				clientEntry: "./prebuilt.mjs",
				blocks: {
					card: {
						island: { entry: "./prebuilt-island.mjs" },
						render: () => "<div>card</div>",
					},
				},
			}),
			extDir,
		);
		const nodeOut = path.join(monoRoot, "out-node");
		const nodeDiskAssets = await emitExtensionAssets(nodeReg, nodeOut, {
			standalone: false,
			disableBundler: true,
		});
		expect(nodeDiskAssets.some((a) => a.href === "assets/ext/node-prebuilt/prebuilt.js")).toBe(true);
		expect(readFileSync(path.join(nodeOut, "assets/ext/node-prebuilt/prebuilt.js"), "utf8")).toContain("node-portable");
		expect(nodeReg.getIslandEntryHref("node-prebuilt", "card")).toBe(
			"assets/ext/node-prebuilt/island-card.js",
		);

		const nodeStandaloneAssets = await emitExtensionAssets(nodeReg, nodeOut, {
			standalone: true,
			disableBundler: true,
		});
		const standaloneIsland = nodeStandaloneAssets.find((a) => a.islandFor === "card");
		expect(standaloneIsland?.inlineContent).toContain("__registerIsland");

		writeFileSync(path.join(extDir, "needs-ts.ts"), `const x: number = 1; console.log(x);\n`);
		const tsNodeReg = new ExtensionRegistry();
		tsNodeReg.register(
			defineExtension({ name: "needs-bun", clientEntry: "./needs-ts.ts" }),
			extDir,
		);
		await expect(
			emitExtensionAssets(tsNodeReg, nodeOut, {
				standalone: false,
				disableBundler: true,
			}),
		).rejects.toThrow(/requires Bun runtime/i);
	});
});
