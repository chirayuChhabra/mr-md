import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LessonBlocks } from "../../../src/builder/LessonBlocks.js";
import { ExtensionRegistry } from "../../../src/extensions/registry.js";
import { parseLesson } from "../../../src/parser/mdx.js";
import { mdToHtml } from "../../../src/renderer/markdown/index.js";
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

	test("separates known options from raw props so lab() does not leak controls into props", () => {
		class Blocks extends LessonBlocks {
			protected get contentBase() {
				return undefined;
			}
		}
		const lesson = new Blocks();
		lesson.lab("./basic.js", { amplitude: 2, freq: 3 } as never);
		const rawBlock = (lesson as unknown as { blocks: Array<Record<string, unknown>> }).blocks[0];
		const normalized = normalizeSimulationOptions(
			{
				controls: rawBlock.controls,
				amplitude: rawBlock.amplitude,
				freq: rawBlock.freq,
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
			registry.register(simulationsExtension(), undefined, { official: true });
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
});
