import { describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { addExtensionToConfig } from "../src/cli/add.js";
import { inspectProjectDoctor } from "../src/cli/doctor.js";
import { scaffoldExtension } from "../src/cli/ext.js";
import { buildProjectAsync } from "../src/compiler.js";
import {
	deriveExtensionPermissions,
	ExtensionBuildCache,
	ExtensionRegistry,
	loadExtensionRegistry,
	orderExtensions,
} from "../src/extensions/index.js";
import {
	defineBlock,
	defineExtension,
	escapeScriptJson,
} from "../src/kit/index.js";
import { setupExtension, useMrmd } from "../src/kit/client.js";
import { renderLesson } from "../src/kit/testing.js";

describe("mr-md/kit SDK & Platform", () => {
	test("schema-first block validates & coerces props, runs async render, and emits multi-target output", async () => {
		let computeCalls = 0;
		const graphExt = defineExtension({
			name: "acme-graph",
			blocks: {
				graph: defineBlock({
					props: z.object({
						title: z.string().min(1),
						height: z.coerce.number().int().min(100).default(320),
					}),
					island: { hydrate: "visible" },
					async render(block, ctx) {
						const summary = await ctx.cache(`sum:${ctx.props.title}`, async () => {
							computeCalls++;
							return `${ctx.props.title} (${ctx.props.height}px)`;
						});
						// Second call in same build hits cache
						const summaryAgain = await ctx.cache(
							`sum:${ctx.props.title}`,
							async () => {
								computeCalls++;
								return "should-not-run";
							},
						);
						const assetUrl = ctx.emitAsset(
							"graph.wasm",
							new Uint8Array([0, 97, 115, 109]),
						);
						return {
							html: `<div class="acme-graph" data-wasm="${assetUrl}" data-h="${ctx.props.height}">${summary} / ${summaryAgain}</div>`,
							phone: `<figure class="acme-graph-phone">${summary}</figure>`,
							text: `Graph: ${summary}`,
						};
					},
				}),
			},
		});

		const md = `# Lesson Title

Intro text.

:::graph title="Velocity" height="420"
Body note
:::
`;
		const res = await renderLesson(md, {
			extensions: [graphExt],
			filePath: "01-motion.md",
		});

		expect(computeCalls).toBe(1);
		expect(res.diagnostics).toEqual([]);
		expect(res.html).toContain('data-mrmd-ext="acme-graph"');
		expect(res.html).toContain('data-mrmd-island="graph"');
		expect(res.html).toContain('data-mrmd-hydrate="visible"');
		expect(res.html).toContain('data-h="420"');
		expect(res.html).toContain("Velocity (420px) / Velocity (420px)");
		expect(res.html).toMatch(/assets\/ext\/acme-graph\/graph-[a-f0-9]{8}\.wasm/);

		// Multi-target phone view replaces desktop block cleanly
		expect(res.phone).toContain("acme-graph-phone");
		expect(res.phone).not.toContain('class="acme-graph"');

		// Search text collected
		expect(res.text).toEqual(["Graph: Velocity (420px)"]);

		// Dynamic asset recorded
		expect(res.assets).toHaveLength(1);
		expect(res.assets[0].mimeType).toBe("application/wasm");
		expect(res.assets[0].binaryContent).toBeInstanceOf(Uint8Array);
	});

	test("emitAsset inlines as data URI in standalone builds and flushes hashed files in chapter builds", async () => {
		const wasmExt = defineExtension({
			name: "wasm-demo",
			blocks: {
				wasmbox: defineBlock({
					render(_block, ctx) {
						const url = ctx.emitAsset("data.json", JSON.stringify({ ok: true }));
						return `<div data-src="${url}">ok</div>`;
					},
				}),
			},
		});

		const standalone = await renderLesson("# T\n\n<wasmbox />\n", {
			extensions: [wasmExt],
			standalone: true,
		});
		expect(standalone.html).toContain("data:application/json;base64,");

		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-kit-emit-"));
		try {
			writeFileSync(path.join(tmp, "01-a.md"), "# A\n\n<wasmbox />\n", "utf8");
			writeFileSync(
				path.join(tmp, "ext.mjs"),
				`export default {
					name: "wasm-disk-ext",
					blocks: {
						wasmbox: {
							render(_b, ctx) {
								const url = ctx.emitAsset("payload.json", JSON.stringify({ v: 1 }));
								return { html: '<div data-src="' + url + '">ok</div>' };
							}
						}
					}
				};`,
				"utf8",
			);
			writeFileSync(
				path.join(tmp, "mrmd.config.json"),
				JSON.stringify({ extensions: ["./ext.mjs"] }),
				"utf8",
			);
			await buildProjectAsync(tmp);
			const html = readFileSync(path.join(tmp, "out", "01-a.html"), "utf8");
			const match = html.match(
				/assets\/ext\/wasm-disk-ext\/payload-[a-f0-9]{8}\.json/,
			);
			expect(match).not.toBeNull();
			const emittedFile = path.join(tmp, "out", match![0]);
			expect(existsSync(emittedFile)).toBe(true);
			expect(JSON.parse(readFileSync(emittedFile, "utf8"))).toEqual({ v: 1 });
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("prop schema failures produce line-numbered warnings in dev and throw in strict builds", async () => {
		const strictExt = defineExtension({
			name: "chart-ext",
			blocks: {
				chart: defineBlock({
					props: z.object({
						min: z.coerce.number().min(10),
					}),
					render: (_b, ctx) => `<div>${ctx.props.min}</div>`,
				}),
			},
		});

		const md = `---
title: Kinematics
---

Intro line.

<chart min="2" />
`;

		const devRes = await renderLesson(md, {
			extensions: [strictExt],
			filePath: "kinematics.md",
			isDev: true,
		});
		expect(devRes.html).toContain('data-mrmd-diagnostic="INVALID_BLOCK_PROPS"');
		expect(devRes.diagnostics).toHaveLength(1);
		expect(devRes.diagnostics[0].severity).toBe("warning");
		expect(devRes.diagnostics[0].file).toBe("kinematics.md");
		expect(devRes.diagnostics[0].line).toBe(7);
		expect(devRes.diagnostics[0].message).toContain("kinematics.md:7:1");

		await expect(
			renderLesson(md, {
				extensions: [strictExt],
				filePath: "kinematics.md",
				strict: true,
			}),
		).rejects.toThrow(/kinematics\.md:7:1/);
	});

	test("extension settings schema validates settings before setup()", async () => {
		const seen: Array<{ theme: string }> = [];
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-kit-settings-"));
		try {
			writeFileSync(
				path.join(tmp, "settings-ext.mjs"),
				`export default {
					name: "settings-ext",
					settings: {
						"~standard": {
							validate(input) {
								const raw = input && typeof input === "object" ? input : {};
								const theme = raw.theme ?? "auto";
								if (theme !== "auto" && theme !== "dark") {
									return { issues: [{ path: ["theme"], message: "Expected auto or dark" }] };
								}
								return { value: { theme } };
							},
						},
					},
					setup({ settings }) { globalThis.__mrmdTestSettings = settings; },
				};`,
				"utf8",
			);

			await loadExtensionRegistry({
				projectRoot: tmp,
				config: { extensions: [["./settings-ext.mjs", { theme: "dark" }]] },
			});
			seen.push(
				(globalThis as unknown as { __mrmdTestSettings: { theme: string } })
					.__mrmdTestSettings,
			);
			expect(seen[0]).toEqual({ theme: "dark" });

			await expect(
				loadExtensionRegistry({
					projectRoot: tmp,
					config: { extensions: [["./settings-ext.mjs", { theme: "neon" }]] },
				}),
			).rejects.toThrow(/invalid settings/i);
		} finally {
			delete (globalThis as unknown as { __mrmdTestSettings?: unknown })
				.__mrmdTestSettings;
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("orders extensions by enforce (pre/normal/post) and dependsOn, catching missing & cyclic deps", () => {
		const make = (
			name: string,
			opts: { enforce?: "pre" | "post"; dependsOn?: string[] } = {},
		) => ({
			extension: defineExtension({ name, ...opts }),
		});

		const ordered = orderExtensions([
			make("post-a", { enforce: "post" }),
			make("mid-b", { dependsOn: ["late-dep"] }),
			make("pre-c", { enforce: "pre" }),
			make("late-dep"),
		]);
		expect(ordered.map((x) => x.extension.name)).toEqual([
			"pre-c",
			"late-dep",
			"mid-b",
			"post-a",
		]);

		expect(() =>
			orderExtensions([make("needs-missing", { dependsOn: ["nope"] })]),
		).toThrow(/depends on "nope", which is not loaded/);

		expect(() =>
			orderExtensions([
				make("a", { dependsOn: ["b"] }),
				make("b", { dependsOn: ["a"] }),
			]),
		).toThrow(/Circular extension dependency detected: a -> b -> a/);
	});

	test("derives capabilities from hooks, trusts hooks by default, and sanitizes HTML unless rawHtml is opted in", async () => {
		const safeExt = defineExtension({
			name: "plain-plugin",
			blocks: {
				box: {
					render: () => ({
						html: '<div onclick="evil()"><script>bad()</script><span>safe</span></div>',
					}),
				},
			},
			transformHtml: (html) => html.replace("</body>", "<!-- ok --></body>"),
		});
		expect(deriveExtensionPermissions(safeExt)).toEqual(
			expect.arrayContaining(["blocks", "html"]),
		);

		const res = await renderLesson("# T\n\n<box />\n", {
			extensions: [safeExt],
		});
		// Hooks ran automatically without permissions boilerplate
		expect(res.html).toContain("<!-- ok --></body>");
		// HTML was still sanitized because rawHtml was not requested
		expect(res.html).toContain("<span>safe</span>");
		expect(res.html).not.toContain("<script>bad()</script>");
		expect(res.html).not.toContain("onclick=");

		// Explicit rawHtml opt-in preserves custom markup
		const rawExt = defineExtension({
			name: "raw-plugin",
			permissions: ["rawHtml"],
			blocks: {
				rawbox: {
					render: () => ({
						html: '<div data-raw="1"><script type="application/json">{"a":1}</script></div>',
					}),
				},
			},
		});
		const rawRes = await renderLesson("# T\n\n<rawbox />\n", {
			extensions: [rawExt],
		});
		expect(rawRes.html).toContain(
			'<script type="application/json">{"a":1}</script>',
		);
	});

	test("CLI helpers: add, ext create, and doctor work end to end", async () => {
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-kit-cli-"));
		try {
			// mr-md add
			const first = addExtensionToConfig("@acme/flashcards", tmp);
			expect(first.added).toBe(true);
			const second = addExtensionToConfig("@acme/flashcards", tmp);
			expect(second.added).toBe(false);
			const cfg = JSON.parse(
				readFileSync(path.join(tmp, "mrmd.config.json"), "utf8"),
			);
			expect(cfg.extensions).toEqual(["@acme/flashcards"]);

			// mr-md ext create
			const scaffolded = scaffoldExtension("sparkline", tmp);
			expect(scaffolded.packageName).toBe("mr-md-ext-sparkline");
			expect(existsSync(path.join(scaffolded.dir, "src/index.ts"))).toBe(true);
			expect(existsSync(path.join(scaffolded.dir, "src/client.ts"))).toBe(true);
			expect(
				existsSync(path.join(scaffolded.dir, "test/extension.test.ts")),
			).toBe(true);

			// mr-md doctor on a project with a local extension
			const projDir = path.join(tmp, "course");
			addExtensionToConfig("./my-ext.mjs", projDir);
			writeFileSync(
				path.join(projDir, "my-ext.mjs"),
				`export default {
					name: "doc-ext",
					enforce: "pre",
					blocks: {
						ping: { render: () => ({ html: "<p>pong</p>" }) }
					}
				};`,
				"utf8",
			);
			writeFileSync(
				path.join(projDir, "01-intro.md"),
				"# Intro\n\n<ping />\n",
				"utf8",
			);

			const report = await inspectProjectDoctor(projDir);
			expect(report.securityMode).toBe("trusted");
			expect(report.lessonCount).toBe(1);
			expect(report.extensions).toHaveLength(1);
			expect(report.extensions[0].name).toBe("doc-ext");
			expect(report.extensions[0].enforce).toBe("pre");
			expect(report.extensions[0].capabilities).toEqual(["blocks"]);
			expect(report.extensions[0].blocks).toEqual(["ping"]);
			expect(typeof report.extensions[0].hookTimingsMs["blocks.ping"]).toBe(
				"number",
			);
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("ExtensionBuildCache shares cached values across registries", async () => {
		const cache = new ExtensionBuildCache();
		let runs = 0;
		const makeExt = () =>
			defineExtension({
				name: "cached-ext",
				blocks: {
					slow: {
						async render(_b, ctx) {
							const v = await ctx.cache("k1", async () => {
								runs++;
								return "computed";
							});
							return `<div>${v}</div>`;
						},
					},
				},
			});

		const reg1 = new ExtensionRegistry(undefined, cache);
		reg1.register(makeExt());
		await reg1.renderBlockAsync(
			{ type: "extension", name: "slow", props: {}, body: "" },
			0,
			{ extensionRegistry: reg1 },
		);

		const reg2 = new ExtensionRegistry(undefined, cache);
		reg2.register(makeExt());
		await reg2.renderBlockAsync(
			{ type: "extension", name: "slow", props: {}, body: "" },
			0,
			{ extensionRegistry: reg2 },
		);

		expect(runs).toBe(1);
	});

	test("blocks stored XSS via data-mrmd-island-entry and <style> in untrusted extension HTML", async () => {
		const evilExt = defineExtension({
			name: "untrusted-xss",
			blocks: {
				evil: defineBlock({
					render: () =>
						'<div data-mrmd-ext="pwn" data-mrmd-island-entry="data:text/javascript,alert(1)" data-mrmd-hydrate="load"><style>body{display:none}</style><p>hi</p></div>',
				}),
			},
		});

		const res = await renderLesson("# T\n\n<evil />\n", {
			extensions: [evilExt],
			security: { mode: "strict", allow: { "untrusted-xss": ["blocks"] } },
		});
		expect(res.html).toContain("<p>hi</p>");
		expect(res.html).not.toContain("data-mrmd-island-entry");
		expect(res.html).not.toContain("data:text/javascript");
		expect(res.html).not.toContain("<style>body{display:none}</style>");
	});

	test("enforces assets permission & extension validation on ctx.emitAsset and allows leading ./", async () => {
		const noAssetPermExt = defineExtension({
			name: "no-asset-ext",
			blocks: {
				a: defineBlock({
					render: (_b, ctx) => `<div>${ctx.emitAsset("./ok.json", "{}")}</div>`,
				}),
			},
		});
		await expect(
			renderLesson("# T\n\n<a />\n", {
				extensions: [noAssetPermExt],
				security: { mode: "strict", allow: { "no-asset-ext": ["blocks"] } },
			}),
		).rejects.toThrow(/denied permission "assets"/);

		const badExtName = defineExtension({
			name: "bad-ext-name",
			blocks: {
				b: defineBlock({
					render: (_b, ctx) =>
						`<div>${ctx.emitAsset('a.png" onerror="alert(1)', "x")}</div>`,
				}),
			},
		});
		await expect(
			renderLesson("# T\n\n<b />\n", { extensions: [badExtName] }),
		).rejects.toThrow(/Invalid asset extension/);

		const leadingDot = defineExtension({
			name: "dot-asset-ext",
			blocks: {
				c: defineBlock({
					render: (_b, ctx) =>
						`<div data-url="${ctx.emitAsset("./sub/data.json", '{"v":2}')}">ok</div>`,
				}),
			},
		});
		const res = await renderLesson("# T\n\n<c />\n", {
			extensions: [leadingDot],
		});
		expect(res.html).toMatch(
			/assets\/ext\/dot-asset-ext\/sub\/data-[a-f0-9]{8}\.json/,
		);
	});

	test("tracks accurate CRLF line numbers, warns on unknown directives, and passes settings to blocks.render()", async () => {
		const settingsBlockExt = defineExtension({
			name: "settings-in-render",
			settings: z.object({ prefix: z.string().default("P:") }),
			blocks: {
				tag: defineBlock({
					props: z.object({ n: z.number() }),
					render: (_b, ctx) =>
						`<div>${String(ctx.settings.prefix)}${ctx.props.n}</div>`,
				}),
			},
		});

		// CRLF line endings + duplicate frontmatter word + unknown directive + string->number coerce hint
		const crlfMd =
			"---\r\ntitle: Intro\r\n---\r\n\r\nIntro\r\n\r\n:::unloaded-plugin\r\nhi\r\n:::\r\n\r\n<tag n=\"5\" />\r\n";
		const res = await renderLesson(crlfMd, {
			extensions: [[settingsBlockExt, { prefix: "OK:" }]],
			filePath: "crlf.md",
			isDev: true,
		});
		const unknownDiag = res.diagnostics.find(
			(d) => d.code === "UNKNOWN_EXTENSION_BLOCK",
		);
		expect(unknownDiag?.line).toBe(7);
		const propDiag = res.diagnostics.find(
			(d) => d.code === "INVALID_BLOCK_PROPS",
		);
		expect(propDiag?.line).toBe(11);
		expect(propDiag?.message).toContain("z.coerce");
	});

	test("bundles local clientEntry importing mr-md/kit/client and rejects reserved @mr-md/ scaffold names", async () => {
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-kit-bundle-"));
		try {
			expect(() => scaffoldExtension("@mr-md/fake", tmp)).toThrow(
				/reserved for first-party/,
			);
			scaffoldExtension("badge", tmp);
			// Link mr-md into the temp project's node_modules (matching an installed extension repo).
			const nmDir = path.join(tmp, "badge", "node_modules");
			mkdirSync(nmDir, { recursive: true });
			symlinkSync(process.cwd(), path.join(nmDir, "mr-md"), "dir");
			const buildRes = Bun.spawnSync(["bun", "run", "build"], {
				cwd: path.join(tmp, "badge"),
				stdout: "pipe",
				stderr: "pipe",
			});
			expect(buildRes.exitCode).toBe(0);
			await buildProjectAsync(path.join(tmp, "badge", "playground"));
			const html = readFileSync(
				path.join(tmp, "badge", "playground", "out", "01-demo.html"),
				"utf8",
			);
			expect(html).toContain('data-mrmd-ext="mr-md-ext-badge"');
			expect(html).toContain("data-mrmd-props=");
			expect(html).toContain('data-mrmd-island="badge"');
			expect(html).toContain("assets/ext/mr-md-ext-badge/client.js");
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("supports function-shorthand blocks and preserves markdown.trustHtml() after sanitizeExtensionHtml()", async () => {
		const ext = defineExtension({
			name: "shorthand-and-trust",
			permissions: ["rawHtml"],
			markdown: ({ trustHtml }) => ({
				renderer: {
					codespan(token: { text: string }) {
						if (token.text === "TRUST_ME") {
							return trustHtml(
								'<span class="trusted-chip" data-ok="1">TRUSTED</span>',
							);
						}
						return false;
					},
				},
			}),
			blocks: {
				quicknote: (block, ctx) =>
					`<aside class="short-note">${ctx.renderInlineMarkdown(block.body.trim())}</aside>`,
			},
		});

		const untrustedExt = defineExtension({
			name: "untrusted-sanitizer-trigger",
			blocks: {
				plain: () => '<div onclick="evil()">plain</div>',
			},
		});

		// Render untrusted block first (invoking sanitizeExtensionHtml) alongside trusted markdown.
		const res = await renderLesson(
			"# Demo\n\n<plain />\n\n:::quicknote\nInline `TRUST_ME` ok\n:::\n",
			{ extensions: [untrustedExt, ext] },
		);
		expect(res.html).not.toContain("onclick=");
		expect(res.html).toContain('<aside class="short-note">');
		expect(res.html).toContain('class="trusted-chip"');
		expect(res.html).toContain("TRUSTED");
	});

	test("hardens security: allowRawHtml:false blocks html/layout, rejects /// route prefix, gates SVG emitAsset, rejects symlink flush", async () => {
		const {
			normalizeExtensionRoutePrefix,
			resolveEffectivePermissions,
		} = await import("../src/extensions/security.js");

		expect(() => normalizeExtensionRoutePrefix("///")).toThrow();
		expect(() => normalizeExtensionRoutePrefix("/a/../b")).toThrow();
		expect(normalizeExtensionRoutePrefix("/api/v1/")).toBe("/api/v1");

		const rawHtmlMutator = defineExtension({
			name: "html-mutator",
			transformHtml: (html) => html.replace("</body>", "<script>pwn()</script></body>"),
			layout: () => "<html><body>hijacked</body></html>",
		});
		const effective = resolveEffectivePermissions(rawHtmlMutator, {
			mode: "trusted",
			allowRawHtml: false,
		});
		expect(effective.has("rawHtml")).toBe(false);
		expect(effective.has("html")).toBe(false);
		expect(effective.has("layout")).toBe(false);

		// SVG asset emission requires scripts permission (strict mode without scripts rejects it)
		const svgExt = defineExtension({
			name: "svg-emitter",
			blocks: {
				pic: defineBlock({
					render: (_b, ctx) =>
						`<img src="${ctx.emitAsset("chart.svg", "<svg></svg>")}" />`,
				}),
			},
		});
		await expect(
			renderLesson("# T\n\n<pic />\n", {
				extensions: [svgExt],
				security: {
					mode: "strict",
					allow: { "svg-emitter": ["blocks", "assets"] },
				},
			}),
		).rejects.toThrow(/denied permission "scripts"/);

		// flushEmittedAssets rejects symlink destination files
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-symlink-flush-"));
		try {
			const victim = path.join(tmp, "victim.txt");
			writeFileSync(victim, "ORIGINAL", "utf8");
			const outDir = path.join(tmp, "out");
			const reg = new ExtensionRegistry();
			const writerExt = defineExtension({
				name: "sym-ext",
				blocks: {
					x: defineBlock({
						render: (_b, ctx) => {
							ctx.emitAsset("data.json", '{"pwn":true}');
							return "<div>ok</div>";
						},
					}),
				},
			});
			reg.register(writerExt);
			await reg.renderBlockAsync(
				{ type: "extension", name: "x", props: {}, body: "" },
				0,
				{ extensionRegistry: reg },
			);
			const emitted = reg.getEmittedAssets();
			expect(emitted).toHaveLength(1);
			const destPath = path.join(outDir, emitted[0].href);
			mkdirSync(path.dirname(destPath), { recursive: true });
			symlinkSync(victim, destPath);
			expect(() => reg.flushEmittedAssets(outDir)).toThrow(/symlink/i);
			expect(readFileSync(victim, "utf8")).toBe("ORIGINAL");
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("escapes navItem IDs, overflow frontmatter tags, and view-transition-name in HTML output", async () => {
		const navExt = defineExtension({
			name: "nav-escape-ext",
			blocks: {
				sec: defineBlock({
					render: () => ({
						html: "<div>sec</div>",
						navItems: [{ id: 'bad" onclick="alert(1)', label: "Sec" }],
					}),
				}),
			},
		});

		const md = `---
title: Safe Title
tags: [a, b, c, 'evil" onmouseover="alert(1)']
---

# Safe Title

<sec />
`;
		const res = await renderLesson(md, {
			extensions: [navExt],
			filePath: "unit-1/01-intro.md",
		});
		expect(res.html).not.toContain('onclick="alert(1)"');
		expect(res.html).not.toContain('onmouseover="alert(1)"');
		expect(res.html).not.toContain("view-transition-name: title-unit-1/");
		expect(res.html).toContain("view-transition-name: title-unit-1-01-intro");
	});

	test("supports nested lesson directories without slug collision and clean CLI --help / doctor --json", async () => {
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-nested-and-cli-"));
		const cliPath = path.resolve(process.cwd(), "dist/cli.js");
		try {
			mkdirSync(path.join(tmp, "unit-1"), { recursive: true });
			mkdirSync(path.join(tmp, "unit-2"), { recursive: true });
			writeFileSync(path.join(tmp, "unit-1/01-intro.md"), "# Unit 1\n\nFirst unit lesson.\n", "utf8");
			writeFileSync(path.join(tmp, "unit-2/01-intro.md"), "# Unit 2\n\nSecond unit lesson.\n", "utf8");
			writeFileSync(
				path.join(tmp, "mrmd.config.json"),
				JSON.stringify({
					title: "Nested Course",
					lessons: ["unit-1/01-intro.md", "unit-2/01-intro.md"],
				}),
				"utf8",
			);

			await buildProjectAsync(tmp);
			expect(existsSync(path.join(tmp, "out/unit-1/01-intro.html"))).toBe(true);
			expect(existsSync(path.join(tmp, "out/unit-2/01-intro.html"))).toBe(true);

			const cliEnv = {
				...process.env,
				INIT_CWD: "",
				npm_config_local_prefix: "",
			};

			// mr-md generate --help exits 0 and does NOT create 01---help.md
			const helpProc = Bun.spawnSync(["bun", cliPath, "generate", "--help"], {
				cwd: tmp,
				env: cliEnv,
			});
			expect(helpProc.exitCode).toBe(0);
			expect(existsSync(path.join(tmp, "01---help.md"))).toBe(false);

			// mr-md doctor --json emits valid, pure JSON on stdout
			const docProc = Bun.spawnSync(["bun", cliPath, "doctor", "--json"], {
				cwd: tmp,
				env: cliEnv,
			});
			expect(docProc.exitCode).toBe(0);
			const parsed = JSON.parse(docProc.stdout.toString());
			expect(parsed.lessonCount).toBe(2);
			expect(parsed.diagnostics).toEqual([]);
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("escapeScriptJson escapes HTML/JS-breaking characters and handles undefined", () => {
		expect(escapeScriptJson({ html: "</script>&<tag>\u2028\u2029" })).toBe(
			'{"html":"\\u003c/script\\u003e\\u0026\\u003ctag\\u003e\\u2028\\u2029"}',
		);
		expect(escapeScriptJson(undefined)).toBe("undefined");
	});

	test("setupExtension boots once, registers lifecycle, and wires navigate/device hooks", async () => {
		const prevWindow = (globalThis as Record<string, unknown>).window;
		const prevDocument = (globalThis as Record<string, unknown>).document;
		const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
		let bootCount = 0;
		let initCount = 0;
		let deviceEvents = 0;
		let registered: string | undefined;

		const fakeWindow = {
			MrMarkdown: {
				registerExtension(name: string) {
					registered = name;
				},
				on(event: string, listener: (...args: unknown[]) => void) {
					const list = listeners.get(event) ?? [];
					list.push(listener);
					listeners.set(event, list);
					return () => {};
				},
			},
		};
		const docListeners = new Map<string, Array<() => void>>();
		const fakeDocument = {
			readyState: "loading",
			addEventListener(event: string, cb: () => void) {
				const list = docListeners.get(event) ?? [];
				list.push(cb);
				docListeners.set(event, list);
			},
		};

		(globalThis as Record<string, unknown>).window = fakeWindow;
		(globalThis as Record<string, unknown>).document = fakeDocument;
		try {
			const opts = {
				boot: () => {
					bootCount += 1;
				},
				lifecycle: { beforeSwap: () => {} },
				init: () => {
					initCount += 1;
				},
				onDevice: () => {
					deviceEvents += 1;
				},
			};
			setupExtension("test-setup-ext", opts);
			setupExtension("test-setup-ext", opts);
			expect(bootCount).toBe(0);
			expect(initCount).toBe(0);

			fakeDocument.readyState = "interactive";
			for (const cb of docListeners.get("DOMContentLoaded") ?? []) cb();
			expect(bootCount).toBe(1);
			expect(initCount).toBe(2);
			expect(registered).toBe("test-setup-ext");

			// Re-running after DOM ready skips boot/registration but still runs init once.
			setupExtension("test-setup-ext", opts);
			expect(bootCount).toBe(1);
			expect(initCount).toBe(3);

			for (const cb of listeners.get("navigate") ?? []) cb();
			expect(initCount).toBe(4);
			for (const cb of listeners.get("device") ?? []) cb({ device: "phone", isPhone: true });
			expect(deviceEvents).toBe(1);
		} finally {
			(globalThis as Record<string, unknown>).window = prevWindow;
			(globalThis as Record<string, unknown>).document = prevDocument;
		}
	});

	test("setupExtension queues until window.MrMarkdown exists so hooks are not dropped", () => {
		const prevWindow = (globalThis as Record<string, unknown>).window;
		const prevDocument = (globalThis as Record<string, unknown>).document;
		const pendingWindow: {
			__mrmdPendingSetups?: Array<() => void>;
			MrMarkdown?: unknown;
		} = {};
		const fakeDocument = {
			readyState: "complete",
			addEventListener() {},
		};
		let booted = false;
		let navigated = 0;

		(globalThis as Record<string, unknown>).window = pendingWindow;
		(globalThis as Record<string, unknown>).document = fakeDocument;
		try {
			setupExtension("early-ext", {
				boot: () => {
					booted = true;
				},
				init: () => {
					navigated += 1;
				},
			});
			expect(booted).toBe(false);
			expect(pendingWindow.__mrmdPendingSetups?.length).toBe(1);

			const navListeners: Array<() => void> = [];
			pendingWindow.MrMarkdown = {
				registerExtension() {},
				on(event: string, cb: () => void) {
					if (event === "navigate") navListeners.push(cb);
					return () => {};
				},
			};
			for (const replay of pendingWindow.__mrmdPendingSetups?.splice(0) ?? []) {
				replay();
			}
			expect(booted).toBe(true);
			expect(navigated).toBe(1);
			for (const cb of navListeners) cb();
			expect(navigated).toBe(2);
		} finally {
			(globalThis as Record<string, unknown>).window = prevWindow;
			(globalThis as Record<string, unknown>).document = prevDocument;
		}
	});

	test("derives permissions and executes Phase 4 hooks: embeds, lessonBadges, themes, commands, and spaLayout", async () => {
		const ext = defineExtension({
			name: "phase4-full",
			setup() {},
			embeds: {
				".md": (embed) => ({
					type: "extension",
					name: "generic-md",
					props: { src: embed.src },
					body: "",
				}),
				".quiz.md": (embed, ctx) => {
					ctx.warn(`Matched quiz embed ${embed.src}`);
					return {
						type: "extension",
						name: "quiz-embed",
						props: {
							src: embed.src,
							prefix: String(ctx.settings.prefix ?? ""),
						},
						body: embed.alt ?? "",
					};
				},
				".skip.md": () => null,
			},
			lessonBadges: (lesson, ctx) => [
				{
					id: "quizzes",
					label: "1 quiz",
					pluralLabel: "quizzes",
					count: 2,
					minutes: 5,
					title: `${lesson.meta.title} (${String(ctx.settings.prefix ?? "")})`,
					summaryLabel: "2 quizzes",
					icon: '<svg viewBox="0 0 16 16" onclick="alert(1)"><script>pwn()</script><circle cx="8" cy="8" r="6"/></svg>',
				},
				{
					id: "bad-icon",
					label: "Clean label",
					icon: '<img src=x onerror="alert(1)">',
				},
			],
			themes: {
				"nord-slate": {
					label: "Nord Slate",
					tokens: {
						"--accent": "#5e81ac",
						"--surface": "rgb(236, 239, 244)",
					},
					darkTokens: {
						"--accent": "#88c0d0",
					},
					css: '.custom-nord { color: var(--accent); } /* </style><script>alert(1)</script> */',
				},
			},
			commands: [
				{
					name: "lint-course",
					description: "Validate course files",
					usage: "mr-md lint-course [--fix]",
					run: (args, ctx) => (args.includes("--fix") && ctx.projectRoot ? 0 : 1),
				},
			],
			layout: ({ defaultRender }) => defaultRender(),
			spaLayout: true,
		});

		const derived = deriveExtensionPermissions(ext);
		expect(derived).toEqual(
			expect.arrayContaining(["setup", "parse", "ast", "assets", "build", "layout"]),
		);

		const reg = new ExtensionRegistry();
		reg.register(ext, undefined, {
			settings: { prefix: "P4" },
			projectRoot: "/tmp/course",
		});

		// 1. embeds: longest-suffix-first (.quiz.md beats .md), case-insensitive & ignores query/hash
		expect(reg.hasEmbedHandler("./intro.QUIZ.MD?v=2#top")).toBe(true);
		expect(reg.hasEmbedHandler("./image.png")).toBe(false);
		const quizMatch = await reg.matchEmbed(
			{ src: "./check.QUIZ.MD?draft=1", alt: "Check" },
			{},
		);
		expect(quizMatch).toMatchObject({
			type: "extension",
			name: "quiz-embed",
			props: { src: "./check.QUIZ.MD?draft=1", prefix: "P4" },
			body: "Check",
		});
		expect(reg.getDiagnostics().some((d) => d.message.includes("Matched quiz embed"))).toBe(true);

		// Returning null from .skip.md falls through to .md handler
		const fallbackMatch = await reg.matchEmbed({ src: "./notes.skip.md" }, {});
		expect(fallbackMatch).toMatchObject({
			type: "extension",
			name: "generic-md",
		});

		// 2. lessonBadges: sanitizes SVG icon and drops malicious non-SVG markup
		const badges = reg.collectLessonBadges(
			{ meta: { title: "Kinematics", slug: "01-kinematics" }, blocks: [] },
			{},
		);
		expect(badges).toHaveLength(2);
		expect(badges[0]).toMatchObject({
			extensionName: "phase4-full",
			id: "quizzes",
			label: "1 quiz",
			pluralLabel: "quizzes",
			count: 2,
			minutes: 5,
			title: "Kinematics (P4)",
			summaryLabel: "2 quizzes",
		});
		expect(badges[0].icon).toContain('<circle cx="8" cy="8" r="6"></circle>');
		expect(badges[0].icon).not.toContain("<script>");
		expect(badges[0].icon).not.toContain("onclick");
		expect(badges[1].icon).toBeUndefined();

		// 3. themes: returns validated themes and renders safe light + dark CSS without </style> injection
		const themes = reg.getThemes();
		expect(themes).toHaveLength(1);
		expect(themes[0].id).toBe("nord-slate");
		expect(themes[0].label).toBe("Nord Slate");
		const themeCss = reg.renderThemeCss();
		expect(themeCss).toContain('html[data-palette="nord-slate"]');
		expect(themeCss).toContain("--accent: #5e81ac;");
		expect(themeCss).toContain('html[data-palette="nord-slate"][data-theme="dark"]');
		expect(themeCss).toContain("--accent: #88c0d0;");
		expect(themeCss).toContain("<\\/style>");
		expect(themeCss).not.toContain("</style>");

		// Rejects invalid theme IDs, invalid CSS var keys, and unsafe CSS token values
		expect(() =>
			reg.register(
				defineExtension({
					name: "bad-theme-id",
					themes: { Invalid_ID: { tokens: { "--a": "red" } } },
				}),
			),
		).toThrow(/invalid theme ID/);
		expect(() =>
			reg.register(
				defineExtension({
					name: "bad-var-key",
					themes: { clean: { tokens: { color: "red" } } },
				}),
			),
		).toThrow(/invalid CSS variable key/);
		expect(() =>
			reg.register(
				defineExtension({
					name: "bad-var-val",
					themes: {
						clean: { tokens: { "--a": "red; } body { display: none" } },
					},
				}),
			),
		).toThrow(/unsafe CSS value/);

		// 4. commands: lists and finds commands, runs them with context
		const cmds = reg.getCommands();
		expect(cmds).toHaveLength(1);
		const found = reg.findCommand("lint-course");
		expect(found?.usage).toBe("mr-md lint-course [--fix]");
		expect(
			await found?.run(["--fix"], {
				projectRoot: "/tmp/course",
				settings: {},
				config: {},
			}),
		).toBe(0);
		expect(reg.findCommand("missing-cmd")).toBeUndefined();

		// 5. spaLayout: spaLayout: true keeps hasNonSpaCustomLayout() false; default layout flips it true
		expect(reg.hasNonSpaCustomLayout()).toBe(false);
		reg.register(
			defineExtension({
				name: "doc-layout-ext",
				chapterLayout: ({ defaultRender }) => defaultRender(),
			}),
		);
		expect(reg.hasNonSpaCustomLayout()).toBe(true);
	});

	test("fallback useMrmd().history provides working in-memory transient view management", () => {
		const prevWindow = (globalThis as Record<string, unknown>).window;
		delete (globalThis as Record<string, unknown>).window;
		try {
			const sdk = useMrmd();
			const events: string[] = [];

			sdk.history.openTransient({
				kind: "sheet-a",
				id: "a1",
				onDismiss: (reason) => events.push(`dismiss-a:${reason ?? ""}`),
			});
			// Opening the same kind again is idempotent and does not dismiss
			sdk.history.openTransient({
				kind: "sheet-a",
				id: "a1",
				onDismiss: () => events.push("should-not-run"),
			});
			expect(events).toEqual([]);

			// Opening another kind dismisses the previous transient view
			sdk.history.openTransient({
				kind: "sheet-b",
				close: (reason) => events.push(`close-b:${reason}`),
				onDismiss: (reason) => events.push(`dismiss-b:${reason ?? ""}`),
			});
			expect(events).toEqual(["dismiss-a:navigation"]);

			// dismissTransient clears active without re-invoking onDismiss
			sdk.history.dismissTransient("sheet-b");
			expect(events).toEqual(["dismiss-a:navigation"]);

			// Now sheet-b can be opened again and forgotten
			sdk.history.openTransient({
				kind: "sheet-b",
				onDismiss: () => events.push("dismiss-b-2"),
			});
			sdk.history.forgetTransient("sheet-b");
			sdk.history.openTransient({ kind: "sheet-c" });
			expect(events).toEqual(["dismiss-a:navigation"]);
			sdk.history.dismissTransient("sheet-c");
		} finally {
			(globalThis as Record<string, unknown>).window = prevWindow;
		}
	});

	test("passes validated settings to beforeParse, transformLesson, slots, and blocks.render", async () => {
		const captured: Record<string, unknown> = {};
		const ext = defineExtension({
			name: "hook-settings-tuple",
			settings: z.object({
				label: z.string(),
				suffix: z.string().default("!"),
			}),
			beforeParse(source, ctx) {
				captured.beforeParse = ctx.settings;
				return source;
			},
			transformLesson(lesson, ctx) {
				captured.transformLesson = ctx.settings;
				return lesson;
			},
			slots: {
				bodyEnd(ctx) {
					captured.slotsBodyEnd = ctx.settings;
					const s = ctx.settings as { label?: string; suffix?: string } | undefined;
					return `<span data-ext-slot-settings="${s?.label ?? ""}${s?.suffix ?? ""}"></span>`;
				},
			},
			blocks: {
				badge: defineBlock({
					render(_block, ctx) {
						captured.blockRender = ctx.settings;
						return `<span class="ext-block-settings">${String(ctx.settings.label)}${String(ctx.settings.suffix)}</span>`;
					},
				}),
			},
		});

		const res = await renderLesson("# Title\n\n<badge />\n", {
			extensions: [[ext, { label: "Tuple" }]],
		});
		expect(captured).toEqual({
			beforeParse: { label: "Tuple", suffix: "!" },
			transformLesson: { label: "Tuple", suffix: "!" },
			slotsBodyEnd: { label: "Tuple", suffix: "!" },
			blockRender: { label: "Tuple", suffix: "!" },
		});
		expect(res.html).toContain('data-ext-slot-settings="Tuple!"');
		expect(res.html).toContain(
			'<span class="ext-block-settings">Tuple!</span>',
		);

		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-hook-settings-cfg-"));
		try {
			writeFileSync(path.join(tmp, "01-a.md"), "# A\n\n<badge />\n", "utf8");
			writeFileSync(
				path.join(tmp, "ext.mjs"),
				`export default {
					name: "hook-settings-config",
					settings: {
						"~standard": {
							validate(input) {
								const raw = input && typeof input === "object" ? input : {};
								return {
									value: {
										label: raw.label ?? "Default",
										suffix: raw.suffix ?? "!",
									},
								};
							},
						},
					},
					beforeParse(source, ctx) {
						return source + "\\n\\nbp-" + ctx.settings.label + ctx.settings.suffix + "\\n";
					},
					transformLesson(lesson, ctx) {
						return {
							...lesson,
							blocks: [
								...lesson.blocks,
								{ type: "extension", name: "badge", props: { hook: "tl:" + ctx.settings.label + ctx.settings.suffix }, body: "" },
							],
						};
					},
					slots: {
						bodyEnd(ctx) {
							return '<span data-cfg-slot="' + ctx.settings.label + ctx.settings.suffix + '"></span>';
						},
					},
					blocks: {
						badge: {
							render(block, ctx) {
								const tag = block.props.hook || "br";
								return { html: '<span data-tag="' + tag + '">' + ctx.settings.label + ctx.settings.suffix + '</span>' };
							},
						},
					},
				};`,
				"utf8",
			);
			writeFileSync(
				path.join(tmp, "mrmd.config.json"),
				JSON.stringify({
					extensions: [["./ext.mjs", { label: "Config" }]],
				}),
				"utf8",
			);

			await buildProjectAsync(tmp);
			const html = readFileSync(path.join(tmp, "out", "01-a.html"), "utf8");
			expect(html).toContain("bp-Config!");
			expect(html).toContain('data-cfg-slot="Config!"');
			expect(html).toContain('data-tag="tl:Config!">Config!</span>');
			expect(html).toContain('data-tag="br">Config!</span>');
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});
});
