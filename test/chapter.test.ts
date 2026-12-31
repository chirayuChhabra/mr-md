import { describe, expect, test } from "bun:test";
import { ExtensionRegistry } from "../src/extensions/registry.js";
import { defineExtension } from "../src/extensions/types.js";
import { renderChapter } from "../src/renderer/chapter.js";
import { renderChapterTimeline } from "../src/renderer/components/timeline.js";
import type { Chapter } from "../src/types.js";

describe("Chapter Renderer", () => {
	const mockChapter: Chapter = {
		meta: {
			title: "My Chapter",
			description: "A test chapter",
		},
		lessons: [
			{
				meta: { title: "Lesson 1", slug: "lesson-1" },
				blocks: [],
			},
			{
				meta: { title: "Lesson 2", slug: "lesson-2", description: "Desc 2" },
				blocks: [],
			},
		],
	};

	test("should render a chapter page", () => {
		const html = renderChapter(mockChapter, { theme: "light" });
		expect(html).toContain("My Chapter");
		expect(html).toContain("A test chapter");
		expect(html).toContain("lesson-1.html");
		expect(html).toContain("Lesson 1");
		expect(html).toContain("lesson-2.html");
		expect(html).toContain("Lesson 2");
		expect(html).toContain('id="bk-sidebar-collapse"');
		expect(html).toContain('id="bk-sidebar-expand"');
		expect(html.match(/<main class="bk-main">/g)?.length).toBe(1);
	});

	test("should render chapter timeline", () => {
		const html = renderChapterTimeline(mockChapter);
		expect(html).toContain("bk-timeline");
		expect(html).toContain("Lesson 1");
		expect(html).toContain("lesson-1.html");
		expect(html).toContain("Lesson 2");
		expect(html).toContain("Desc 2");
		expect(html).toContain("lesson-2.html");
	});

	test("should handle missing chapter description", () => {
		const noDescChapter: any = {
			meta: { title: "No Desc", slug: "no-desc" },
			lessons: [],
		};
		const html = renderChapter(noDescChapter);
		expect(html).toContain("No Desc");
		expect(html).not.toContain('class="bk-deck"');
	});

	test("should render course dashboard stats and extension lessonBadges", () => {
		const richChapter: Chapter = {
			meta: {
				title: "Interactive Physics",
				description: "Learn physics with interactive labs",
			},
			lessons: [
				{
					meta: { title: "Quantum Intro", slug: "quantum-intro" },
					blocks: [
						{
							type: "markdown",
							src: "Welcome to quantum mechanics. This is a very interesting field of physics.",
						},
						{
							type: "extension",
							name: "lab",
							props: {},
							body: "",
							src: "./labs/wave.js",
						},
					],
				},
				{
					meta: { title: "Next Steps", slug: "next-steps" },
					blocks: [{ type: "markdown", src: "More reading." }],
				},
			],
		};

		// Without an extension providing lessonBadges, no hardcoded simulation badges appear.
		const bareHtml = renderChapter(richChapter);
		expect(bareHtml).toContain("bk-chapter-dashboard");
		expect(bareHtml).toContain("bk-chapter-stats-bar");
		expect(bareHtml).toContain("<strong>2</strong> Lessons");
		expect(bareHtml).not.toContain("Simulation");
		expect(bareHtml).not.toContain("bk-badge-ext");
		expect(renderChapterTimeline(richChapter)).not.toContain("bk-badge-sim");
		expect(bareHtml).toContain('id="bk-hero-continue-btn"');
		expect(bareHtml).toContain("quantum-intro.html");
		expect(bareHtml).toContain("bk-timeline-node-index");

		// With an extension contributing lessonBadges, badges and hero stats render generically.
		const registry = new ExtensionRegistry();
		registry.register(
			defineExtension({
				name: "labs-ext",
				lessonBadges: (lesson) => {
					const count = lesson.blocks.filter(
						(b) => b.type === "extension" && b.name === "lab",
					).length;
					if (count === 0) return [];
					return [
						{
							id: "labs",
							label: `${count} Lab`,
							summaryLabel: "Lab",
							pluralLabel: "Labs",
							count,
							title: `${count} interactive lab`,
							minutes: count * 4,
							icon: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5"/></svg>',
						},
					];
				},
			}),
		);

		const html = renderChapter(richChapter, { extensionRegistry: registry });
		expect(html).toContain("<strong>1</strong> Lab");
		expect(html).toContain('data-badge-id="labs"');
		expect(html).toContain("bk-badge-ext");
		expect(html).toContain('title="1 interactive lab"');
		expect(html).toContain("<span>1 Lab</span>");
		expect(html).toContain("~4m");
	});

	test("phone chapter uses singular lesson label for one lesson", () => {
		const singleLessonChapter: Chapter = {
			meta: { title: "Solo Chapter", slug: "solo" },
			lessons: [{ meta: { title: "Only Lesson", slug: "only" }, blocks: [] }],
		};
		const html = renderChapter(singleLessonChapter);
		expect(html).toContain("<span>1 lesson</span>");
		expect(html).not.toContain("<span>1 lessons</span>");
	});
});
