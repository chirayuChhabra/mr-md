import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverExtensionSkills } from "../../../src/cli/skill.js";
import { ExtensionRegistry } from "../../../src/extensions/registry.js";
import { parseLesson } from "../../../src/parser/mdx.js";
import { mdToHtml } from "../../../src/renderer/markdown/index.js";
import { lessonHistory } from "../src/client/history.js";
import { simulationsExtension } from "../src/index.js";
import { renderAnimation } from "../src/renderer/animation.js";
import { iframeDoc } from "../src/renderer/iframe.js";
import { renderInspectorTabs } from "../src/renderer/telemetry.js";
import {
	isSafeDependencyUrl,
	normalizeSimulationOptions,
} from "../src/shared/config.js";

describe("simulations extension audit regressions", () => {
	test("allows safe http(s), protocol-relative, and local script dependencies while blocking unsafe schemes", () => {
		expect(isSafeDependencyUrl("https://cdn.example.com/a.js")).toBe(true);
		expect(isSafeDependencyUrl("http://cdn.example.com/b.js")).toBe(true);
		expect(isSafeDependencyUrl("//cdn.example.com/proto.js")).toBe(true);
		expect(isSafeDependencyUrl("./vendor/local.js")).toBe(true);
		expect(isSafeDependencyUrl("javascript:alert(1)")).toBe(false);
		expect(isSafeDependencyUrl("data:text/javascript,alert(1)")).toBe(false);
		expect(isSafeDependencyUrl("vbscript:msgbox(1)")).toBe(false);

		const html = iframeDoc("window.bkSetup(() => {});", "{}", false, [
			"https://cdn.example.com/a.js",
			"//cdn.example.com/proto.js",
			"./local-dep.js",
			"javascript:alert(1)",
			"data:text/javascript,alert(1)",
		]);
		expect(html).toContain("src=&quot;https://cdn.example.com/a.js&quot;");
		expect(html).toContain("src=&quot;//cdn.example.com/proto.js&quot;");
		expect(html).toContain("src=&quot;./local-dep.js&quot;");
		expect(html).not.toContain("javascript:alert(1)");
		expect(html).not.toContain("data:text/javascript,alert(1)");
	});

	test("separates known options from raw props so controls do not leak into props", () => {
		const normalized = normalizeSimulationOptions(
			{
				controls: "interactive",
				amplitude: 2,
				freq: 3,
			},
			undefined,
		);
		expect(normalized.controls).toBe("interactive");
		expect(normalized.props).toEqual({ amplitude: 2, freq: 3 });
	});

	test("accepts type='simulation', JSON fenced bodies, query strings, and consistent steps alt labels", () => {
		const dir = mkdtempSync(join(tmpdir(), "mr-sim-regress-"));
		try {
			writeFileSync(join(dir, "block.js"), "window.bkSetup(800, 500, () => {});");
			writeFileSync(join(dir, "steps.js"), "window.bkSetup(800, 450, () => {});");
			writeFileSync(
				join(dir, "steps.config.json"),
				JSON.stringify({
					type: "steps",
					steps: [{ title: "Step 1", instruction: "Go" }],
				}),
			);

			const ext = simulationsExtension();
			const options = { contentBase: dir };

			const typedBlock = ext.transformLesson(
				{
					blocks: [
						{
							type: "extension",
							name: "simulation",
							props: { src: "./block.js", type: "simulation" },
							body: "",
						},
					],
				},
				{ options },
			);
			expect((typedBlock.blocks[0] as { props?: { type?: string } }).props?.type).toBe("block");

			const jsonBody = ext.transformLesson(
				{
					blocks: [
						{
							type: "extension",
							name: "simulation",
							props: {},
							body: JSON.stringify({ src: "./block.js", height: 320 }),
						},
					],
				},
				{ options },
			);
			expect((jsonBody.blocks[0] as { src?: string }).src).toBe("./block.js");
			expect((jsonBody.blocks[0] as { props?: { height?: number } }).props?.height).toBe(320);

			const parsedSteps = parseLesson("![Mission Alpha](./steps.js)\n", options, dir);
			const transformedSteps = ext.transformLesson(parsedSteps, { options });
			const stepBlock = transformedSteps.blocks.find(
				(b) => b.type === "extension" && b.name === "steps",
			) as { props?: { label?: string; caption?: string } } | undefined;
			expect(stepBlock?.props?.label).toBe("Mission Alpha");
			expect(stepBlock?.props?.caption).toBeUndefined();

			const renderSimBlock = ext.blocks?.simulation as any;
			const queryRendered = (
				typeof renderSimBlock === "function"
					? renderSimBlock
					: renderSimBlock.render
			)(
				{
					type: "extension",
					name: "simulation",
					src: "./block.js?v=1#top",
					props: { src: "./block.js?v=1#top" },
					body: "",
				},
				{ index: 0, options },
			);
			expect(queryRendered.html).toContain("bk-object");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("renders inline markdown and KaTeX inside nested callout embeds without leaking headings into TOC", () => {
		const dir = mkdtempSync(join(tmpdir(), "mr-sim-inline-md-"));
		try {
			writeFileSync(join(dir, "nested.js"), "window.bkSetup(800, 500, () => {});");
			writeFileSync(
				join(dir, "nested.config.json"),
				JSON.stringify({
					type: "block",
					label: "Nested Sim",
					caption: "## Hidden heading\n\nCaption with **bold**, $E=mc^2$, and `code`",
				}),
			);

			const registry = new ExtensionRegistry();
			registry.register(simulationsExtension());
			const options = { contentBase: dir, extensionRegistry: registry };

			const nestedRendered = mdToHtml(
				"> [!NOTE]\n> ![Nested](./nested.js)\n",
				options,
			);
			const nestedHtml =
				typeof nestedRendered === "string"
					? nestedRendered
					: (nestedRendered as { html: string }).html;
			expect(nestedHtml).toContain("<strong>bold</strong>");
			expect(nestedHtml).toContain("<code>code</code>");
			expect(nestedHtml).toContain("katex");
			expect(nestedHtml).not.toContain("Caption with **bold**");

			const topLevel = registry.renderBlock(
				{
					type: "extension",
					name: "simulation",
					src: "./nested.js",
					props: {
						src: "./nested.js",
						label: "Nested Sim",
						caption: "## Hidden heading\n\nCaption with **bold**",
					},
					body: "",
				},
				0,
				options,
			);
			expect(
				topLevel?.navItems?.some((n) => n.label.includes("Hidden heading")) ??
					false,
			).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("excludes status/non-numeric telemetry from Plot your own selectors", () => {
		const html = renderInspectorTabs(
			"sim-0",
			"<div>ctrl</div>",
			"<div>tel</div>",
			{
				regime: {
					label: "Damping regime",
					display: "status",
					states: [{ when: { op: "eq", value: "Underdamped" }, tone: "accent" }],
				},
				displacement: { label: "Displacement x", unit: "m", graph: true },
				velocity: { label: "Velocity v", unit: "m/s" },
			},
			false,
		);
		const xMatch = html.match(/<select data-graph-x>([\s\S]*?)<\/select>/);
		const yMatch = html.match(/<select data-graph-y>([\s\S]*?)<\/select>/);
		expect(xMatch?.[1]).not.toContain("Damping regime");
		expect(yMatch?.[1]).not.toContain("Damping regime");
		expect(yMatch?.[1]).toContain('<option value="displacement" selected>');
	});

	test("applies explicit height on animation blocks and does not re-init telemetry on device change", () => {
		const dir = mkdtempSync(join(tmpdir(), "mr-sim-anim-"));
		try {
			writeFileSync(join(dir, "anim.js"), "window.bkSetup(() => {});");
			const result = renderAnimation(
				{ type: "animation", src: "./anim.js", height: 240, loop: true },
				0,
				{ contentBase: dir },
			);
			expect(result.html).toContain('style="height:240px"');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}

		const entrySource = readFileSync(
			join(import.meta.dir, "../src/client/entry.ts"),
			"utf-8",
		);
		const deviceHandler = entrySource.match(
			/(?:onDevice:\s*\(|on\("device",)[\s\S]*?(?:\n\t\},|\}\);)/,
		);
		expect(deviceHandler?.[0]).toBeTruthy();
		expect(deviceHandler?.[0]).not.toContain("bkInitTelemetry");
	});

	test("handles .ts/.js/.tsx/.jsx embeds via embeds hook idempotently with transformLesson", async () => {
		const dir = mkdtempSync(join(tmpdir(), "mr-sim-embeds-"));
		try {
			writeFileSync(join(dir, "pendulum.ts"), "window.bkSetup(800, 500, () => {});");
			writeFileSync(
				join(dir, "pendulum.config.json"),
				JSON.stringify({ type: "block", height: 460, props: { length: 1.5 } }),
			);
			writeFileSync(join(dir, "guided.tsx"), "window.bkSetup(800, 450, () => {});");
			writeFileSync(
				join(dir, "guided.config.json"),
				JSON.stringify({
					type: "steps",
					steps: [{ title: "Step 1", instruction: "Observe" }],
				}),
			);
			writeFileSync(join(dir, "orbit.jsx"), "window.bkSetup(800, 500, () => {});");
			writeFileSync(
				join(dir, "orbit.config.json"),
				JSON.stringify({ type: "world", portal: "minimal" }),
			);

			const registry = new ExtensionRegistry();
			registry.register(simulationsExtension());
			const options = { contentBase: dir };

			expect(registry.hasEmbedHandler("./pendulum.TS?v=2#sim")).toBe(true);
			expect(registry.hasEmbedHandler("./demo.js")).toBe(true);
			expect(registry.hasEmbedHandler("./guided.tsx")).toBe(true);
			expect(registry.hasEmbedHandler("./orbit.jsx")).toBe(true);

			const simBlock = await registry.matchEmbed(
				{ src: "./pendulum.ts?v=2", alt: "Pendulum lab" },
				options,
			);
			expect(simBlock).toMatchObject({
				type: "extension",
				name: "simulation",
				src: "./pendulum.ts?v=2",
				props: {
					src: "./pendulum.ts?v=2",
					height: 460,
					props: { length: 1.5 },
					caption: "Pendulum lab",
				},
			});

			const stepsBlock = await registry.matchEmbed(
				{ src: "./guided.tsx", alt: "Guided Lab" },
				options,
			);
			expect(stepsBlock).toMatchObject({
				type: "extension",
				name: "steps",
				props: { label: "Guided Lab" },
			});

			const worldBlock = await registry.matchEmbed(
				{ src: "./orbit.jsx", alt: "Orbit World" },
				options,
			);
			expect(worldBlock).toMatchObject({
				type: "extension",
				name: "world",
				props: { caption: "Orbit World", portal: "minimal" },
			});

			// Remote scripts are ignored by embeds
			const remoteBlock = await registry.matchEmbed(
				{ src: "https://example.com/sim.js", alt: "Remote" },
				options,
			);
			expect(remoteBlock).toBeUndefined();

			// Passing already-embedded blocks through transformLesson is idempotent
			const lesson = {
				meta: { title: "Sim Embeds", slug: "sim-embeds" },
				blocks: [simBlock!, stepsBlock!, worldBlock!],
			};
			const transformed = await registry.transformLesson(lesson, options);
			expect(transformed.blocks[0]).toBe(simBlock);
			expect(transformed.blocks[1]).toBe(stepsBlock);
			expect(transformed.blocks[2]).toBe(worldBlock);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("contributes lessonBadges for simulation, animation, world, and steps blocks", () => {
		const registry = new ExtensionRegistry();
		registry.register(simulationsExtension());

		expect(
			registry.collectLessonBadges(
				{
					meta: { title: "Plain", slug: "plain" },
					blocks: [{ type: "markdown", src: "Hello" }],
				},
				{},
			),
		).toEqual([]);

		const single = registry.collectLessonBadges(
			{
				meta: { title: "Single", slug: "single" },
				blocks: [
					{
						type: "extension",
						name: "simulation",
						props: { src: "./sim.ts" },
						body: "",
					},
				],
			},
			{},
		);
		expect(single).toHaveLength(1);
		expect(single[0]).toMatchObject({
			extensionName: "@mr-md/simulations",
			id: "simulations",
			count: 1,
			label: "1 Sim",
			pluralLabel: "Sims",
			summaryLabel: "Simulation",
			title: "1 interactive simulation",
			minutes: 2,
		});
		expect(single[0].icon).toContain("<polygon");

		const multi = registry.collectLessonBadges(
			{
				meta: { title: "Multi", slug: "multi" },
				blocks: [
					{ type: "extension", name: "simulation", props: {}, body: "" },
					{ type: "extension", name: "animation", props: {}, body: "" },
					{ type: "extension", name: "world", props: {}, body: "" },
					{ type: "extension", name: "steps", props: {}, body: "" },
				],
			},
			{},
		);
		expect(multi).toHaveLength(1);
		expect(multi[0]).toMatchObject({
			id: "simulations",
			count: 4,
			label: "4 Sims",
			pluralLabel: "Sims",
			summaryLabel: "Simulation",
			title: "4 interactive simulations",
			minutes: 8,
		});
	});

	test("lessonHistory reads public window.MrMarkdown.history and package.json declares mr-md-simulations skill", () => {
		const opened: string[] = [];
		const dismissed: string[] = [];
		const forgotten: string[] = [];
		const fakeWin = {
			MrMarkdown: {
				history: {
					openTransient(view: { kind: string }) {
						opened.push(view.kind);
					},
					dismissTransient(kind: string) {
						dismissed.push(kind);
					},
					forgetTransient(kind: string) {
						forgotten.push(kind);
					},
				},
			},
		} as unknown as Window;

		const adapter = lessonHistory(fakeWin);
		adapter.openTransient({ kind: "lab", close: () => {} });
		adapter.dismissTransient("lab");
		adapter.forgetTransient("world");
		expect(opened).toEqual(["lab"]);
		expect(dismissed).toEqual(["lab"]);
		expect(forgotten).toEqual(["world"]);

		// Falls back cleanly to noop when history is absent
		const fallback = lessonHistory({} as Window);
		expect(() => fallback.dismissTransient("lab")).not.toThrow();

		// package.json skill manifest is discoverable by core skill CLI
		const pkgRoot = join(import.meta.dir, "..");
		const skills = discoverExtensionSkills(pkgRoot);
		expect(skills.some((s) => s.name === "mr-md-simulations")).toBe(true);
	});
});
