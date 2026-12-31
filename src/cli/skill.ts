import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path, { join } from "node:path";
import matter from "@11ty/gray-matter";
import pkg from "../../package.json" with { type: "json" };
import { logger } from "./logger.js";

export const SIMULATION_SKILL_NAME = "mr-md-simulations";

// For local testing, allow override. Otherwise, strictly pin to the exact git tag
// that matches this npm package version (e.g., v4.0.0-beta.1) to guarantee sync.
const gitRef = process.env.MR_MD_SKILL_REF || `v${pkg.version}`;
export const SIMULATION_SKILL_SOURCE = `chirayuChhabra/mr-md#${gitRef}`;

export const DEFAULT_SKILL_NAME = SIMULATION_SKILL_NAME;
export const DEFAULT_SKILL_SOURCE = SIMULATION_SKILL_SOURCE;

const HELP = `Usage: mr-md skill <command> [options]

Commands:
  install    Install an Agent Skill globally into selected coding agents
  status     Show installation, version, source, and target agents
  list       List all globally installed Agent Skills

Options:
  --skill <name>       Skill name to install or inspect (default: ${SIMULATION_SKILL_NAME})
  --source <repo#ref>  Skill source repository/ref (default: ${SIMULATION_SKILL_SOURCE})
  --all                Install all skills declared by project/extensions, or show all installed skills

Examples:
  bunx mr-md skill install
  bunx mr-md skill install --skill my-skill --source org/repo#v1.0.0
  bunx mr-md skill install --all
  bunx mr-md skill status
  bunx mr-md skill list`;

type ManagedAction = "install";

export interface SkillSpec {
	name: string;
	source: string;
}

export interface ParsedSkillOptions {
	skill?: string;
	source?: string;
	all: boolean;
	extraArgs: string[];
}

export interface InstalledSkill {
	name: string;
	path: string;
	scope: string;
	agents?: string[];
	source?: string | null;
	sourceUrl?: string | null;
	sourceType?: string | null;
}

interface PackageSkillManifest {
	"mr-md"?: {
		skill?: {
			name?: unknown;
			source?: unknown;
		};
		skills?: Array<{
			name?: unknown;
			source?: unknown;
		}>;
	};
}

export function parseSkillCliOptions(args: string[]): ParsedSkillOptions {
	let skill: string | undefined;
	let source: string | undefined;
	let all = false;
	const extraArgs: string[] = [];

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--all") {
			all = true;
			continue;
		}
		if (arg === "--skill") {
			const next = args[i + 1];
			if (!next || next.startsWith("-")) {
				throw new Error("Missing value for --skill");
			}
			skill = next;
			i++;
			continue;
		}
		if (arg.startsWith("--skill=")) {
			const val = arg.slice("--skill=".length).trim();
			if (!val) throw new Error("Missing value for --skill");
			skill = val;
			continue;
		}
		if (arg === "--source") {
			const next = args[i + 1];
			if (!next || next.startsWith("-")) {
				throw new Error("Missing value for --source");
			}
			source = next;
			i++;
			continue;
		}
		if (arg.startsWith("--source=")) {
			const val = arg.slice("--source=".length).trim();
			if (!val) throw new Error("Missing value for --source");
			source = val;
			continue;
		}
		extraArgs.push(arg);
	}

	return { skill, source, all, extraArgs };
}

function extractSkillsFromPackageJson(pkgPath: string): SkillSpec[] {
	if (!existsSync(pkgPath)) return [];
	try {
		const parsed = JSON.parse(
			readFileSync(pkgPath, "utf8"),
		) as PackageSkillManifest;
		const mrmd = parsed["mr-md"];
		if (!mrmd || typeof mrmd !== "object") return [];

		const rawEntries = [
			...(mrmd.skill ? [mrmd.skill] : []),
			...(Array.isArray(mrmd.skills) ? mrmd.skills : []),
		];

		const specs: SkillSpec[] = [];
		for (const entry of rawEntries) {
			if (!entry || typeof entry !== "object") continue;
			const name = typeof entry.name === "string" ? entry.name.trim() : "";
			if (!name) continue;
			const source =
				typeof entry.source === "string" && entry.source.trim()
					? entry.source.trim()
					: SIMULATION_SKILL_SOURCE;
			specs.push({ name, source });
		}
		return specs;
	} catch {
		return [];
	}
}

export function discoverExtensionSkills(
	projectRoot: string = process.cwd(),
): SkillSpec[] {
	const found: SkillSpec[] = [];
	const seen = new Set<string>();
	const addUnique = (specs: SkillSpec[]) => {
		for (const spec of specs) {
			if (!seen.has(spec.name)) {
				seen.add(spec.name);
				found.push(spec);
			}
		}
	};

	addUnique(extractSkillsFromPackageJson(join(projectRoot, "package.json")));

	const configPath = join(projectRoot, "mrmd.config.json");
	if (existsSync(configPath)) {
		try {
			const config = JSON.parse(readFileSync(configPath, "utf8")) as {
				extensions?: unknown[];
			};
			const entries = Array.isArray(config.extensions) ? config.extensions : [];
			const anchor = existsSync(join(projectRoot, "package.json"))
				? join(projectRoot, "package.json")
				: join(projectRoot, "index.js");
			const req = createRequire(anchor);

			for (const entry of entries) {
				const specifier = Array.isArray(entry) ? entry[0] : entry;
				if (typeof specifier !== "string") continue;
				if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
					const resolvedDir = path.resolve(projectRoot, specifier);
					addUnique(
						extractSkillsFromPackageJson(join(resolvedDir, "package.json")),
					);
					continue;
				}
				try {
					const extPkgPath = req.resolve(`${specifier}/package.json`);
					addUnique(extractSkillsFromPackageJson(extPkgPath));
				} catch {
					// Extension package does not expose package.json or is not installed locally.
				}
			}
		} catch {
			// Ignore unreadable mrmd.config.json during skill discovery.
		}
	}

	return found;
}

export function buildSkillsCliArgs(
	_action: ManagedAction,
	extraArgs: string[] = [],
	options: { skill?: string; source?: string } = {},
): string[] {
	const parsed = parseSkillCliOptions(extraArgs);
	const skillName = options.skill ?? parsed.skill ?? SIMULATION_SKILL_NAME;
	const skillSource =
		options.source ?? parsed.source ?? SIMULATION_SKILL_SOURCE;
	return [
		"x",
		"skills",
		"add",
		skillSource,
		"--skill",
		skillName,
		"--global",
		...parsed.extraArgs,
	];
}

export async function readSkillVersion(
	skillPath: string,
): Promise<string | null> {
	try {
		const manifest = await readFile(join(skillPath, "SKILL.md"), "utf8");
		const data = matter(manifest).data as {
			metadata?: { version?: unknown };
		};
		return typeof data.metadata?.version === "string"
			? data.metadata.version
			: null;
	} catch {
		return null;
	}
}

function printableCommand(args: string[]): string {
	return ["bun", ...args].join(" ");
}

async function runSkillsCli(
	args: string[],
	options: { capture?: boolean } = {},
): Promise<string> {
	const capture = options.capture ?? false;
	const child = spawn(process.execPath, args, {
		stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
	});

	let stdout = "";
	let stderr = "";
	if (capture) {
		child.stdout?.setEncoding("utf8");
		child.stderr?.setEncoding("utf8");
		child.stdout?.on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr?.on("data", (chunk: string) => {
			stderr += chunk;
		});
	}

	const exitCode = await new Promise<number>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", (code) => resolve(code ?? 1));
	});

	if (exitCode !== 0) {
		throw new Error(
			stderr.trim() ||
				`Skills CLI exited with code ${exitCode}: ${printableCommand(args)}`,
		);
	}
	return stdout;
}

async function listInstalledSkills(): Promise<InstalledSkill[]> {
	const output = await runSkillsCli(
		["x", "skills", "list", "--global", "--json"],
		{ capture: true },
	);
	try {
		return JSON.parse(output) as InstalledSkill[];
	} catch {
		throw new Error("The Skills CLI returned an unreadable status response.");
	}
}

async function formatInstalledSkill(skill: InstalledSkill): Promise<string> {
	const version = await readSkillVersion(skill.path);
	const agents = skill.agents?.length ? skill.agents.join(", ") : "Unknown";
	const source = skill.source ?? skill.sourceUrl ?? "Unknown";
	return [
		`${skill.name}${version ? ` v${version}` : ""}`,
		`Scope: ${skill.scope}`,
		`Agents: ${agents}`,
		`Source: ${source}`,
		`Path: ${skill.path}`,
	].join("\n");
}

async function showStatus(
	options: { skill?: string; all?: boolean } = {},
): Promise<void> {
	const installed = await listInstalledSkills();

	if (options.all) {
		if (installed.length === 0) {
			logger.info(
				"No Agent Skills are installed globally.\nRun: bunx mr-md skill install",
			);
			return;
		}
		const blocks = await Promise.all(
			installed.map((entry) => formatInstalledSkill(entry)),
		);
		logger.info(blocks.join("\n\n"));
		return;
	}

	const targetName =
		options.skill ??
		discoverExtensionSkills()[0]?.name ??
		SIMULATION_SKILL_NAME;
	const skill = installed.find((entry) => entry.name === targetName);
	if (!skill) {
		const hint =
			targetName === SIMULATION_SKILL_NAME
				? "bunx mr-md skill install"
				: `bunx mr-md skill install --skill ${targetName}`;
		logger.info(`${targetName} is not installed globally.\nRun: ${hint}`);
		return;
	}

	logger.info(await formatInstalledSkill(skill));
}

export async function runSkill(args: string[]): Promise<void> {
	const action = args[0];
	const rawExtraArgs = args.slice(1);

	if (!action || action === "--help" || action === "-h" || action === "help") {
		logger.info(HELP);
		return;
	}

	if (action === "list") {
		await showStatus({ all: true });
		return;
	}

	if (action === "status") {
		const parsed = parseSkillCliOptions(rawExtraArgs);
		await showStatus({ skill: parsed.skill, all: parsed.all });
		return;
	}

	if (action !== "install") {
		throw new Error(`Unknown skill command: ${action}\n\n${HELP}`);
	}

	const parsed = parseSkillCliOptions(rawExtraArgs);

	if (parsed.all) {
		const discovered = discoverExtensionSkills();
		const targets: SkillSpec[] =
			discovered.length > 0
				? discovered
				: [{ name: SIMULATION_SKILL_NAME, source: SIMULATION_SKILL_SOURCE }];
		for (const target of targets) {
			const command = buildSkillsCliArgs("install", parsed.extraArgs, {
				skill: target.name,
				source: parsed.source ?? target.source,
			});
			logger.info(
				`Installing ${target.name} through the Agent Skills CLI.\nRunning: ${printableCommand(command)}`,
			);
			await runSkillsCli(command);
		}
		return;
	}

	const defaultDiscovered = discoverExtensionSkills()[0];
	const skillName =
		parsed.skill ?? defaultDiscovered?.name ?? SIMULATION_SKILL_NAME;
	const skillSource =
		parsed.source ?? defaultDiscovered?.source ?? SIMULATION_SKILL_SOURCE;

	const command = buildSkillsCliArgs(action, parsed.extraArgs, {
		skill: skillName,
		source: skillSource,
	});
	logger.info(
		`Installing ${skillName} through the Agent Skills CLI.\nRunning: ${printableCommand(command)}`,
	);
	await runSkillsCli(command);
}
