import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $ } from "bun";
import { inspectProjectDoctor } from "../src/cli/doctor.js";
import {
	buildFileAsync,
	buildProjectAsync,
	compileProjectAsync,
} from "../src/compiler.js";
import { ExtensionRegistry } from "../src/extensions/registry.js";
import { defineExtension } from "../src/extensions/types.js";
import { renderLesson } from "../src/kit/testing.js";
import { parseLesson } from "../src/parser/mdx.js";
import { renderAsync, renderChapter, renderChapterAsync } from "../src/renderer/index.js";
import { mdToHtml } from "../src/renderer/markdown/sanitize.js";
import { getLessonStats } from "../src/renderer/components/timeline.js";
import { defaultExtensions } from "../src/stdlib/index.js";
import type { Chapter } from "../src/types.js";

function makeRegistry(...exts: ReturnType<typeof defineExtension>[]): ExtensionRegistry {
	const registry = new ExtensionRegistry();
	for (const builtin of defaultExtensions) {
		registry.register(builtin, undefined, { builtin: true });
	}
	for (const ext of exts) {
		registry.register(ext);
	}
	return registry;
}

describe("Phase 4 core hook wiring", () => {
	describe("embeds hook", () => {
		test("resolves custom .cards.json embeds end-to-end via renderAsync and renderLesson", async () => {
			let embedCalls = 0;
			const cardsExt = defineExtension({
				name: "cards-ext",
				embeds: {
					".cards.json": (embed) => {
						embedCalls++;
						return {
							type: "extension",
							name: "flashcard-deck",
							props: {
								src: embed.src,
								alt: embed.alt ?? "",
								title: embed.title ?? "",
							},
							body: "",
							src: embed.src,
						};
					},
				},
				blocks: {
					"flashcard-deck": {
						render: (_block, ctx) => ({
							html: `<section class="custom-deck" data-src="${ctx.props.src}" data-title="${ctx.props.title}">Deck: ${ctx.props.alt}</section>`,
							text: `Deck ${ctx.props.alt}`,
						}),
					},
				},
			});

			const md = '# Vocabulary\n\n![Spanish Basics](./vocab.cards.json "Unit 1")\n';

			// 1. Direct parseLesson + renderAsync
			const registry = makeRegistry(cardsExt);
			const lesson = parseLesson(md, { extensionRegistry: registry });
			expect(lesson.blocks[0].type).toBe("image");

			const html = await renderAsync(lesson, { extensionRegistry: registry });
			expect(html).toContain('class="custom-deck"');
			expect(html).toContain('data-src="./vocab.cards.json"');
			expect(html).toContain('data-title="Unit 1"');
			expect(html).toContain("Deck: Spanish Basics");
			expect(embedCalls).toBe(1);

			// 2. Testing harness renderLesson()
			const tested = await renderLesson(md, { extensions: [cardsExt] });
			expect(tested.html).toContain('class="custom-deck"');
			expect(tested.html).toContain("Deck: Spanish Basics");
			expect(tested.text).toContain("Deck Spanish Basics");
			expect(embedCalls).toBe(2);
		});

		test("resolves embeds before transformLesson in compileProjectAsync and buildFileAsync without duplicate calls", async () => {
			const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-p4-embeds-"));
			try {
				writeFileSync(
					path.join(tmp, "01-deck.md"),
					"# Deck Lesson\n\n![Core Deck](./core.cards.json)\n",
					"utf8",
				);

				const events: string[] = [];
				let seenTypesInTransform: string[] = [];
				const ext = defineExtension({
					name: "ordered-embed-ext",
					embeds: {
						".cards.json": (embed) => {
							events.push(`embed:${embed.src}`);
							return {
								type: "extension",
								name: "deck",
								props: { src: embed.src, label: embed.alt ?? "" },
								body: "",
								src: embed.src,
							};
						},
					},
					transformLesson(lesson) {
						events.push("transformLesson");
						seenTypesInTransform = lesson.blocks.map((b) =>
							b.type === "extension" ? `ext:${b.name}` : b.type,
						);
						return lesson;
					},
					blocks: {
						deck: {
							render: (_b, ctx) => `<div class="deck-rendered">${ctx.props.label}</div>`,
						},
					},
				});

				// compileProjectAsync + buildProjectAsync
				const registry = makeRegistry(ext);
				const compiled = await compileProjectAsync(tmp, {
					extensionRegistry: registry,
				});
				expect(events).toEqual(["embed:./core.cards.json", "transformLesson"]);
				expect(seenTypesInTransform).toEqual(["ext:deck"]);
				expect(compiled.chapter.lessons[0].blocks[0]).toMatchObject({
					type: "extension",
					name: "deck",
				});

				// Rendering the already-compiled lesson does not re-invoke embed handler
				const rendered = await renderAsync(compiled.chapter.lessons[0], {
					extensionRegistry: registry,
				});
				expect(rendered).toContain("deck-rendered");
				expect(events).toEqual(["embed:./core.cards.json", "transformLesson"]);

				// buildFileAsync also runs embeds before transformLesson
				events.length = 0;
				const fileRegistry = makeRegistry(ext);
				const built = await buildFileAsync(path.join(tmp, "01-deck.md"), {
					outDir: path.join(tmp, "out-single"),
					extensionRegistry: fileRegistry,
				});
				expect(events).toEqual(["embed:./core.cards.json", "transformLesson"]);
				const outHtml = readFileSync(built.outPath, "utf8");
				expect(outHtml).toContain("deck-rendered");
			} finally {
				rmSync(tmp, { recursive: true, force: true });
			}
		});

		test("inline markdown non-image embeds emit generic diagnostics without hardcoded package names", () => {
			const tsHtml = mdToHtml("See ![Wave](./wave.ts) inline.").html;
			expect(tsHtml).toContain("bk-callout--warning");
			expect(tsHtml).toContain(".ts");
			expect(tsHtml).not.toContain("@mr-md/simulations");

			const quizHtml = mdToHtml("Try ![Check](./check.quiz.md) inline.").html;
			expect(quizHtml).toContain("bk-callout--warning");
			expect(quizHtml).toContain(".quiz.md");
			expect(quizHtml).not.toContain("@mr-md/quiz");
		});
	});

	describe("lessonBadges hook", () => {
		test("contributes timeline badges, chapter hero summary stats, and reading minutes", async () => {
			const badgeExt = defineExtension({
				name: "practice-ext",
				lessonBadges: (lesson) => {
					const decks = lesson.blocks.filter(
						(b) => b.type === "extension" && b.name === "deck",
					).length;
					const exercises = lesson.blocks.filter(
						(b) => b.type === "extension" && b.name === "exercise",
					).length;
					const out = [];
					if (decks > 0) {
						out.push({
							id: "decks",
							label: `${decks} ${decks === 1 ? "Deck" : "Decks"}`,
							summaryLabel: "Deck",
							pluralLabel: "Decks",
							count: decks,
							title: `${decks} spaced-repetition deck`,
							minutes: decks * 3,
							icon: '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12"/></svg>',
						});
					}
					if (exercises > 0) {
						out.push({
							id: "exercises",
							label: `${exercises} Exercise`,
							summaryLabel: "Exercise",
							pluralLabel: "Exercises",
							count: exercises,
							minutes: exercises * 5,
						});
					}
					return out;
				},
			});

			const registry = makeRegistry(badgeExt);
			const chapter: Chapter = {
				meta: { title: "Language Course", slug: "index" },
				lessons: [
					{
						meta: { title: "Lesson One", slug: "lesson-one" },
						blocks: [
							{ type: "markdown", src: "Short intro text." },
							{ type: "extension", name: "deck", props: {}, body: "" },
							{ type: "extension", name: "deck", props: {}, body: "" },
						],
					},
					{
						meta: { title: "Lesson Two", slug: "lesson-two" },
						blocks: [
							{ type: "markdown", src: "Short second text." },
							{ type: "extension", name: "deck", props: {}, body: "" },
							{ type: "extension", name: "exercise", props: {}, body: "" },
						],
					},
				],
			};

			const opts = { extensionRegistry: registry };
			const stats1 = getLessonStats(chapter.lessons[0], opts);
			const stats2 = getLessonStats(chapter.lessons[1], opts);
			expect(stats1.estimatedMinutes).toBe(6);
			expect(stats2.estimatedMinutes).toBe(8);
			expect(stats1.badges).toHaveLength(1);
			expect(stats2.badges).toHaveLength(2);

			const syncHtml = renderChapter(chapter, opts);
			const asyncHtml = await renderChapterAsync(chapter, opts);
			expect(asyncHtml).toBe(syncHtml);

			// Aggregated hero stats: 3 Decks (plural), 1 Exercise (singular), ~14 min total
			expect(syncHtml).toContain("<strong>3</strong> Decks");
			expect(syncHtml).toContain("<strong>1</strong> Exercise");
			expect(syncHtml).toContain("<strong>~14</strong> min total");

			// Timeline cards contain badges with sanitized icon, title, and label
			expect(syncHtml).toContain('data-badge-id="decks"');
			expect(syncHtml).toContain('title="2 spaced-repetition deck"');
			expect(syncHtml).toContain("<span>2 Decks</span>");
			expect(syncHtml).toContain("<span>1 Deck</span>");
			expect(syncHtml).toContain("<span>1 Exercise</span>");
			expect(syncHtml).toContain('<rect x="2" y="2" width="12" height="12"></rect>');
			expect(syncHtml).toContain("~6m");
			expect(syncHtml).toContain("~8m");
			// Phone chapter list also uses badge minutes
			expect(syncHtml).toContain("<small>6 min<span");
			expect(syncHtml).toContain("<small>8 min<span");
		});
	});

	describe("themes hook", () => {
		test("injects <style id=\"bk-ext-themes\"> after core theme CSS with light and dark overrides", async () => {
			const themeExt = defineExtension({
				name: "nord-theme-ext",
				themes: {
					nord: {
						label: "Nord",
						tokens: {
							"--accent": "#5e81ac",
							"--paper": "#eceff4",
						},
						darkTokens: {
							"--accent": "#88c0d0",
							"--paper": "#2e3440",
						},
						css: ".nord-chip { border-color: var(--accent); }",
					},
				},
			});

			const registry = makeRegistry(themeExt);
			const lesson = parseLesson("# Themed\n\nHello world.", {
				extensionRegistry: registry,
			});

			// Standalone mode: <style id="bk-ext-themes"> appears right after inline core <style>
			const standaloneHtml = await renderAsync(lesson, {
				extensionRegistry: registry,
				palette: "nord",
				standalone: true,
			});
			const extStyleIdx = standaloneHtml.indexOf('<style id="bk-ext-themes">');
			const coreStyleIdx = standaloneHtml.indexOf("<style>\n");
			expect(extStyleIdx).toBeGreaterThan(coreStyleIdx);
			expect(standaloneHtml).toContain('html[data-palette="nord"]');
			expect(standaloneHtml).toContain("--accent: #5e81ac;");
			expect(standaloneHtml).toContain('html[data-palette="nord"][data-theme="dark"]');
			expect(standaloneHtml).toContain("--accent: #88c0d0;");
			expect(standaloneHtml).toContain(".nord-chip { border-color: var(--accent); }");

			// Non-standalone mode: appears after <link rel="stylesheet" href="assets/theme.css...">
			const linkedHtml = await renderAsync(lesson, {
				extensionRegistry: registry,
				palette: "nord",
				standalone: false,
			});
			const linkIdx = linkedHtml.indexOf('href="assets/theme.css');
			const linkedExtIdx = linkedHtml.indexOf('<style id="bk-ext-themes">');
			expect(linkIdx).toBeGreaterThan(-1);
			expect(linkedExtIdx).toBeGreaterThan(linkIdx);

			// Chapter pages also receive extension themes
			const chapterHtml = renderChapter(
				{ meta: { title: "Course", slug: "index" }, lessons: [lesson] },
				{ extensionRegistry: registry, palette: "nord" },
			);
			expect(chapterHtml).toContain('<style id="bk-ext-themes">');
			expect(chapterHtml).toContain("--paper: #2e3440;");

			// No extension themes => no empty <style id="bk-ext-themes">
			const plainHtml = await renderAsync(lesson, {
				extensionRegistry: makeRegistry(),
			});
			expect(plainHtml).not.toContain('id="bk-ext-themes"');
		});
	});

	describe("spaLayout hook", () => {
		test("preserves SPA navigation when spaLayout: true and forces document navigation when omitted", async () => {
			const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-p4-spalayout-"));
			try {
				writeFileSync(path.join(tmp, "01-intro.md"), "# Intro\n\nFirst lesson.\n", "utf8");
				writeFileSync(path.join(tmp, "02-next.md"), "# Next\n\nSecond lesson.\n", "utf8");

				// 1. Custom layout with spaLayout: true preserves SPA navigation
				const spaExt = defineExtension({
					name: "spa-layout-ext",
					spaLayout: true,
					layout: ({ defaultRender }) => defaultRender().replace("</body>", "<!-- spa-shell --></body>"),
				});
				const spaOut = path.join(tmp, "out-spa");
				await buildProjectAsync(tmp, {
					outDir: spaOut,
					extensionRegistry: makeRegistry(spaExt),
				});
				const spaLessonHtml = readFileSync(path.join(spaOut, "01-intro.html"), "utf8");
				expect(spaLessonHtml).toContain("<!-- spa-shell -->");
				expect(spaLessonHtml).not.toContain('<meta name="bk-engine-navigation" content="document">');
				expect(existsSync(path.join(spaOut, "assets/phone-app.json"))).toBe(true);

				// 2. Custom layout without spaLayout forces bk-engine-navigation: document
				const docExt = defineExtension({
					name: "doc-layout-ext",
					layout: ({ defaultRender }) => defaultRender().replace("</body>", "<!-- doc-shell --></body>"),
				});
				const docOut = path.join(tmp, "out-doc");
				await buildProjectAsync(tmp, {
					outDir: docOut,
					extensionRegistry: makeRegistry(docExt),
				});
				const docLessonHtml = readFileSync(path.join(docOut, "01-intro.html"), "utf8");
				expect(docLessonHtml).toContain("<!-- doc-shell -->");
				expect(docLessonHtml).toContain('<meta name="bk-engine-navigation" content="document">');
				expect(existsSync(path.join(docOut, "assets/phone-app.json"))).toBe(false);

				// 3. Same distinction holds for buildFileAsync
				const singleSpa = await buildFileAsync(path.join(tmp, "01-intro.md"), {
					outDir: path.join(tmp, "out-file-spa"),
					extensionRegistry: makeRegistry(spaExt),
				});
				expect(readFileSync(singleSpa.outPath, "utf8")).not.toContain(
					'<meta name="bk-engine-navigation" content="document">',
				);

				const singleDoc = await buildFileAsync(path.join(tmp, "01-intro.md"), {
					outDir: path.join(tmp, "out-file-doc"),
					extensionRegistry: makeRegistry(docExt),
				});
				expect(readFileSync(singleDoc.outPath, "utf8")).toContain(
					'<meta name="bk-engine-navigation" content="document">',
				);
			} finally {
				rmSync(tmp, { recursive: true, force: true });
			}
		});
	});

	describe("commands hook & doctor integration", () => {
		test("executes extension CLI commands from mrmd.config.json and reports hooks in doctor", async () => {
			const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-p4-cli-"));
			const cliPath = path.join(import.meta.dir, "..", "dist", "cli.js");
			try {
				writeFileSync(
					path.join(tmp, "01-intro.md"),
					"# Intro\n\nHello.\n",
					"utf8",
				);
				writeFileSync(
					path.join(tmp, "my-ext.mjs"),
					`export default {
  name: "cli-test-ext",
  apiVersion: 1,
  embeds: { ".demo.json": () => null },
  themes: { dusk: { tokens: { "--accent": "#7c3aed" } } },
  commands: [
    {
      name: "hello-ext",
      description: "Print greeting",
      run(args, ctx) {
        console.log(JSON.stringify({
          args,
          projectRoot: ctx.projectRoot,
          greeting: ctx.settings.greeting,
          title: ctx.config.title,
        }));
        return args.includes("--fail") ? 2 : 0;
      },
    },
  ],
};
`,
					"utf8",
				);
				writeFileSync(
					path.join(tmp, "mrmd.config.json"),
					JSON.stringify(
						{
							title: "CLI Test Course",
							extensions: [["./my-ext.mjs", { greeting: "ahoy" }]],
						},
						null,
						2,
					),
					"utf8",
				);

				// Doctor surfaces embeds, themes, and commands
				const doctorReport = await inspectProjectDoctor(tmp, { silent: true });
				expect(doctorReport.extensions).toHaveLength(1);
				expect(doctorReport.extensions[0].embeds).toEqual([".demo.json"]);
				expect(doctorReport.extensions[0].themes).toEqual(["dusk"]);
				expect(doctorReport.extensions[0].commands).toEqual(["hello-ext"]);

				// CLI dispatches custom extension command and exits 0
				const cleanEnv = { ...process.env };
				delete cleanEnv.INIT_CWD;
				delete cleanEnv.npm_config_local_prefix;

				const okResult = await $`bun run ${cliPath} hello-ext --topic physics`
					.cwd(tmp)
					.env(cleanEnv)
					.quiet()
					.nothrow();
				expect(okResult.exitCode).toBe(0);
				const payload = JSON.parse(okResult.stdout.toString().trim());
				expect(payload.args).toEqual(["--topic", "physics"]);
				expect(payload.greeting).toBe("ahoy");
				expect(payload.title).toBe("CLI Test Course");
				expect(path.basename(payload.projectRoot)).toBe(path.basename(tmp));

				// CLI preserves custom non-zero numeric exit code
				const failResult = await $`bun run ${cliPath} hello-ext --fail`
					.cwd(tmp)
					.env(cleanEnv)
					.quiet()
					.nothrow();
				expect(failResult.exitCode).toBe(2);

				// Unrecognized command still logs Unknown command and exits 1
				const unknownResult = await $`bun run ${cliPath} definitely-unknown`
					.cwd(tmp)
					.env(cleanEnv)
					.quiet()
					.nothrow();
				expect(unknownResult.exitCode).toBe(1);
				expect(
					unknownResult.stdout.toString() + unknownResult.stderr.toString(),
				).toContain("Unknown command: definitely-unknown");
			} finally {
				rmSync(tmp, { recursive: true, force: true });
			}
		});
	});
});
