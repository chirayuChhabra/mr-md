import { afterAll, beforeAll, expect, test } from "bun:test";
import puppeteer, { type Browser } from "puppeteer";
import { iframeDoc } from "../src/renderer/blocks/iframe.js";
import { stepsIframeDoc } from "../src/renderer/blocks/steps-iframe.js";

let browser: Browser;

beforeAll(async () => {
	browser = await puppeteer.launch({
		headless: true,
		args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
	});
});

afterAll(async () => {
	await browser?.close();
});

const frameClock = `
	const frames = new Map();
	let frameId = 0;
	let now = 0;
	window.requestAnimationFrame = (callback) => {
		frames.set(++frameId, callback);
		return frameId;
	};
	window.cancelAnimationFrame = (id) => frames.delete(id);
	window.advanceFrame = () => {
		now += 16;
		for (const id of [...frames.keys()]) {
			const callback = frames.get(id);
			frames.delete(id);
			callback?.(now);
		}
	};
	window.frameState = () => ({
		playing: window.__loop,
		pending: frames.size,
		draws: draws.splice(0),
	});
	window.send = (data) => window.dispatchEvent(new MessageEvent("message", {
		source: window.parent, data,
	}));
	const draws = [];
`;

async function openFrame(doc: string) {
	const page = await browser.newPage();
	await page.setContent(
		`<iframe style="width:360px;height:240px" srcdoc="${doc}"></iframe>`,
	);
	const frame = (await page.waitForSelector("iframe"))!;
	const simulation = (await frame.contentFrame())!;
	await simulation.waitForFunction("window.ready");
	return { page, simulation };
}

for (const [kind, render] of [
	["block", iframeDoc],
	["guided", stepsIframeDoc],
] as const) {
	const guided = kind === "guided";

	test(`${kind} playback keeps its start and pause timing and one queued frame`, async () => {
		const { page, simulation } = await openFrame(
			render(
				`${frameClock}
				const sim = defineSimulation({ props: {} });
				bkSetup(() => draws.push(sim.deltaTime(now)));
				window.ready = true;`,
				"{}",
			),
		);
		try {
			const result = await simulation.evaluate(() => {
				const { advanceFrame, frameState, send } = window as any;
				const initial = frameState();
				send({ type: "bk:play" });
				send({ type: "bk:play" });
				const started = frameState();
				advanceFrame();
				advanceFrame();
				const running = frameState();
				send({ type: "bk:pause" });
				const paused = frameState();
				advanceFrame();
				const settled = frameState();
				return { initial, started, running, paused, settled };
			});
			expect(result.initial).toEqual({
				playing: false,
				pending: 0,
				draws: [0],
			});
			expect(result.started).toEqual({
				playing: true,
				pending: 1,
				draws: guided ? [0] : [],
			});
			expect(result.running).toEqual({
				playing: true,
				pending: 1,
				draws: [0, 0.016],
			});
			expect(result.paused).toEqual({
				playing: false,
				pending: guided ? 0 : 1,
				draws: [],
			});
			expect(result.settled).toEqual({
				playing: false,
				pending: 0,
				draws: guided ? [] : [0],
			});
		} finally {
			await page.close();
		}
	});

	test(`${kind} exact restore cancels playback and paused input redraws once at zero delta`, async () => {
		const { page, simulation } = await openFrame(
			render(
				`${frameClock}
				const sim = defineSimulation({ props: { increment: 1 } });
				let value = 0;
				bkRegisterSnapshot({ capture: () => ({ value }), restore: (state) => { value = state.value; } });
				window.addEventListener("pointermove", () => { value += sim.props.increment; });
				bkSetup(() => {
					const delta = sim.deltaTime(now);
					value += delta;
					draws.push({ value, delta, restoring: Boolean(window.__bkRestoring) });
				});
				window.ready = true;`,
				"{}",
			),
		);
		try {
			const result = await simulation.evaluate(() => {
				const { advanceFrame, frameState, send } = window as any;
				send({ type: "bk:play" });
				advanceFrame();
				advanceFrame();
				frameState();
				send({
					type: "bk:snapshot-restore",
					snapshot: { state: { value: 12 }, props: { increment: 2 }, time: 4 },
					resumePlayback: false,
				});
				const restored = frameState();
				window.dispatchEvent(new PointerEvent("pointermove"));
				window.dispatchEvent(new PointerEvent("pointermove"));
				const queued = frameState();
				advanceFrame();
				const edited = frameState();
				advanceFrame();
				return { restored, queued, edited, settled: frameState() };
			});
			expect(result.restored).toEqual({
				playing: false,
				pending: 0,
				draws: [{ value: 12, delta: 0, restoring: true }],
			});
			expect(result.queued).toEqual({ playing: false, pending: 1, draws: [] });
			expect(result.edited).toEqual({
				playing: false,
				pending: 0,
				draws: [{ value: 16, delta: 0, restoring: false }],
			});
			expect(result.settled).toEqual({ playing: false, pending: 0, draws: [] });
		} finally {
			await page.close();
		}
	});

	test(`${kind} playback started in a small frame draws once when the canvas becomes visible`, async () => {
		const { page, simulation } = await openFrame(
			render(
				`${frameClock}
				Object.defineProperty(window, "innerWidth", { configurable: true, value: 16 });
				bkSetup(() => draws.push("draw"));
				window.ready = true;`,
				"{}",
			),
		);
		try {
			const result = await simulation.evaluate(() => {
				const { advanceFrame, frameState, send } = window as any;
				const hidden = frameState();
				send({ type: "bk:play" });
				advanceFrame();
				const playingHidden = frameState();
				Object.defineProperty(window, "innerWidth", { value: 360 });
				advanceFrame();
				const visible = frameState();
				advanceFrame();
				return { hidden, playingHidden, visible, next: frameState() };
			});
			expect(result.hidden).toEqual({ playing: false, pending: 1, draws: [] });
			expect(result.playingHidden).toEqual({
				playing: true,
				pending: 2,
				draws: [],
			});
			expect(result.visible).toEqual({
				playing: true,
				pending: 1,
				draws: ["draw"],
			});
			expect(result.next).toEqual(result.visible);
		} finally {
			await page.close();
		}
	});
}

test("guided step transitions cancel playback before applying props and drawing", async () => {
	const { page, simulation } = await openFrame(
		stepsIframeDoc(
			`${frameClock}
			const sim = defineSimulation({ props: { value: 1 } });
			sim.onPropsChange((props) => draws.push(["props", props]));
			bkOnStep((index, step) => draws.push(["step", index, step.title, window.__loop]));
			bkOnReset((index, step) => draws.push(["reset", index, step.title, window.__loop]));
			bkSetup(() => draws.push(["draw", sim.props, sim.deltaTime(now)]));
			window.ready = true;`,
			"{}",
		),
	);
	try {
		const result = await simulation.evaluate(() => {
			const { advanceFrame, frameState, send } = window as any;
			send({ type: "bk:sim-play-state", playing: true });
			frameState();
			send({
				type: "bk:steps-set-step",
				stepIndex: 2,
				step: { title: "Compare" },
				props: { value: 3, extra: true },
			});
			const selected = frameState();
			send({ type: "bk:sim-play-state", playing: true });
			frameState();
			send({
				type: "bk:steps-reset-step",
				props: { value: 4 },
				replaceProps: true,
			});
			const reset = frameState();
			advanceFrame();
			return { selected, reset, settled: frameState() };
		});
		const selectionProps = { step: 2, value: 3, extra: true };
		expect(result.selected).toEqual({
			playing: false,
			pending: 0,
			draws: [
				["props", selectionProps],
				["step", 2, "Compare", false],
				["draw", selectionProps, 0],
			],
		});
		const resetProps = { step: 2, value: 4 };
		expect(result.reset).toEqual({
			playing: false,
			pending: 0,
			draws: [
				["props", resetProps],
				["reset", 2, "Compare", false],
				["draw", resetProps, 0],
			],
		});
		expect(result.settled).toEqual({ playing: false, pending: 0, draws: [] });
	} finally {
		await page.close();
	}
});

test("world setup keeps automatic playback and the camera and theme protocols", async () => {
	const { page, simulation } = await openFrame(
		iframeDoc(
			`${frameClock}
			window.addEventListener("bk:world-enter", () => draws.push("enter"));
			window.addEventListener("bk:world-exit", () => draws.push("exit"));
			bkSetupWorld((ctx, world) => draws.push({
				isWorld: world.isWorld, camera: { ...world.camera }, theme: bkThemeMode(),
			}));
			window.ready = true;`,
			"{}",
			false,
			[],
			true,
		),
	);
	try {
		const result = await simulation.evaluate(() => {
			const { advanceFrame, frameState, send, bkWorld } = window as any;
			const initial = frameState();
			send({ type: "bk:world-enter" });
			bkWorld.setCamera(4, 8, 2);
			send({ type: "bk:pause" });
			advanceFrame();
			const paused = frameState();
			send({ type: "bk:world-reset-camera" });
			send({ type: "bk:theme-sync", state: { theme: "dark", colors: {} } });
			advanceFrame();
			const redrawn = frameState();
			send({ type: "bk:world-exit" });
			return { initial, paused, redrawn, exited: frameState() };
		});
		expect(result.initial).toEqual({ playing: true, pending: 1, draws: [] });
		expect(result.paused).toEqual({
			playing: false,
			pending: 0,
			draws: [
				"enter",
				{ isWorld: true, camera: { x: 4, y: 8, zoom: 2 }, theme: "light" },
			],
		});
		expect(result.redrawn).toEqual({
			playing: false,
			pending: 0,
			draws: [
				{ isWorld: true, camera: { x: 0, y: 0, zoom: 1 }, theme: "dark" },
			],
		});
		expect(result.exited.draws).toEqual(["exit"]);
	} finally {
		await page.close();
	}
});
