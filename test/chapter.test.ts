import { describe, expect, test } from "bun:test";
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

	test("should render rich course dashboard stats and simulation badges", () => {
		const richChapter: Chapter = {
			meta: {
				title: "Interactive Physics",
				description: "Learn physics with sims",
			},
			lessons: [
				{
					meta: { title: "Quantum Intro", slug: "quantum-intro" },
					blocks: [
						{ type: "markdown", src: "Welcome to quantum mechanics. This is a very interesting field of physics." },
						{ type: "extension", name: "simulation", props: {}, body: "", src: "./sims/wave.js" },
					],
				},
				{
					meta: { title: "Next Steps", slug: "next-steps" },
					blocks: [{ type: "markdown", src: "More reading." }],
				},
			],
		};
		const html = renderChapter(richChapter);
		expect(html).toContain("bk-chapter-dashboard");
		expect(html).toContain("bk-chapter-stats-bar");
		expect(html).toContain("<strong>2</strong> Lessons");
		expect(html).toContain("<strong>1</strong> Simulation");
		expect(html).not.toContain("bk-badge-quiz");
		expect(html).toContain('id="bk-hero-continue-btn"');
		expect(html).toContain("quantum-intro.html");
		expect(html).toContain("bk-badge-sim");
		expect(html).toContain("bk-timeline-node-index");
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
