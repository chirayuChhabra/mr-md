import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { rm, mkdir } from "node:fs/promises";
import * as fs from "fs";
import * as path from "path";

import { validateLesson } from "../src/builder/validation.js";
import {
	mergeOptions,
	getCallerDir,
	inferMediaKind,
	isYouTubeUrl,
	extractYouTubeId,
	extractYouTubeStart,
} from "../src/builder/utils.js";
import type { BuildOptions, LessonFrontmatter } from "../src/types.js";

describe("Builder Utilities", () => {
	let testDir: string;

	beforeEach(async () => {
		testDir = path.join(
			process.cwd(),
			".devbox",
			"test-builder-" + Math.random().toString(36).substring(7),
		);
		await mkdir(testDir, { recursive: true });
	});

	afterEach(async () => {
		if (testDir) {
			await rm(testDir, { recursive: true, force: true }).catch(() => {});
		}
	});

	describe("validateLesson", () => {
		test("should throw in strict mode if required fields are missing", () => {
			const invalidFm: any = {
				title: "",
				slug: "",
			};
			expect(() => validateLesson(invalidFm, [], { strict: true })).toThrow(
				"Lesson title is required",
			);
		});

		test("should not throw in non-strict mode", () => {
			const invalidFm: any = {
				title: "",
				slug: "",
			};
			// Should not throw
			expect(() => validateLesson(invalidFm, [], { strict: false })).not.toThrow();
		});

		test("should throw if no blocks provided", () => {
			const validFm: any = {
				title: "My Lesson",
				slug: "my-lesson",
			};
			expect(() => validateLesson(validFm, [], { strict: true })).toThrow(
				"Lesson needs at least one block",
			);
		});

		test("should pass valid frontmatter and blocks", () => {
			const validFm: any = {
				title: "My Lesson",
				slug: "my-lesson",
			};
			const blocks: any[] = [{ type: "markdown", content: "Hello" }];
			expect(() => validateLesson(validFm, blocks, { strict: true })).not.toThrow();
		});

		test("should throw if block height < 240", () => {
			const validFm: any = {
				title: "My Lesson",
				slug: "my-lesson",
			};
			const blocks: any[] = [{ type: "simulation", src: "foo.html", height: 100 }];
			expect(() => validateLesson(validFm, blocks, { strict: true })).toThrow(
				"should be at least 240px tall",
			);
		});

		test("should allow compact marimo block height >= 60 and reject < 60", () => {
			const validFm: any = {
				title: "My Lesson",
				slug: "my-lesson",
			};
			expect(() =>
				validateLesson(
					validFm,
					[{ type: "marimo", src: "widget.py", height: 120 }],
					{ strict: true },
				),
			).not.toThrow();
			expect(() =>
				validateLesson(
					validFm,
					[{ type: "marimo", src: "widget.py", height: 40 }],
					{ strict: true },
				),
			).toThrow("should be at least 60px tall");
		});

		test("should throw if observe simulation lacks caption", () => {
			const validFm: any = {
				title: "My Lesson",
				slug: "my-lesson",
			};
			const blocks: any[] = [{ type: "simulation", src: "foo.html", height: 400, controls: "observe" }];
			expect(() => validateLesson(validFm, blocks, { strict: true })).toThrow(
				"needs a caption",
			);
		});
	});

	describe("mergeOptions", () => {
		test("should merge user options with default options", () => {
			const userOptions: BuildOptions = {
				strict: true,
				theme: "dark",
			};
			const result = mergeOptions(userOptions);
			expect(result.strict).toBe(true);
			expect(result.theme).toBe("dark");
			expect(result.contentBase).toBeDefined(); // defaults to cwd
		});

		test("should preserve nested options", () => {
			const userOptions: BuildOptions = {
				preset: { layout: "article" },
			};
			const result = mergeOptions(userOptions);
			expect(result.preset?.layout).toBe("article");
			expect(result.preset?.density).toBe("comfortable"); // default preserved
		});
	});

	describe("getCallerDir", () => {
		test("should return a string path", () => {
			const dir = getCallerDir();
			expect(typeof dir).toBe("string");
			expect(dir.length).toBeGreaterThan(0);
		});
	});

	describe("inferMediaKind", () => {
		test("should infer audio kind", () => {
			expect(inferMediaKind("file.mp3")).toBe("audio");
			expect(inferMediaKind("file.wav")).toBe("audio");
		});
		test("should infer video kind", () => {
			expect(inferMediaKind("file.mp4")).toBe("video");
			expect(inferMediaKind("file.webm")).toBe("video");
		});
		test("should throw for unknown extensions", () => {
			expect(() => inferMediaKind("file.unknown")).toThrow(/Unsupported media type/);
		});
	});

	describe("isYouTubeUrl", () => {
		test("should identify valid YouTube URLs", () => {
			expect(isYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
			expect(isYouTubeUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
			expect(isYouTubeUrl("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe(true);
			expect(isYouTubeUrl("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe(true);
			expect(isYouTubeUrl("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe(true);
			expect(isYouTubeUrl('"https://www.youtube.com/watch?v=dQw4w9WgXcQ"')).toBe(true);
			expect(isYouTubeUrl("<https://www.youtube.com/watch?v=dQw4w9WgXcQ>")).toBe(true);
		});
		test("should reject non-YouTube or malicious URLs", () => {
			expect(isYouTubeUrl("https://evil-youtube.com/watch?v=dQw4w9WgXcQ")).toBe(false);
			expect(isYouTubeUrl("https://evil.com/youtube.com")).toBe(false);
			expect(isYouTubeUrl("https://evil.com?v=youtube.com")).toBe(false);
			expect(isYouTubeUrl("https://attacker-youtube-nocookie.com")).toBe(false);
			expect(isYouTubeUrl("not a url")).toBe(false);
			expect(isYouTubeUrl("")).toBe(false);
		});
	});

	describe("extractYouTubeId", () => {
		test("should extract from full URL", () => {
			expect(extractYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
		});
		test("should extract from quoted full URL", () => {
			expect(extractYouTubeId('"https://www.youtube.com/watch?v=dQw4w9WgXcQ"')).toBe("dQw4w9WgXcQ");
		});
		test("should extract from short URL", () => {
			expect(extractYouTubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
		});
		test("should extract from short URL with share parameters", () => {
			expect(extractYouTubeId("https://youtu.be/dQw4w9WgXcQ?si=abcdef123")).toBe("dQw4w9WgXcQ");
		});
		test("should extract from quoted short URL without query params", () => {
			expect(extractYouTubeId('"https://youtu.be/dQw4w9WgXcQ"')).toBe("dQw4w9WgXcQ");
		});
		test("should extract from shorts URL", () => {
			expect(extractYouTubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
		});
		test("should extract from live URL", () => {
			expect(extractYouTubeId("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
		});
		test("should extract from embed URL", () => {
			expect(extractYouTubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
			expect(extractYouTubeId("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
		});
		test("should return original if just an ID", () => {
			expect(extractYouTubeId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
			expect(extractYouTubeId('"dQw4w9WgXcQ"')).toBe("dQw4w9WgXcQ");
		});
	});

	describe("extractYouTubeStart", () => {
		test("should extract seconds timestamp", () => {
			expect(extractYouTubeStart("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=45s")).toBe(45);
			expect(extractYouTubeStart("https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=120")).toBe(120);
		});
		test("should extract composite timestamps", () => {
			expect(extractYouTubeStart("https://youtu.be/dQw4w9WgXcQ?t=1m30s")).toBe(90);
			expect(extractYouTubeStart("https://youtu.be/dQw4w9WgXcQ?t=1h2m3s")).toBe(3723);
		});
		test("should return undefined if no timestamp", () => {
			expect(extractYouTubeStart("https://youtu.be/dQw4w9WgXcQ")).toBeUndefined();
		});
	});

	describe("LessonBlocks.world", () => {
		test("should append a WorldBlock", async () => {
			const { LessonBlocks } = await import("../src/builder/LessonBlocks.js");
			class ConcreteLesson extends LessonBlocks {
				public get contentBase() {
					return testDir;
				}
				public getBlocks() {
					return this.blocks;
				}
			}
			const lesson = new ConcreteLesson();
			lesson.world("deep-space.world.ts", { label: "Deep Space" });
			const blocks = lesson.getBlocks();
			expect(blocks.length).toBe(1);
			expect(blocks[0].type).toBe("world");
			expect((blocks[0] as any).label).toBe("Deep Space");
			expect((blocks[0] as any).src).toBe("deep-space.world.ts");
		});

		test("simulation() delegates to WorldBlock if config type is world", async () => {
			const { LessonBlocks } = await import("../src/builder/LessonBlocks.js");
			const simConfigPath = path.join(testDir, "star-field.config.json");
			fs.writeFileSync(simConfigPath, JSON.stringify({ type: "world", portal: "wormhole" }));

			class ConcreteLesson extends LessonBlocks {
				public get contentBase() {
					return testDir;
				}
				public getBlocks() {
					return this.blocks;
				}
			}
			const lesson = new ConcreteLesson();
			lesson.simulation("star-field.js", { label: "Star Field" });
			const blocks = lesson.getBlocks();
			expect(blocks.length).toBe(1);
			expect(blocks[0].type).toBe("world");
			expect((blocks[0] as any).portal).toBe("wormhole");
		});
	});
});
