import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LessonBlocks } from "../../../src/builder/LessonBlocks.js";
import { parseLesson } from "../../../src/parser/mdx.js";
import {
	readSimulationConfig,
	simulationConfigJsonSchema,
	SimulationConfigError,
	validateSimulationConfig,
} from "../src/simulation-config.js";

test("simulation config validates opening mode and presentation values", () => {
	for (const open of ["workspace"] as const) {
		expect(validateSimulationConfig({ open, height: 320, controls: "observe" })).toMatchObject({ open, height: 320, controls: "observe" });
	}
	for (const value of [{ open: "inline" }, { open: "popup" }, { height: -1 }, { controls: "hidden" }]) {
		expect(() => validateSimulationConfig(value)).toThrow(SimulationConfigError);
	}
});

test("validates defaults, typed choices, range bounds and advanced names with field diagnostics", () => {
	const config = {
		props: { speed: 9, enabled: "yes", choice: "1" },
		tunables: {
			speed: { type: "range", min: 0, max: 5 },
			enabled: { type: "boolean" },
			choice: { type: "select", options: [{ label: "One", value: 1 }] },
			missing: { type: "text" },
		},
		advancedControls: ["typo"],
	};
	try {
		validateSimulationConfig(config, "orbits.config.json");
		throw new Error("Expected validation failure");
	} catch (error) {
		expect(error).toBeInstanceOf(SimulationConfigError);
		const failure = error as SimulationConfigError;
		expect(failure.code).toBe("INVALID_SIMULATION_CONFIG");
		expect(failure.message).toContain("orbits.config.json");
		expect(failure.issues.map((issue) => issue.field)).toEqual([
			"tunables.speed",
			"tunables.enabled",
			"tunables.choice",
			"tunables.missing",
			"advancedControls",
		]);
	}
});

test("accepts world and guided configs and checks per-step initial values", () => {
	expect(
		validateSimulationConfig({
			type: "world",
			props: { mode: false },
			tunables: {
				mode: { type: "segmented", options: [{ label: "Off", value: false }] },
			},
		}).type,
	).toBe("world");
	expect(() =>
		validateSimulationConfig({
			type: "steps",
			props: { speed: 1 },
			steps: [
				{
					initialProps: { speed: 4 },
					tunables: { speed: { type: "range", max: 3 } },
				},
			],
		}),
	).toThrow("steps.0.tunables.speed");
});

test("schema supports editor completion without runtime-only refinements", () => {
	expect(simulationConfigJsonSchema.properties).toHaveProperty("tunables");
	expect(simulationConfigJsonSchema.properties).toHaveProperty("$schema");
	expect(JSON.stringify(simulationConfigJsonSchema)).toContain("segmented");
});

test("invalid sibling JSON is reported by both Markdown and builder entry points", async () => {
	const dir = mkdtempSync(join(tmpdir(), "mr-config-"));
	class Blocks extends LessonBlocks {
		protected get contentBase() {
			return dir;
		}
	}
	try {
		writeFileSync(
			join(dir, "sample.js"),
			"window.bkSetup(800, 500, () => {});",
		);
		writeFileSync(
			join(dir, "sample.config.json"),
			JSON.stringify({ type: "block", tunables: { speed: { type: "range" } } }),
		);
		writeFileSync(
			join(dir, "lesson.md"),
			"# Validation\n\n![Sample](./sample.js)\n",
		);
		const { simulationsExtension } = await import("../src/index.js");
		const ext = simulationsExtension();
		const builder = new Blocks();
		builder.extension("simulation", { src: "sample.js" }, "", "sample.js");
		expect(() => ext.transformLesson({ blocks: (builder as any).blocks }, { options: { contentBase: dir } })).toThrow(
			"sample.config.json",
		);
		expect(() =>
			ext.transformLesson(parseLesson(
				"# Validation\n\n![Sample](./sample.js)\n",
				{ contentBase: dir },
				dir,
			) as any, { options: { contentBase: dir } }),
		).toThrow("Missing default in props.speed");
		writeFileSync(join(dir, "sample.config.json"), "{");
		expect(() => readSimulationConfig(join(dir, "sample.config.json"))).toThrow(
			SimulationConfigError,
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("inline builder options are validated after merging defaults", () => {
	class Blocks extends LessonBlocks {
		protected get contentBase() {
			return undefined;
		}
	}
	const inlineOpts = { props: { speed: 10 }, tunables: { speed: { type: "range", max: 5 } } };
	const builder = new Blocks();
	builder.extension(
		"simulation",
		{
			src: "inline.js",
			props: JSON.stringify(inlineOpts.props),
			tunables: JSON.stringify(inlineOpts.tunables),
		},
		"",
		"inline.js",
	);
	expect(() => validateSimulationConfig(inlineOpts, "inline.js")).toThrow("Default 10 exceeds maximum 5");
});

test("validates measurement rules and preserves optional fields", () => {
	const item = { states: [{ when: { op: "gt", value: 2 }, tone: "warning" }], notifications: [{ id: "hot", when: { op: "eq", value: true }, message: "Hot", once: false, cooldown: 2 }], graph: true, scene: "view", changeThreshold: 0 };
	expect(validateSimulationConfig({ telemetry: { temperature: item } }).telemetry?.temperature).toEqual(item);
	for (const invalid of [
		{ states: [{ when: { op: "gt", value: "2" }, tone: "warning" }] },
		{ changeThreshold: -1 },
		{ notifications: [{ id: "a", when: { op: "eq", value: 1 }, message: "x", cooldown: -1 }] },
		{ notifications: [{ id: "a", when: { op: "eq", value: 1 }, message: "x" }, { id: "a", when: { op: "eq", value: 2 }, message: "y" }] },
	]) expect(() => validateSimulationConfig({ telemetry: { temperature: invalid } })).toThrow(SimulationConfigError);
});

test("supports concise timeline config with capture default and top-level normalization", () => {
	// Concise boolean at root level
	const rootBoolean = validateSimulationConfig({ timeline: true });
	expect(rootBoolean.timeline).toBe(true);
	expect(rootBoolean.measurements?.timeline).toBe(true);

	// Concise object with capture at root level
	const rootObject = validateSimulationConfig({ timeline: { capture: true } });
	expect(rootObject.timeline).toEqual({ capture: true });
	expect(rootObject.measurements?.timeline).toEqual({ capture: true });

	// Explicit measurements.timeline
	const nestedBoolean = validateSimulationConfig({ measurements: { timeline: true } });
	expect(nestedBoolean.measurements?.timeline).toBe(true);

	const nestedObject = validateSimulationConfig({
		measurements: {
			timeline: { start: true, present: true, controls: true, capture: true },
		},
	});
	expect(nestedObject.measurements?.timeline).toEqual({
		start: true,
		present: true,
		controls: true,
		capture: true,
	});

	// Preserves existing measurements while normalizing root timeline
	const withExistingMeasurements = validateSimulationConfig({
		timeline: true,
		measurements: { initialTab: "timeline" },
	});
	expect(withExistingMeasurements.measurements?.timeline).toBe(true);
	expect(withExistingMeasurements.measurements?.initialTab).toBe("timeline");

	// Invalid timeline configurations throw SimulationConfigError
	for (const invalid of [
		{ timeline: "active" },
		{ timeline: { capture: "yes" } },
		{ measurements: { timeline: 42 } },
		{ measurements: { timeline: { start: "no" } } },
	]) {
		expect(() => validateSimulationConfig(invalid as any)).toThrow(SimulationConfigError);
	}
});

test("validates author-defined saved-state conditions and duplicate ids", () => {
 const rule={id:"checkpoint",name:"Five seconds",when:{op:"gte",value:5}};
 const config=validateSimulationConfig({timeline:true,telemetry:{time:{saveStates:[rule]}}},"saved.config.json");
 expect(config.telemetry?.time.saveStates?.[0].name).toBe("Five seconds");
 expect(()=>validateSimulationConfig({telemetry:{time:{saveStates:[rule,rule]}}},"saved.config.json")).toThrow("Duplicate saved-state rule id");
 expect(()=>validateSimulationConfig({telemetry:{time:{saveStates:[{...rule,cooldown:-1}]}}},"saved.config.json")).toThrow();
});

test("preserves world and simulation options when config includes schema or passthrough keys", async () => {
	const dir = mkdtempSync(join(tmpdir(), "mr-config-preserve-"));
	try {
		writeFileSync(join(dir, "solar.world.js"), "window.bkSetupWorld(() => {});");
		writeFileSync(
			join(dir, "solar.world.config.json"),
			JSON.stringify({
				$schema: "https://example.com/simulation.schema.json",
				type: "world",
				portal: "wormhole",
				label: "Solar System 3D Explorer",
				caption: "Explore the solar system.",
				dependencies: ["https://cdn.example.com/three.min.js"],
				customNote: "passthrough metadata",
				props: { zoom: 1.5 },
			}),
		);
		writeFileSync(join(dir, "osc.js"), "window.bkSetup(800, 500, () => {});");
		writeFileSync(
			join(dir, "osc.config.json"),
			JSON.stringify({
				$schema: "https://example.com/simulation.schema.json",
				type: "block",
				label: "Damped Harmonic Oscillator",
				caption: "Spring-mass system.",
				height: 520,
				timeline: true,
				open: "workspace",
				customNote: "passthrough metadata",
				props: { k: 25 },
				tunables: { k: { type: "range", min: 1, max: 50 } },
			}),
		);

		const { simulationsExtension } = await import("../src/index.js");
		const { normalizeSimulationOptions, normalizeWorldOptions } = await import(
			"../src/shared/config.js"
		);

		const directWorld = normalizeWorldOptions({
			$schema: "https://example.com/simulation.schema.json",
			type: "world",
			src: "./solar.world.js",
			portal: "wormhole",
			label: "Solar System 3D Explorer",
			dependencies: ["https://cdn.example.com/three.min.js"],
		});
		expect(directWorld.portal).toBe("wormhole");
		expect(directWorld.label).toBe("Solar System 3D Explorer");

		const directSim = normalizeSimulationOptions(
			{
				$schema: "https://example.com/simulation.schema.json",
				type: "block",
				src: "./osc.js",
				label: "Damped Harmonic Oscillator",
				timeline: true,
				height: 520,
				open: "workspace",
			},
			undefined,
		);
		expect(directSim.label).toBe("Damped Harmonic Oscillator");
		expect(directSim.height).toBe(520);
		expect(directSim.open).toBe("workspace");
		expect(directSim.measurements?.timeline).toBe(true);

		const ext = simulationsExtension();
		const parsed = parseLesson(
			"# Lesson\n\n![Solar](./solar.world.js)\n\n![Osc](./osc.js)\n",
			{ contentBase: dir },
			dir,
		);
		const transformed = ext.transformLesson?.(parsed as any, {
			options: { contentBase: dir },
		}) as any;
		const worldBlock = transformed.blocks.find(
			(b: any) => b.name === "world",
		) as any;
		const simBlock = transformed.blocks.find(
			(b: any) => b.name === "simulation",
		) as any;
		expect(worldBlock).toBeDefined();
		expect(simBlock).toBeDefined();

		const renderWorldBlock = ext.blocks?.world as any;
		const worldRendered = (
			typeof renderWorldBlock === "function"
				? renderWorldBlock
				: renderWorldBlock.render
		)(worldBlock, {
			index: 0,
			options: { contentBase: dir },
		});
		expect(worldRendered.html).toContain('data-portal="wormhole"');
		expect(worldRendered.html).toContain(
			'data-world-title="Solar System 3D Explorer"',
		);

		const renderSimBlock = ext.blocks?.simulation as any;
		const simRendered = (
			typeof renderSimBlock === "function"
				? renderSimBlock
				: renderSimBlock.render
		)(simBlock, {
			index: 1,
			options: { contentBase: dir },
		});
		expect(simRendered.html).toContain("Damped Harmonic Oscillator");
		expect(simRendered.html).toContain('data-bk-sim-open="workspace"');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
