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
});
