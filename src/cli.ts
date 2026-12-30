#!/usr/bin/env bun

import pkg from "../package.json" with { type: "json" };
import { logger } from "./cli/logger.js";

const args = process.argv.slice(2);
const command = args[0];

if (!command || command === "--help" || command === "-h") {
	console.log(
		"Usage: mr-md <command> [args]\n\nCommands:\n  build      Build a course directory (defaults to '.') or a single file\n  dev        Start local dev server (-d for detached)\n  stop       Stop background dev server\n  generate   Generate a new lesson file (alias: g)\n  add        Add an extension to mrmd.config.json\n  ext        Scaffold a new extension (mr-md ext create <name>)\n  doctor     Inspect loaded extensions, capabilities, and hook timings\n  skill      Install and manage the mr-md Agent Skill\n\nRun `mr-md <command> --help` for command options.",
	);
	process.exit(command ? 0 : 1);
}

if (command === "--version" || command === "-v") {
	console.log(`mr-md v${pkg.version}`);
	process.exit(0);
}

switch (command) {
	case "dev":
		import("./cli/dev.js")
			.then((m) => m.runDev(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "stop":
		import("./cli/stop.js")
			.then((m) => m.runStop(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "build":
		import("./cli/build.js")
			.then((m) => m.runBuild(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "g":
	case "generate":
		import("./cli/generate.js")
			.then((m) => m.runGenerate(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "add":
		import("./cli/add.js")
			.then((m) => m.runAdd(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "ext":
		import("./cli/ext.js")
			.then((m) => m.runExt(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "doctor":
		import("./cli/doctor.js")
			.then((m) => m.runDoctor(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	case "skill":
	case "skills":
		import("./cli/skill.js")
			.then((m) => m.runSkill(args.slice(1)))
			.catch((e) => {
				logger.error(e instanceof Error ? e.message : String(e));
				process.exit(1);
			});
		break;
	default:
		logger.error(`Unknown command: ${command}`);
		process.exit(1);
}
