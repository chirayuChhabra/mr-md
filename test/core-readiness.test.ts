import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { ExtensionRegistry } from "../src/extensions/registry.js";
import { parseLesson } from "../src/parser/mdx.js";
import { renderHeading } from "../src/renderer/blocks/heading.js";
import { renderImage } from "../src/renderer/blocks/image.js";
import { renderMarkdown } from "../src/renderer/blocks/markdown.js";
import { renderLayout } from "../src/renderer/templates/layout.js";
import { defaultExtensions } from "../src/stdlib/index.js";
import type { Lesson } from "../src/types.js";

describe("Core beta readiness fixes", () => {
	test("non-image file embeds fail in strict mode and warn in tolerant mode without a matching extension", () => {
		expect(() =>
			renderImage({ type: "image", src: "./checkup.quiz.md" }, 0, {
				strict: true,
			}),
		).toThrow(/\.quiz\.md/);
		expect(() =>
			renderImage({ type: "image", src: "./quiz.json" }, 0, { strict: true }),
		).toThrow(/\.json/);
		expect(() =>
			renderImage({ type: "image", src: "./wave.ts" }, 0, { strict: true }),
		).toThrow(/\.ts/);
		const tolerant = renderImage({ type: "image", src: "./quiz.json" }, 0, {
			strict: false,
		});
		expect(tolerant.html).toContain("bk-callout--warning");
		expect(tolerant.html).toContain(".json");
		expect(tolerant.html).not.toContain("@mr-md/quiz");
		expect(tolerant.html).not.toContain("@mr-md/simulations");
	});

	test("parseLesson treats <quiz> tags as extension blocks when registered", () => {
		const registry = new ExtensionRegistry({ mode: "trusted" });
		for (const ext of defaultExtensions) {
			registry.register(ext, undefined, { builtin: true });
		}
		registry.register({
			name: "custom-quiz-ext",
			apiVersion: 1,
			blocks: {
				quiz: {
					render: (block) => ({
						html: `<div class="custom-quiz">${block.type === "extension" ? block.body : ""}</div>`,
					}),
				},
			},
		});
		const lesson = parseLesson("<quiz>\nQuestion?\n</quiz>", {
			extensionRegistry: registry,
		});
		expect(lesson.blocks).toHaveLength(1);
		expect(lesson.blocks[0].type).toBe("extension");
		if (lesson.blocks[0].type === "extension") {
			expect(lesson.blocks[0].name).toBe("quiz");
			expect(lesson.blocks[0].body).toBe("Question?");
		}
	});

	test("renderHeading shares the per-lesson heading ID counter", () => {
		const registry = new ExtensionRegistry({ mode: "trusted" });
		const lesson: Lesson = { meta: { title: "Demo", slug: "demo" }, blocks: [] };
		const opts = { extensionRegistry: registry };
		const first = renderHeading(
			{ type: "heading", src: "Intro" },
			0,
			opts,
			lesson,
		);
		const second = renderMarkdown(
			{ type: "markdown", src: "## Intro" },
			1,
			opts,
			undefined,
			lesson,
		);
		const id1 = first.html.match(/id="([^"]+)"/)?.[1];
		const id2 = second.html.match(/id="([^"]+)"/)?.[1];
		expect(id1).toBeDefined();
		expect(id2).toBeDefined();
		expect(id1).not.toBe(id2);
	});

	test("layout emits palette/UI defaults and guards localStorage reads", () => {
		const html = renderLayout("Test", undefined, "", "<p>Hi</p>", {
			palette: "field",
			ui: "neo",
			theme: "dark",
		});
		expect(html).toContain('data-bk-palette-default="field"');
		expect(html).toContain('data-bk-ui-default="neo"');
		expect(html).toMatch(/try\s*\{\s*t = localStorage\.getItem\("bk-theme"\)/);
	});

	test("desktop maximize toggles core figure and Escape closes it", async () => {
		const dom = new JSDOM(
			`<!doctype html><html><body>
				<figure class="bk-object bk-object--neutral">
					<div class="bk-object-header">
						<span class="bk-object-kicker">image</span>
						<div class="bk-object-actions">
							<button type="button" class="bk-object-maximize" aria-label="Expand" title="Expand"></button>
						</div>
					</div>
					<div class="bk-media bk-media--image"><img src="a.png" alt=""></div>
				</figure>
			</body></html>`,
		);
		const prevWindow = globalThis.window;
		const prevDocument = globalThis.document;
		const prevHTMLElement = globalThis.HTMLElement;
		const prevElement = globalThis.Element;
		const prevMouseEvent = globalThis.MouseEvent;
		const prevKeyboardEvent = globalThis.KeyboardEvent;
		Object.assign(globalThis, {
			window: dom.window,
			document: dom.window.document,
			HTMLElement: dom.window.HTMLElement,
			Element: dom.window.Element,
			MouseEvent: dom.window.MouseEvent,
			KeyboardEvent: dom.window.KeyboardEvent,
		});
		dom.window.matchMedia = () =>
			({
				matches: false,
				media: "",
				onchange: null,
				addEventListener() {},
				removeEventListener() {},
				addListener() {},
				removeListener() {},
				dispatchEvent() {
					return false;
				},
			}) as MediaQueryList;
		try {
			const { bkWireMedia } = await import("../src/client/media.js");
			bkWireMedia();
			const figure = dom.window.document.querySelector(".bk-object")!;
			const btn = dom.window.document.querySelector<HTMLButtonElement>(
				".bk-object-maximize",
			)!;
			btn.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
			expect(figure.classList.contains("bk-object--maximized")).toBe(true);
			expect(btn.getAttribute("aria-label")).toBe("Exit expanded view");
			dom.window.document.dispatchEvent(
				new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
			);
			expect(figure.classList.contains("bk-object--maximized")).toBe(false);
			expect(btn.getAttribute("aria-label")).toBe("Expand");
		} finally {
			Object.assign(globalThis, {
				window: prevWindow,
				document: prevDocument,
				HTMLElement: prevHTMLElement,
				Element: prevElement,
				MouseEvent: prevMouseEvent,
				KeyboardEvent: prevKeyboardEvent,
			});
			dom.window.close();
		}
	});
});
