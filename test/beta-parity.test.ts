import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { mrmdConfigSchema } from "../src/config.js";

const ROOT = path.resolve(import.meta.dir, "..");

function readCore(relPath: string): string {
	return readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("v1 beta core isolation", () => {
	test("src/types.ts does not define simulation/world/animation/steps block types", () => {
		const typesSource = readCore("src/types.ts");
		for (const symbol of [
			"SimulationBlock",
			"WorldBlock",
			"AnimationBlock",
			"StepsBlock",
		]) {
			expect(typesSource).not.toContain(symbol);
		}
	});

	test("src/config.ts rejects the removed learning config key", () => {
		const configSource = readCore("src/config.ts");
		expect(configSource).not.toMatch(/\blearning\b/);
		const result = mrmdConfigSchema.safeParse({ learning: true });
		expect(result.success).toBe(false);
	});

	test("src/extensions/security.ts has no OFFICIAL_EXTENSION_NAMES allow-list", () => {
		const securitySource = readCore("src/extensions/security.ts");
		expect(securitySource).not.toContain("OFFICIAL_EXTENSION_NAMES");
	});

	test("src/extensions/loader.ts and src/kit/testing.ts have no allowOfficialExtra", () => {
		expect(readCore("src/extensions/loader.ts")).not.toContain(
			"allowOfficialExtra",
		);
		expect(readCore("src/kit/testing.ts")).not.toContain("allowOfficialExtra");
	});

	test("src/extensions/registry.ts has no official?: boolean", () => {
		expect(readCore("src/extensions/registry.ts")).not.toContain(
			"official?: boolean",
		);
	});

	test("src/kit/types.ts does not reference DOM types", () => {
		const kitTypesSource = readCore("src/kit/types.ts");
		for (const domType of [
			"HTMLElement",
			"HTMLButtonElement",
			"Document",
			"Window",
		]) {
			expect(kitTypesSource).not.toMatch(new RegExp(`\\b${domType}\\b`));
		}
	});

	test("src/styles/theme/ contains no extension-specific selectors", () => {
		const themeDir = path.join(ROOT, "src/styles/theme");
		const cssFiles = readdirSync(themeDir).filter((file) =>
			file.endsWith(".css"),
		);
		expect(cssFiles.length).toBeGreaterThan(0);

		const forbiddenSelectors = [
			".bk-code-runner",
			".bk-quiz",
			".bk-sim-inspector",
		];
		for (const file of cssFiles) {
			const content = readFileSync(path.join(themeDir, file), "utf8");
			for (const selector of forbiddenSelectors) {
				expect(content, `${file} should not contain ${selector}`).not.toContain(
					selector,
				);
			}
		}
	});

	test("src/client/ contains no extension-specific selectors", () => {
		const forbiddenSelectors = [
			".bk-code-runner",
			".bk-runner-editor",
			".bk-quiz",
			".bk-steps-object",
			".bk-steps-frame",
			".bk-sim-preview",
			".bk-world-portal",
			".bk-world-fullscreen",
			".bk-object--world",
		];
		const walk = (dir: string): string[] =>
			readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
				const full = path.join(dir, entry.name);
				if (entry.isDirectory()) return walk(full);
				return entry.name.endsWith(".ts") ? [full] : [];
			});
		const clientFiles = walk(path.join(ROOT, "src/client"));
		expect(clientFiles.length).toBeGreaterThan(0);

		for (const file of clientFiles) {
			const content = readFileSync(file, "utf8");
			const rel = path.relative(ROOT, file);
			for (const selector of forbiddenSelectors) {
				expect(content, `${rel} should not contain ${selector}`).not.toContain(
					selector,
				);
			}
		}
	});
});
