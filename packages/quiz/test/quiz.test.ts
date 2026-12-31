import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { ExtensionRegistry } from "../../../src/extensions/registry.js";
import {
	parseQuizMarkdown,
	quizExtension,
	quizSettingsSchema,
	renderQuiz,
} from "../src/index.js";

describe("Quiz Parser", () => {
	test("parses a basic quiz", () => {
		const md = `
## What is 2+2?
-- 3
++ 4
-- 5

> Math is fun!
`;
		const result = parseQuizMarkdown(md);
		expect(result.questions).toHaveLength(1);
		expect(result.questions[0].q).toBe("What is 2+2?");
		expect(result.questions[0].options).toEqual(["3", "4", "5"]);
		expect(result.questions[0].answer).toBe(1);
		expect(result.questions[0].explanation).toBe("Math is fun!");
	});

	test("throws if multiple correct answers provided", () => {
		const md = `
## Multiple answers
++ A
++ B
`;
		expect(() => parseQuizMarkdown(md)).toThrow(/multiple correct answers/);
	});

	test("throws if missing correct answer", () => {
		const md = `
## No answers
-- A
-- B
`;
		expect(() => parseQuizMarkdown(md)).toThrow(/missing a correct answer/);
	});

	test("throws if less than 2 options", () => {
		const md = `
## One option
++ A
`;
		expect(() => parseQuizMarkdown(md)).toThrow(/at least 2 options/);
	});

	test("handles multi-line question and options", () => {
		const md = `
## Multi line
   question text
-- Option
   continued
++ Option 2

> explanation line 1
> explanation line 2
`;
		const result = parseQuizMarkdown(md);
		expect(result.questions).toHaveLength(1);
		expect(result.questions[0].q).toBe("Multi line\n   question text");
		expect(result.questions[0].options[0]).toBe("Option\n   continued");
		expect(result.questions[0].options[1]).toBe("Option 2");
		expect(result.questions[0].explanation).toBe(
			"explanation line 1\nexplanation line 2",
		);
	});

	test("handles indented options and explanations", () => {
		const md = `
# my quiz

## what do you mean by superQuiz?
-- idk
++ something
-- maybe
-- else

> Because etc

## What else?E
-- wedont know
++ somthign
-- cant say
-- maybe

> no needed exp
`;
		const result = parseQuizMarkdown(md);
		expect(result.questions).toHaveLength(2);
		expect(result.questions[0].q).toBe("what do you mean by superQuiz?");
		expect(result.questions[0].options).toEqual([
			"idk",
			"something",
			"maybe",
			"else",
		]);
		expect(result.questions[0].answer).toBe(1);
		expect(result.questions[0].explanation).toBe("Because etc");

		expect(result.questions[1].q).toBe("What else?E");
		expect(result.questions[1].options).toEqual([
			"wedont know",
			"somthign",
			"cant say",
			"maybe",
		]);
		expect(result.questions[1].answer).toBe(1);
		expect(result.questions[1].explanation).toBe("no needed exp");
	});

	test("ignores empty lines", () => {
		const md = `

## Space question

-- A

++ B

`;
		const result = parseQuizMarkdown(md);
		expect(result.questions).toHaveLength(1);
		expect(result.questions[0].options).toEqual(["A", "B"]);
	});

	test("parses explanation without space after blockquote", () => {
		const md = `
## Q
-- A
++ B
>Expl
`;
		const result = parseQuizMarkdown(md);
		expect(result.questions[0].explanation).toBe("Expl");
	});
});

describe("renderQuiz", () => {
	let testDir: string;

	beforeEach(async () => {
		testDir = path.join(
			tmpdir(),
			`mrmd-quiz-test-${Math.random().toString(36).slice(2)}`,
		);
		await mkdir(testDir, { recursive: true });
	});

	afterEach(async () => {
		await rm(testDir, { recursive: true, force: true }).catch(() => {});
	});

	test("renders a valid JSON quiz", () => {
		const quizPath = path.join(testDir, "test.quiz.json");
		fs.writeFileSync(
			quizPath,
			JSON.stringify({
				questions: [{ q: "What is 2+2?", options: ["3", "4", "5"], answer: 1 }],
			}),
		);

		const result = renderQuiz(
			{ type: "quiz", src: "test.quiz.json" },
			0,
			{ contentBase: testDir, strict: true },
		);
		expect(result.html).toContain("What is 2+2?");
		expect(result.html).toContain('data-opt-idx="0"');
		expect(result.html).toContain("bk-quiz-data");
		expect(result.html).toContain(
			Buffer.from(JSON.stringify([1])).toString("base64"),
		);
		expect(result.navItems).toEqual([
			{ id: "quiz-0", label: "Questions", kind: "quiz" },
		]);
	});

	test("renders a valid MD quiz and inline extension body", () => {
		const quizPath = path.join(testDir, "test.quiz.md");
		const mdData = `
## Markdown quiz?
-- No
++ Yes
-- Maybe
`;
		fs.writeFileSync(quizPath, mdData);

		const fromFile = renderQuiz(
			{ type: "quiz", src: "test.quiz.md" },
			0,
			{ contentBase: testDir, strict: true },
		);
		expect(fromFile.html).toContain("Markdown quiz?");
		expect(fromFile.html).toContain("Yes");
		expect(fromFile.html).toContain(
			Buffer.from(JSON.stringify([1])).toString("base64"),
		);

		const fromInline = renderQuiz(
			{ type: "extension", body: mdData, props: { label: "Quick check" } },
			1,
			{ contentBase: testDir, strict: true },
			{ settings: { retry: true, explanations: false } },
		);
		expect(fromInline.html).toContain("Quick check");
		expect(fromInline.html).toContain("bk-quiz-retry");
		expect(fromInline.html).toContain('data-bk-explanations="false"');
	});

	test("unwraps renderMarkdown output for questions, options, and explanations", () => {
		const result = renderQuiz(
			{
				type: "extension",
				body: "## Q\n-- **A**\n++ *B*\n> Line 1\n>\n> Line 2",
			},
			0,
			{ contentBase: testDir, strict: true },
			{
				renderMarkdown: (md) => `<div class="bk-markdown"><p>${md}</p></div>`,
			},
		);
		expect(result.html).toContain('<span class="bk-opt-text">**A**</span>');
		expect(result.html).toContain('<span class="bk-opt-text">*B*</span>');
		expect(result.html).not.toContain('class="bk-markdown"');
	});

	test("rejects paths escaping contentBase in strict mode", () => {
		const outsideDir = fs.mkdtempSync(path.join(tmpdir(), "mrmd-quiz-out-"));
		try {
			const outsideQuiz = path.join(outsideDir, "secret.json");
			fs.writeFileSync(
				outsideQuiz,
				JSON.stringify({
					questions: [{ q: "Escape?", options: ["No", "Yes"], answer: 0 }],
				}),
			);
			const rel = path.relative(testDir, outsideQuiz);
			expect(() =>
				renderQuiz(
					{ type: "quiz", src: rel },
					0,
					{ contentBase: testDir, strict: true },
				),
			).toThrow(/outside content directory/);
		} finally {
			fs.rmSync(outsideDir, { recursive: true, force: true });
		}
	});

	test("throws in strict mode and returns warning callout in non-strict mode on invalid JSON", () => {
		const quizPath = path.join(testDir, "bad.quiz.json");
		fs.writeFileSync(quizPath, "{ bad json }");

		expect(() =>
			renderQuiz(
				{ type: "quiz", src: "bad.quiz.json" },
				0,
				{ contentBase: testDir, strict: true },
			),
		).toThrow();

		const result = renderQuiz(
			{ type: "quiz", src: "bad.quiz.json" },
			0,
			{ contentBase: testDir, strict: false },
		);
		expect(result.html).toContain("bk-callout--warning");
		expect(result.html).toContain("Quiz Error");
	});
});

describe("quizExtension", () => {
	test("exposes expected extension metadata and validates settings", () => {
		const ext = quizExtension({ retry: true, explanations: false });
		expect(ext.name).toBe("@mr-md/quiz");
		expect(ext.apiVersion).toBe(1);
		expect(ext.permissions).toEqual([
			"parse",
			"blocks",
			"ast",
			"assets",
			"scripts",
			"rawHtml",
		]);
		expect(ext.settings).toBe(quizSettingsSchema);
		expect(ext.styles).toEqual(["./dist/styles/quiz.css"]);
		expect(ext.clientEntry).toBe("./dist/client.bundle.js");
		expect(typeof ext.embeds?.[".quiz.md"]).toBe("function");
		expect(typeof ext.embeds?.[".json"]).toBe("function");
		expect(typeof ext.lessonBadges).toBe("function");
		const quizBlock = ext.blocks?.quiz;
		const renderFn =
			typeof quizBlock === "function" ? quizBlock : quizBlock?.render;
		expect(typeof renderFn).toBe("function");
		expect(() => quizExtension({ unknown: true } as never)).toThrow();
	});

	test("handles .quiz.md and .json embeds via embeds hook and renders them", async () => {
		const testDir = fs.mkdtempSync(path.join(tmpdir(), "mrmd-quiz-embeds-"));
		try {
			fs.writeFileSync(
				path.join(testDir, "check.quiz.md"),
				"## Sky color?\n-- Green\n++ Blue\n",
			);
			fs.writeFileSync(
				path.join(testDir, "math.json"),
				JSON.stringify({
					questions: [{ q: "1+1?", options: ["1", "2"], answer: 1 }],
				}),
			);

			const registry = new ExtensionRegistry();
			registry.register(quizExtension());
			const options = { contentBase: testDir, strict: true };

			expect(registry.hasEmbedHandler("./check.QUIZ.MD?v=1")).toBe(true);
			expect(registry.hasEmbedHandler("./math.json")).toBe(true);
			expect(registry.hasEmbedHandler("./diagram.png")).toBe(false);

			const mdBlock = await registry.matchEmbed(
				{
					src: "./check.quiz.md",
					alt: "Quick Check",
					title: "Test yourself",
				},
				options,
			);
			expect(mdBlock).toEqual({
				type: "extension",
				name: "quiz",
				props: {
					src: "./check.quiz.md",
					label: "Quick Check",
					caption: "Test yourself",
				},
				body: "",
				src: "./check.quiz.md",
			});

			const jsonBlock = await registry.matchEmbed(
				{ src: "./math.json", alt: "Math Quiz" },
				options,
			);
			expect(jsonBlock).toEqual({
				type: "extension",
				name: "quiz",
				props: {
					src: "./math.json",
					label: "Math Quiz",
				},
				body: "",
				src: "./math.json",
			});

			// Remote URLs are ignored by embeds
			const remote = await registry.matchEmbed(
				{ src: "https://example.com/data.json", alt: "Remote" },
				options,
			);
			expect(remote).toBeUndefined();

			// Matched blocks render cleanly through the quiz block handler
			const renderedMd = registry.renderBlock(mdBlock!, 0, options);
			expect(renderedMd?.html).toContain("Quick Check");
			expect(renderedMd?.html).toContain("Test yourself");
			expect(renderedMd?.html).toContain("Sky color?");

			const renderedJson = registry.renderBlock(jsonBlock!, 1, options);
			expect(renderedJson?.html).toContain("Math Quiz");
			expect(renderedJson?.html).toContain("1+1?");
		} finally {
			fs.rmSync(testDir, { recursive: true, force: true });
		}
	});

	test("contributes lessonBadges for quiz extension blocks", () => {
		const registry = new ExtensionRegistry();
		registry.register(quizExtension());

		expect(
			registry.collectLessonBadges(
				{
					meta: { title: "No Quiz", slug: "no-quiz" },
					blocks: [{ type: "markdown", src: "Plain text" }],
				},
				{},
			),
		).toEqual([]);

		const single = registry.collectLessonBadges(
			{
				meta: { title: "One Quiz", slug: "one-quiz" },
				blocks: [
					{
						type: "extension",
						name: "quiz",
						props: { src: "./a.quiz.md" },
						body: "",
					},
				],
			},
			{},
		);
		expect(single).toHaveLength(1);
		expect(single[0]).toMatchObject({
			extensionName: "@mr-md/quiz",
			id: "quiz",
			count: 1,
			label: "1 Quiz",
			summaryLabel: "Quiz",
			pluralLabel: "Quizzes",
			minutes: 2,
		});

		const multiple = registry.collectLessonBadges(
			{
				meta: { title: "Two Quizzes", slug: "two-quizzes" },
				blocks: [
					{ type: "extension", name: "quiz", props: { src: "./a.quiz.md" }, body: "" },
					{ type: "extension", name: "quiz", props: { src: "./b.json" }, body: "" },
				],
			},
			{},
		);
		expect(multiple).toHaveLength(1);
		expect(multiple[0]).toMatchObject({
			id: "quiz",
			count: 2,
			label: "2 Quizzes",
			summaryLabel: "Quiz",
			pluralLabel: "Quizzes",
			minutes: 4,
		});
	});

	test("uses ctx.settings defaults (retry: false, explanations: true) and overrides", () => {
		const md = "## Q?\n-- A\n++ B\n> Why";
		const defaultRes = renderQuiz(
			{ type: "extension", body: md },
			0,
			{ strict: true },
		);
		expect(defaultRes.html).not.toContain("bk-quiz-retry");
		expect(defaultRes.html).toContain('data-bk-explanations="true"');

		const overrideRes = renderQuiz(
			{ type: "extension", body: md },
			0,
			{ strict: true },
			{ settings: { retry: true, explanations: false } },
		);
		expect(overrideRes.html).toContain("bk-quiz-retry");
		expect(overrideRes.html).toContain('data-bk-explanations="false"');
	});
});
