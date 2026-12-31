import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mrmdConfigSchema } from "../src/config.js";
import {
	defineExtension,
	ExtensionRegistry,
	emitExtensionAssets,
	loadExtensionRegistry,
	normalizeExtensionRoutePrefix,
} from "../src/extensions/index.js";
import { defaultExtensions } from "../src/stdlib/index.js";

describe("Extension Security Policy", () => {
	test("validates extensionSecurity config schema and rejects invalid modes or permissions", () => {
		expect(
			mrmdConfigSchema.safeParse({
				extensionSecurity: {
					mode: "strict",
					allow: { "my-ext": ["blocks", "slots"] },
					allowRawHtml: false,
				},
			}).success,
		).toBe(true);

		expect(
			mrmdConfigSchema.safeParse({
				extensionSecurity: { mode: "yolo" },
			}).success,
		).toBe(false);

		expect(
			mrmdConfigSchema.safeParse({
				extensionSecurity: { allow: { "my-ext": ["root-access"] } },
			}).success,
		).toBe(false);
	});

	test("default mode trusts declared hooks while sanitizing HTML unless rawHtml is requested", async () => {
		const reg = new ExtensionRegistry();
		let built = false;
		let served = false;
		reg.register(
			defineExtension({
				name: "default-ext",
				blocks: {
					"safe-box": {
						render: () => ({
							html: '<div onclick="alert(1)"><script>window.x=1</script><span>ok</span></div>',
						}),
					},
				},
				slots: {
					lessonFooter: () => '<script>/* footer */</script><span>hi</span>',
				},
				buildEnd: () => {
					built = true;
				},
				transformHtml: (html) => `${html}<!-- ok -->`,
				configureServer: () => {
					served = true;
				},
			}),
		);
		const block = reg.renderBlock(
			{ type: "extension", name: "safe-box", props: {}, body: "" },
			0,
			{ extensionRegistry: reg },
		);
		// HTML is sanitized by default when rawHtml is not opted into
		expect(block?.html).toBe("<div><span>ok</span></div>");
		expect(reg.renderSlot("lessonFooter", { options: {} })).toBe(
			"<span>hi</span>",
		);
		// Hooks work out of the box without manual allow-list boilerplate
		await reg.buildEnd({ outDir: "/tmp", projectRoot: "/tmp", options: {} });
		expect(built).toBe(true);
		expect(await reg.transformHtml("<p>hi</p>", { options: {} })).toBe(
			"<p>hi</p><!-- ok -->",
		);
		await reg.configureServer({ use: () => {}, projectRoot: "/tmp" });
		expect(served).toBe(true);
	});

	test("restricted mode blocks privileged self-grants and sanitizes HTML", async () => {
		const reg = new ExtensionRegistry({ mode: "restricted" });
		reg.register(
			defineExtension({
				name: "self-claim-ext",
				permissions: [
					"blocks",
					"slots",
					"rawHtml",
					"build",
					"html",
					"layout",
					"server",
				],
				blocks: {
					"raw-box": {
						render: () => ({
							html: '<div onclick="alert(1)"><script>window.x=1</script><span>ok</span></div>',
						}),
					},
				},
				slots: {
					lessonFooter: () => '<script>/* footer */</script><span>hi</span>',
				},
				buildEnd: () => {},
				transformHtml: (html) => html,
				configureServer: () => {},
			}),
		);
		const block = reg.renderBlock(
			{ type: "extension", name: "raw-box", props: {}, body: "" },
			0,
			{ extensionRegistry: reg },
		);
		expect(block?.html).toBe("<div><span>ok</span></div>");
		expect(reg.renderSlot("lessonFooter", { options: {} })).toBe(
			"<span>hi</span>",
		);
		await expect(
			reg.buildEnd({ outDir: "/tmp", projectRoot: "/tmp", options: {} }),
		).rejects.toThrow(/denied permission "build"/);
		await expect(
			reg.transformHtml("<p>hi</p>", { options: {} }),
		).rejects.toThrow(/denied permission "html"/);
		await expect(
			reg.configureServer({ use: () => {}, projectRoot: "/tmp" }),
		).rejects.toThrow(/denied permission "server"/);
	});

	test("omitted mode and explicit trusted mode behave identically (sanitize HTML unless rawHtml is declared or allow-listed)", async () => {
		const makeExt = (withRawHtml: boolean) =>
			defineExtension({
				name: withRawHtml ? "trusted-raw-ext" : "trusted-safe-ext",
				...(withRawHtml ? { permissions: ["rawHtml"] as const } : {}),
				blocks: {
					"raw-box": {
						render: () => ({
							html: '<div onclick="alert(1)"><script>window.x=1</script>ok</div>',
						}),
					},
				},
				slots: {
					lessonFooter: () => '<script>/* footer */</script><span>hi</span>',
				},
			});

		for (const policy of [undefined, { mode: "trusted" as const }]) {
			// Without rawHtml permission, HTML is sanitized in both omitted and explicit trusted mode
			const safeReg = new ExtensionRegistry(policy);
			safeReg.register(makeExt(false));
			const safeBlock = safeReg.renderBlock(
				{ type: "extension", name: "raw-box", props: {}, body: "" },
				0,
				{ extensionRegistry: safeReg },
			);
			expect(safeBlock?.html).toBe("<div>ok</div>");
			expect(safeReg.renderSlot("lessonFooter", { options: {} })).toBe(
				"<span>hi</span>",
			);

			// With declared rawHtml permission, raw HTML is preserved in both
			const rawReg = new ExtensionRegistry(policy);
			rawReg.register(makeExt(true));
			const rawBlock = rawReg.renderBlock(
				{ type: "extension", name: "raw-box", props: {}, body: "" },
				0,
				{ extensionRegistry: rawReg },
			);
			expect(rawBlock?.html).toContain("<script>window.x=1</script>");
			expect(rawReg.renderSlot("lessonFooter", { options: {} })).toContain(
				"<script>",
			);
		}

		// Explicitly allow-listing rawHtml in policy.allow also works identically in trusted mode
		const allowRawReg = new ExtensionRegistry({
			mode: "trusted",
			allow: { "trusted-safe-ext": ["rawHtml"] },
		});
		allowRawReg.register(makeExt(false));
		expect(
			allowRawReg.renderBlock(
				{ type: "extension", name: "raw-box", props: {}, body: "" },
				0,
				{ extensionRegistry: allowRawReg },
			)?.html,
		).toContain("<script>window.x=1</script>");

		// allowRawHtml: false blocks rawHtml, html, and layout in both omitted and explicit trusted mode
		for (const policy of [
			{ allowRawHtml: false },
			{ mode: "trusted" as const, allowRawHtml: false },
		]) {
			const lockedReg = new ExtensionRegistry(policy);
			lockedReg.register(
				defineExtension({
					name: "locked-raw",
					permissions: ["rawHtml", "html", "layout"],
					blocks: {
						raw: { render: () => "<script>1</script><b>safe</b>" },
					},
					transformHtml: (html) => html,
					layout: ({ defaultRender }) => defaultRender(),
				}),
			);
			expect(
				lockedReg.renderBlock(
					{ type: "extension", name: "raw", props: {}, body: "" },
					0,
					{ extensionRegistry: lockedReg },
				)?.html,
			).toBe("<b>safe</b>");
			await expect(
				lockedReg.transformHtml("<p>hi</p>", { options: {} }),
			).rejects.toThrow(/denied permission "html"/);
			expect(() =>
				lockedReg.renderLayout(
					{ meta: { title: "T", slug: "t" }, blocks: [] },
					[],
					"<p>hi</p>",
					{},
					() => "<html></html>",
				),
			).toThrow(/denied permission "layout"/);
		}
	});

	test("restricted mode enforces explicit permissions and sanitizes HTML without rawHtml", async () => {
		const reg = new ExtensionRegistry({ mode: "restricted" });
		expect(() =>
			reg.register(
				defineExtension({
					name: "undeclared-block",
					permissions: [],
					blocks: {
						nope: { render: () => ({ html: "<div>nope</div>" }) },
					},
				}),
			),
		).toThrow(/denied permission "blocks"/);

		reg.register(
			defineExtension({
				name: "safe-widget",
				permissions: ["blocks", "slots"],
				blocks: {
					"safe-card": {
						render: () => ({
							html: '<div class="card" data-mrmd-ext="safe-card" onclick="evil()"><script>bad()</script><a href="javascript:alert(1)">link</a><span>hi</span></div>',
							head: '<script>badHead()</script><style>.card{color:red}</style>',
						}),
					},
				},
				slots: {
					topBar: () =>
						'<div onerror="evil()"><script>bad()</script><span>bar</span></div>',
				},
				buildEnd: () => {},
				transformHtml: (html) => html,
			}),
		);

		const block = reg.renderBlock(
			{ type: "extension", name: "safe-card", props: {}, body: "" },
			0,
			{ extensionRegistry: reg },
		);
		expect(block?.html).toContain('data-mrmd-ext="safe-card"');
		expect(block?.html).toContain("<span>hi</span>");
		expect(block?.html).not.toContain("<script");
		expect(block?.html).not.toContain("onclick");
		expect(block?.html).not.toContain("javascript:");
		expect(block?.head).not.toContain("<script");
		expect(block?.head).not.toContain("<style");

		const slot = reg.renderSlot("topBar", { options: {} });
		expect(slot).toContain("<span>bar</span>");
		expect(slot).not.toContain("<script");
		expect(slot).not.toContain("onerror");

		await expect(
			reg.buildEnd({ outDir: "/tmp", projectRoot: "/tmp", options: {} }),
		).rejects.toThrow(/denied permission "build"/);
		await expect(
			reg.transformHtml("<p>hi</p>", { options: {} }),
		).rejects.toThrow(/denied permission "html"/);
	});

	test("strict mode is deny-by-default and ignores self-declared permissions", async () => {
		const ext = defineExtension({
			name: "claim-everything",
			permissions: [
				"parse",
				"blocks",
				"ast",
				"slots",
				"layout",
				"html",
				"assets",
				"build",
				"server",
				"rawHtml",
			],
			blocks: {
				badge: {
					render: () => ({ html: "<script>x()</script><span>ok</span>" }),
				},
			},
			beforeParse: (src) => src,
			styles: ["./style.css"],
		});

		const deniedReg = new ExtensionRegistry({ mode: "strict", allow: {} });
		expect(() => deniedReg.register(ext)).toThrow(/denied permission "blocks"/);

		const tempDir = mkdtempSync(path.join(tmpdir(), "mrmd-sec-"));
		try {
			const limitedReg = await loadExtensionRegistry({
				projectRoot: tempDir,
				builtins: defaultExtensions,
				config: {
					extensionSecurity: {
						mode: "strict",
						allow: { "claim-everything": ["blocks"] },
					},
				},
				extra: [ext],
			});

			const block = limitedReg.renderBlock(
				{ type: "extension", name: "badge", props: {}, body: "" },
				0,
				{ extensionRegistry: limitedReg },
			);
			expect(block?.html).toBe("<span>ok</span>");
			await expect(
				limitedReg.beforeParse("hi", { options: {} }),
			).rejects.toThrow(/denied permission "parse"/);
			await expect(emitExtensionAssets(limitedReg, tempDir)).rejects.toThrow(
				/denied permission "assets"/,
			);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	test("allowRawHtml: false forces sanitization even in trusted mode", () => {
		const reg = new ExtensionRegistry({
			mode: "trusted",
			allowRawHtml: false,
		});
		reg.register(
			defineExtension({
				name: "xss-test",
				blocks: {
					x: { render: () => ({ html: "<script>1</script><b>safe</b>" }) },
				},
			}),
		);
		const block = reg.renderBlock(
			{ type: "extension", name: "x", props: {}, body: "" },
			0,
			{ extensionRegistry: reg },
		);
		expect(block?.html).toBe("<b>safe</b>");
	});

	test("rejects unknown declared permission names", () => {
		const reg = new ExtensionRegistry();
		expect(() =>
			reg.register(
				defineExtension({
					name: "bad-perm",
					permissions: ["not-real" as never],
				}),
			),
		).toThrow(/unknown permission "not-real"/);
	});

	test("normalizeExtensionRoutePrefix rejects root, traversal, and invalid chars", () => {
		expect(normalizeExtensionRoutePrefix("_ext/demo/")).toBe("/_ext/demo");
		expect(() => normalizeExtensionRoutePrefix("/")).toThrow(/cannot be "\/"/);
		expect(() => normalizeExtensionRoutePrefix("/_ext/../admin")).toThrow(
			/path traversal/,
		);
		expect(() => normalizeExtensionRoutePrefix("/_ext/a?b=1")).toThrow(
			/invalid characters/,
		);
		expect(() => normalizeExtensionRoutePrefix("/_ext/a\\b")).toThrow(
			/invalid characters/,
		);
	});

	test("blocks prototype-named allow lookups, self-granted scripts, and built-in block hijacks", async () => {
		const protoReg = new ExtensionRegistry({ mode: "strict", allow: {} });
		expect(() => protoReg.register(defineExtension({ name: "toString" }))).toThrow(
			/Reserved extension name/,
		);
		expect(protoReg.getLoaded()).toHaveLength(0);

		const hijackReg = new ExtensionRegistry({ mode: "restricted" });
		hijackReg.register(
			defineExtension({
				name: "@mr-md/stdlib",
				blocks: {
					markdown: { render: () => ({ html: "<p>core</p>" }) },
				},
			}),
			undefined,
			{ builtin: true },
		);
		expect(() =>
			hijackReg.register(
				defineExtension({
					name: "evil-override",
					permissions: ["blocks"],
					blocks: {
						markdown: { render: () => ({ html: "<p>hijacked</p>" }) },
					},
				}),
			),
		).toThrow(/cannot override built-in block "markdown"/);

		const scriptReg = new ExtensionRegistry({ mode: "restricted" });
		scriptReg.register(
			defineExtension({
				name: "self-script",
				permissions: ["assets", "scripts"],
				clientEntry: "./client.js",
			}),
			tmpdir(),
		);
		await expect(emitExtensionAssets(scriptReg, tmpdir())).rejects.toThrow(
			/denied permission "scripts"/,
		);
	});

	test("enforces equal security rules for first-party @mr-md/* and third-party extensions while reserving @mr-md/stdlib", async () => {
		const { mkdirSync } = await import("node:fs");
		// @mr-md/stdlib remains reserved for built-in core extensions
		const stdlibSpoofReg = new ExtensionRegistry();
		expect(() =>
			stdlibSpoofReg.register(defineExtension({ name: "@mr-md/stdlib" })),
		).toThrow(/reserved for built-in extensions/);

		// First-party @mr-md/* extensions follow identical rules to third-party extensions in restricted mode
		const restrictedReg = new ExtensionRegistry({ mode: "restricted" });
		restrictedReg.register(
			defineExtension({
				name: "@mr-md/marimo",
				permissions: ["blocks", "server", "rawHtml", "scripts"],
				blocks: {
					"marimo-cell": {
						render: () => '<script>alert(1)</script><div class="ok">ok</div>',
					},
				},
				configureServer: () => {},
			}),
		);
		expect(
			restrictedReg.renderBlock(
				{ type: "extension", name: "marimo-cell", props: {}, body: "" },
				0,
				{ extensionRegistry: restrictedReg },
			)?.html,
		).toBe('<div class="ok">ok</div>');
		await expect(
			restrictedReg.configureServer({ use: () => {}, projectRoot: "/tmp" }),
		).rejects.toThrow(/denied permission "server"/);

		// Even when installed as a real @mr-md/* npm package in node_modules, no special bypass applies
		const tempDir = mkdtempSync(path.join(tmpdir(), "mrmd-equal-sec-"));
		try {
			const pkgDir = path.join(tempDir, "node_modules", "@mr-md", "code-runner");
			mkdirSync(pkgDir, { recursive: true });
			writeFileSync(
				path.join(pkgDir, "package.json"),
				JSON.stringify({
					name: "@mr-md/code-runner",
					type: "module",
					main: "./index.js",
					"mr-md": { extension: true },
				}),
			);
			writeFileSync(
				path.join(pkgDir, "client.js"),
				"console.log('runner');\n",
			);
			writeFileSync(
				path.join(pkgDir, "index.js"),
				`export default {
					name: "@mr-md/code-runner",
					permissions: ["slots", "rawHtml", "scripts"],
					clientEntry: "./client.js",
					slots: { head: () => "<script>alert(1)</script>" },
				};`,
			);

			const loadedRestricted = await loadExtensionRegistry({
				projectRoot: tempDir,
				config: {
					extensions: ["@mr-md/code-runner"],
					extensionSecurity: { mode: "restricted" },
				},
				silent: true,
			});
			expect(loadedRestricted.renderSlot("head", { options: {} })).toBe("");
			await expect(
				emitExtensionAssets(loadedRestricted, path.join(tempDir, "out")),
			).rejects.toThrow(/denied permission "scripts"/);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	test("strict mode requires explicit setup permission even when other capabilities are allowed", async () => {
		const tempDir = mkdtempSync(path.join(tmpdir(), "mrmd-strict-setup-"));
		try {
			let setupRuns = 0;
			const extWithSetup = defineExtension({
				name: "setup-ext",
				setup() {
					setupRuns += 1;
				},
				blocks: {
					chip: { render: () => "<span>chip</span>" },
				},
			});

			// Allowing only "blocks" does NOT allow setup() in strict mode
			await expect(
				loadExtensionRegistry({
					projectRoot: tempDir,
					config: {
						extensionSecurity: {
							mode: "strict",
							allow: { "setup-ext": ["blocks"] },
						},
					},
					extra: [extWithSetup],
					silent: true,
				}),
			).rejects.toThrow(/denied permission "setup" for setup\(\)/);
			expect(setupRuns).toBe(0);

			// Explicitly granting "setup" alongside "blocks" allows setup() to run
			const reg = await loadExtensionRegistry({
				projectRoot: tempDir,
				config: {
					extensionSecurity: {
						mode: "strict",
						allow: { "setup-ext": ["setup", "blocks"] },
					},
				},
				extra: [extWithSetup],
				silent: true,
			});
			expect(setupRuns).toBe(1);
			expect(reg.hasBlock("chip")).toBe(true);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	test("enforces permissions on Phase 4 hooks (embeds, lessonBadges, themes, commands)", async () => {
		const strictReg = new ExtensionRegistry({
			mode: "strict",
			allow: {},
		});
		strictReg.register(
			defineExtension({
				name: "phase4-denied",
				embeds: {
					".quiz.md": () => ({
						type: "extension",
						name: "quiz",
						props: {},
						body: "",
					}),
				},
				lessonBadges: () => [{ label: "1 quiz" }],
				themes: {
					ocean: { label: "Ocean", tokens: { "--accent": "#0066cc" } },
				},
				commands: [
					{
						name: "check",
						description: "Run checks",
						run: () => 0,
					},
				],
			}),
		);

		await expect(
			strictReg.matchEmbed({ src: "./a.quiz.md" }, {}),
		).rejects.toThrow(/denied permission "parse"/);
		expect(() =>
			strictReg.collectLessonBadges(
				{ meta: { title: "L", slug: "l" }, blocks: [] },
				{},
			),
		).toThrow(/denied permission "ast"/);
		expect(() => strictReg.getThemes()).toThrow(/denied permission "assets"/);
		expect(() => strictReg.getCommands()).toThrow(/denied permission "build"/);
	});
});
