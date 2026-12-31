import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	buildSkillsCliArgs,
	discoverExtensionSkills,
	parseSkillCliOptions,
	readSkillVersion,
	runSkill,
	SIMULATION_SKILL_NAME,
	SIMULATION_SKILL_SOURCE,
} from "../src/cli/skill.js";

describe("skill CLI", () => {
	test("rejects obsolete management commands", async () => {
		for (const action of ["update", "remove", "version"]) {
			await expect(runSkill([action])).rejects.toThrow(
				`Unknown skill command: ${action}`,
			);
		}
	});

	test("builds the default global install command", () => {
		expect(buildSkillsCliArgs("install")).toEqual([
			"x",
			"skills",
			"add",
			SIMULATION_SKILL_SOURCE,
			"--skill",
			SIMULATION_SKILL_NAME,
			"--global",
		]);
	});

	test("supports custom --skill and --source flags and forwards extra options", () => {
		expect(
			buildSkillsCliArgs("install", [
				"--skill",
				"mr-md-quiz",
				"--source",
				"acme/mr-md-quiz#v2.0.0",
				"--agent",
				"codex",
				"--yes",
			]),
		).toEqual([
			"x",
			"skills",
			"add",
			"acme/mr-md-quiz#v2.0.0",
			"--skill",
			"mr-md-quiz",
			"--global",
			"--agent",
			"codex",
			"--yes",
		]);

		expect(
			buildSkillsCliArgs(
				"install",
				["--yes"],
				{ skill: "custom-skill", source: "org/repo#main" },
			),
		).toEqual([
			"x",
			"skills",
			"add",
			"org/repo#main",
			"--skill",
			"custom-skill",
			"--global",
			"--yes",
		]);
	});

	test("parses --skill=, --source=, --all and rejects missing values", () => {
		expect(
			parseSkillCliOptions([
				"--skill=my-skill",
				"--source=org/repo#v1",
				"--all",
				"--yes",
			]),
		).toEqual({
			skill: "my-skill",
			source: "org/repo#v1",
			all: true,
			extraArgs: ["--yes"],
		});

		expect(() => parseSkillCliOptions(["--skill"])).toThrow(
			/Missing value for --skill/,
		);
		expect(() => parseSkillCliOptions(["--source"])).toThrow(
			/Missing value for --source/,
		);
	});

	test("discovers skills from package.json mr-md.skill and local extensions", async () => {
		const directory = await mkdtemp(join(tmpdir(), "mr-md-skill-discover-"));
		try {
			const extDir = join(directory, "local-ext");
			await mkdir(extDir, { recursive: true });
			await writeFile(
				join(directory, "package.json"),
				JSON.stringify({
					name: "my-course",
					"mr-md": {
						skill: {
							name: "course-authoring",
							source: "acme/course-skills#v1.2.0",
						},
					},
				}),
			);
			await writeFile(
				join(extDir, "package.json"),
				JSON.stringify({
					name: "mr-md-ext-local",
					"mr-md": {
						extension: true,
						skill: {
							name: "local-ext-skill",
						},
					},
				}),
			);
			await writeFile(
				join(directory, "mrmd.config.json"),
				JSON.stringify({
					extensions: ["./local-ext"],
				}),
			);

			expect(discoverExtensionSkills(directory)).toEqual([
				{
					name: "course-authoring",
					source: "acme/course-skills#v1.2.0",
				},
				{
					name: "local-ext-skill",
					source: SIMULATION_SKILL_SOURCE,
				},
			]);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	test("forwards Agent Skills CLI options", () => {
		expect(
			buildSkillsCliArgs("install", ["--agent", "codex", "--yes"]),
		).toEqual([
			"x",
			"skills",
			"add",
			SIMULATION_SKILL_SOURCE,
			"--skill",
			SIMULATION_SKILL_NAME,
			"--global",
			"--agent",
			"codex",
			"--yes",
		]);
	});

	test("reads the installed skill metadata version", async () => {
		const directory = await mkdtemp(join(tmpdir(), "mr-md-skill-test-"));
		try {
			await writeFile(
				join(directory, "SKILL.md"),
				`---
name: mr-md-simulations
description: Test skill.
metadata:
  version: "1.3.0"
---
`,
			);
			expect(await readSkillVersion(directory)).toBe("1.3.0");
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});
});
