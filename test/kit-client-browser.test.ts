import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer, { type Browser } from "puppeteer";
import { buildFileAsync, buildProjectAsync } from "../src/compiler.js";

describe("mr-md/kit/client browser SDK & lazy islands", () => {
	let browser: Browser;
	let tmpDir: string;
	let server: ReturnType<typeof Bun.serve>;
	let baseUrl: string;

	beforeAll(async () => {
		tmpDir = mkdtempSync(path.join(tmpdir(), "mrmd-kit-browser-"));
		writeFileSync(
			path.join(tmpDir, "client-ext.mjs"),
			`export default {
				name: "sdk-browser-ext",
				clientEntry: "./client-entry.js",
				activityBar: { id: "notes", label: "Notes", icon: "N" },
				blocks: {
					"lazy-box": {
						island: { hydrate: "interaction" },
						render() {
							return {
								html: '<button type="button" class="lazy-trigger">Click to hydrate</button>',
							};
						},
					},
					"eager-box": {
						island: { hydrate: "load" },
						render() {
							return {
								html: '<div class="eager-target">Eager</div>',
							};
						},
					},
					"split-island": {
						island: { entry: "./split-island.js", hydrate: "interaction" },
						render() {
							return {
								html: '<button type="button" class="split-trigger">Split island</button>',
								phone: '<div class="split-phone-view">Phone Split View</div>',
							};
						},
					},
				},
			};`,
			"utf8",
		);
		writeFileSync(
			path.join(tmpDir, "split-island.js"),
			`export default function mount(el, props) {
				window.__splitIslandProps = props;
				el.dataset.splitMounted = "yes";
				return () => { el.dataset.splitUnmounted = "yes"; };
			}`,
			"utf8",
		);
		writeFileSync(
			path.join(tmpDir, "client-entry.js"),
			`import { registerExtension, useMrmd } from "mr-md/kit/client";
			const mrmd = useMrmd();
			window.__sdkMounted = [];
			window.__sdkProps = {};
			let activeDrawer = null;
			registerExtension("sdk-browser-ext", {
				mount(el, props) {
					const kind = el.getAttribute("data-mrmd-island");
					window.__sdkMounted.push(kind);
					window.__sdkProps[kind] = props;
					el.dataset.mounted = "yes";
					return () => {
						el.dataset.unmounted = "yes";
					};
				},
				onActivate({ active }) {
					if (!activeDrawer) {
						activeDrawer = mrmd.ui.panel({
							id: "bar-notes",
							title: "Bar Notes",
							mount(c) { c.innerHTML = '<button type="button">OK</button>'; },
						});
					}
					if (active) activeDrawer.open();
					else activeDrawer.close();
				},
			});`,
			"utf8",
		);
		writeFileSync(
			path.join(tmpDir, "mrmd.config.json"),
			JSON.stringify({
				title: "SDK Course",
				extensions: ["./client-ext.mjs"],
			}),
			"utf8",
		);
		writeFileSync(
			path.join(tmpDir, "01-sdk.md"),
			'# SDK Lesson\n\n<eager-box label="Alpha" />\n\n<lazy-box count="7" />\n\n<split-island mode="3d" />\n',
			"utf8",
		);
		writeFileSync(
			path.join(tmpDir, "02-next.md"),
			"# Second Lesson\n\nNavigated via SDK.\n",
			"utf8",
		);

		await buildProjectAsync(tmpDir);
		const outDir = path.join(tmpDir, "out");
		server = Bun.serve({
			port: 0,
			fetch(req) {
				const url = new URL(req.url);
				const rel = url.pathname === "/" ? "/index.html" : url.pathname;
				const full = path.join(outDir, rel);
				if (!existsSync(full)) {
					return new Response("Not found", { status: 404 });
				}
				return new Response(Bun.file(full));
			},
		});
		baseUrl = `http://127.0.0.1:${server.port}`;

		browser = await puppeteer.launch({
			headless: true,
			args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
		});
	});

	afterAll(async () => {
		await browser?.close();
		server?.stop(true);
		if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
	});

	test("hydrates islands lazily on interaction and exposes typed page, events, UI, state, and services", async () => {
		const page = await browser.newPage();
		await page.goto(`${baseUrl}/01-sdk.html`, { waitUntil: "networkidle0" });

		// 1. Eager island mounted; interaction island NOT mounted yet
		const initial = await page.evaluate(() => ({
			mounted: (window as unknown as { __sdkMounted: string[] }).__sdkMounted,
			pageInfo: window.MrMarkdown?.page,
			lazyHydrated: document
				.querySelector(".lazy-trigger")
				?.getAttribute("data-mrmd-hydrated"),
		}));
		expect(initial.mounted).toEqual(["eager-box"]);
		expect(initial.lazyHydrated).toBeNull();
		expect(initial.pageInfo?.kind).toBe("lesson");
		expect(initial.pageInfo?.slug).toBe("01-sdk");
		expect(initial.pageInfo?.title).toBe("SDK Lesson");

		// 2. Clicking interaction island triggers hydration and delivers auto-serialized props
		await page.click(".lazy-trigger");
		await page.click(".split-trigger");
		await page.waitForFunction(
			() =>
				document
					.querySelector(".split-trigger")
					?.getAttribute("data-split-mounted") === "yes",
		);
		const afterClick = await page.evaluate(() => ({
			mounted: (window as unknown as { __sdkMounted: string[] }).__sdkMounted,
			sdkProps: (
				window as unknown as { __sdkProps: Record<string, unknown> }
			).__sdkProps,
			splitProps: (
				window as unknown as { __splitIslandProps: Record<string, unknown> }
			).__splitIslandProps,
			lazyHydrated: document
				.querySelector(".lazy-trigger")
				?.getAttribute("data-mrmd-hydrated"),
		}));
		expect(afterClick.mounted).toEqual(["eager-box", "lazy-box"]);
		expect(afterClick.sdkProps["eager-box"]).toEqual({ label: "Alpha" });
		expect(afterClick.sdkProps["lazy-box"]).toEqual({ count: "7" });
		expect(afterClick.splitProps).toEqual({ mode: "3d" });
		expect(afterClick.lazyHydrated).toBe("true");

		// 2b. Clicking activity bar opens panel above topbar, and Escape resets activity bar button
		await page.click('.bk-ext-bar-btn[data-mrmd-action-id="notes"]');
		const barPanelCheck = await page.evaluate(() => {
			const btn = document.querySelector<HTMLButtonElement>(
				'.bk-ext-bar-btn[data-mrmd-action-id="notes"]',
			);
			const panel = document.querySelector<HTMLElement>(".bk-kit-panel");
			const topbar = document.querySelector<HTMLElement>(".bk-topbar");
			const panelZ = panel ? Number(getComputedStyle(panel).zIndex) : 0;
			const topbarZ = topbar ? Number(getComputedStyle(topbar).zIndex) : 0;
			const pressedOpen = btn?.getAttribute("aria-pressed");
			document.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
			);
			const pressedAfterEsc = btn?.getAttribute("aria-pressed");
			return { panelZ, topbarZ, pressedOpen, pressedAfterEsc };
		});
		expect(barPanelCheck.panelZ).toBeGreaterThan(barPanelCheck.topbarZ);
		expect(barPanelCheck.pressedOpen).toBe("true");
		expect(barPanelCheck.pressedAfterEsc).toBe("false");

		// 3. Test UI panel (open, Escape close, focus restore), command palette, toast, state, services, hot event
		const sdkChecks = await page.evaluate(async () => {
			const mrmd = window.MrMarkdown!;

			// Services: when() works before and after provide()
			const seenServices: string[] = [];
			mrmd.services.when<string>("editor", (v) => seenServices.push(v));
			const disposeSvc = mrmd.services.provide("editor", "cm6-instance");
			const injected = mrmd.services.inject<string>("editor");
			disposeSvc();

			// State: block persistence + patch + subscribe
			const stateUpdates: unknown[] = [];
			const blk = mrmd.state.block<{ score: number; done?: boolean }>("q1");
			const unsubState = blk.subscribe((v) => stateUpdates.push(v));
			blk.set({ score: 1 });
			const patched = blk.patch({ done: true });
			const readBack = blk.get();
			unsubState();

			// Hot event subscription
			let hotPayload: unknown = null;
			const unsubHot = mrmd.on("hot", (e) => {
				hotPayload = e;
			});
			window.dispatchEvent(
				new CustomEvent("mrmd:hot", {
					detail: { event: "sim:update", payload: { fps: 60 } },
				}),
			);
			unsubHot();

			// Panel open + Escape close
			let panelClosed = false;
			const panel = mrmd.ui.panel({
				id: "notes",
				title: "Study Notes",
				mount(el) {
					el.innerHTML = '<button type="button" id="panel-inner-btn">Save</button>';
					return undefined;
				},
				onClose() {
					panelClosed = true;
				},
			});
			panel.open();
			const isOpenBeforeEsc = panel.isOpen();
			const dialogRole = document
				.querySelector(".bk-kit-panel")
				?.getAttribute("role");
			document.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
			);
			const isOpenAfterEsc = panel.isOpen();
			panel.destroy();

			// Command palette + toast
			let commandRan = false;
			const unregCmd = mrmd.ui.command({
				id: "say-hi",
				label: "Say Hello",
				run() {
					commandRan = true;
				},
			});
			mrmd.ui.openCommandPalette();
			const input = document.querySelector<HTMLInputElement>(
				".bk-kit-palette-input",
			);
			input?.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
			);
			unregCmd();

			mrmd.ui.toast("Saved!", { tone: "success", duration: 0 });
			const toastText = document.querySelector(
				".bk-kit-toast-msg",
			)?.textContent;
			const courseState = mrmd.state.course<{ streak: number }>("streak");
			courseState.set({ streak: 4 });
			const courseRead = courseState.get();

			return {
				seenServices,
				injected,
				hasAfterDispose: mrmd.services.has("editor"),
				patched,
				readBack,
				stateUpdates,
				hotPayload,
				isOpenBeforeEsc,
				dialogRole,
				isOpenAfterEsc,
				panelClosed,
				commandRan,
				toastText,
				courseRead,
			};
		});

		expect(sdkChecks.seenServices).toEqual(["cm6-instance"]);
		expect(sdkChecks.injected).toBe("cm6-instance");
		expect(sdkChecks.hasAfterDispose).toBe(false);
		expect(sdkChecks.patched).toEqual({ score: 1, done: true });
		expect(sdkChecks.readBack).toEqual({ score: 1, done: true });
		expect(sdkChecks.stateUpdates).toHaveLength(2);
		expect(sdkChecks.hotPayload).toEqual({
			event: "sim:update",
			payload: { fps: 60 },
		});
		expect(sdkChecks.isOpenBeforeEsc).toBe(true);
		expect(sdkChecks.dialogRole).toBe("dialog");
		expect(sdkChecks.isOpenAfterEsc).toBe(false);
		expect(sdkChecks.panelClosed).toBe(true);
		expect(sdkChecks.commandRan).toBe(true);
		expect(sdkChecks.toastText).toBe("Saved!");
		expect(sdkChecks.courseRead).toEqual({ streak: 4 });

		// 4. Test state.block(el), panel-to-panel replacement focus/history, and mrmd.navigate()
		const navAndStateCheck = await page.evaluate(async () => {
			const mrmd = window.MrMarkdown!;
			const eagerEl = document.querySelector<HTMLElement>(".eager-target")!;
			const elState = mrmd.state.block<{ v: number }>(eagerEl);
			elState.set({ v: 99 });
			const keyBeforeNav = elState.key;

			// Panel A -> Panel B replacement should not stack duplicate history entries
			const beforeLen = history.length;
			const pA = mrmd.ui.panel({
				id: "panel-a",
				title: "Panel A",
				mount(c) { c.innerHTML = "<p>A</p>"; },
			});
			const pB = mrmd.ui.panel({
				id: "panel-b",
				title: "Panel B",
				mount(c) { c.innerHTML = "<p>B</p>"; },
			});
			pA.open();
			pB.open();
			const aOpenAfterSwitch = pA.isOpen();
			const bOpenAfterSwitch = pB.isOpen();
			pB.close();
			await new Promise((r) => setTimeout(r, 80));
			const lenDelta = history.length - beforeLen;
			pA.destroy();
			pB.destroy();

			const navOk = await mrmd.navigate("02-next.html");
			const afterSlug = mrmd.page.slug;
			const keyAfterNav = elState.key;
			const valAfterNav = elState.get();

			// Public mrmd.history transient view API (onDismiss + close + dismissTransient + forgetTransient)
			const historyEvents: string[] = [];
			mrmd.history.openTransient({
				kind: "custom-modal",
				id: "m1",
				onDismiss: (reason) => historyEvents.push(`modal:${reason ?? ""}`),
			});
			// Replacing active transient invokes onDismiss on previous view
			mrmd.history.openTransient({
				kind: "custom-drawer",
				close: (reason) => historyEvents.push(`drawer-close:${reason}`),
				onDismiss: (reason) => historyEvents.push(`drawer-dismiss:${reason ?? ""}`),
			});
			mrmd.history.dismissTransient("custom-drawer");
			await new Promise((r) => setTimeout(r, 80));

			// Browser Back button invokes onDismiss("back") on active transient view
			mrmd.history.openTransient({
				kind: "back-modal",
				onDismiss: (reason) => historyEvents.push(`back-modal:${reason ?? ""}`),
			});
			history.back();
			await new Promise((r) => setTimeout(r, 120));

			mrmd.history.openTransient({ kind: "forget-modal" });
			mrmd.history.forgetTransient("forget-modal");

			return {
				aOpenAfterSwitch,
				bOpenAfterSwitch,
				lenDelta,
				navOk,
				afterSlug,
				keyBeforeNav,
				keyAfterNav,
				valAfterNav,
				historyEvents,
			};
		});

		expect(navAndStateCheck.aOpenAfterSwitch).toBe(false);
		expect(navAndStateCheck.bOpenAfterSwitch).toBe(true);
		expect(navAndStateCheck.lenDelta).toBeLessThanOrEqual(1);
		expect(navAndStateCheck.navOk).toBe(true);
		expect(navAndStateCheck.afterSlug).toBe("02-next");
		expect(navAndStateCheck.keyAfterNav).toBe(navAndStateCheck.keyBeforeNav);
		expect(navAndStateCheck.valAfterNav).toEqual({ v: 99 });
		expect(navAndStateCheck.historyEvents).toEqual([
			"modal:navigation",
			"back-modal:back",
		]);

		await page.close();
	});

	test("applies <template data-mrmd-phone-view> on initial phone viewport load", async () => {
		const page = await browser.newPage();
		await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
		await page.goto(`${baseUrl}/01-sdk.html`, { waitUntil: "networkidle0" });
		const phoneCheck = await page.evaluate(() => ({
			hasPhoneApp: document.documentElement.hasAttribute("data-phone-app"),
			phoneViewText: document.querySelector(".split-phone-view")?.textContent,
			hasDesktopSplitTrigger: Boolean(document.querySelector(".split-trigger")),
		}));
		expect(phoneCheck.hasPhoneApp).toBe(true);
		expect(phoneCheck.phoneViewText).toBe("Phone Split View");
		expect(phoneCheck.hasDesktopSplitTrigger).toBe(false);
		await page.close();
	});

	test("hydrates standalone single-file island.entry via __registerIsland without top-level export syntax errors", async () => {
		const standaloneDir = mkdtempSync(path.join(tmpdir(), "mrmd-standalone-island-"));
		try {
			writeFileSync(
				path.join(standaloneDir, "ext.mjs"),
				`export default {
					name: "solo-ext",
					blocks: {
						solo: {
							island: { entry: "./solo.js", hydrate: "load" },
							render: () => '<div class="solo-box">waiting</div>',
						},
					},
				};`,
				"utf8",
			);
			writeFileSync(
				path.join(standaloneDir, "solo.js"),
				`export default function mount(el, props) {
					el.textContent = "mounted:" + (props.msg || "");
					el.dataset.soloOk = "true";
				}`,
				"utf8",
			);
			writeFileSync(
				path.join(standaloneDir, "mrmd.config.json"),
				JSON.stringify({ extensions: ["./ext.mjs"] }),
				"utf8",
			);
			const mdPath = path.join(standaloneDir, "01-solo.md");
			writeFileSync(mdPath, '# Solo\n\n<solo msg="works" />\n', "utf8");
			await buildFileAsync(mdPath, {
				outDir: path.join(standaloneDir, "out"),
				standalone: true,
			});
			const html = readFileSync(
				path.join(standaloneDir, "out", "01-solo.html"),
				"utf8",
			);
			const page = await browser.newPage();
			const errors: string[] = [];
			page.on("pageerror", (e) => errors.push(e.message));
			await page.setContent(html, { waitUntil: "domcontentloaded" });
			await page.waitForFunction(
				() =>
					document.querySelector(".solo-box")?.getAttribute("data-solo-ok") ===
					"true",
			);
			const text = await page.evaluate(
				() => document.querySelector(".solo-box")?.textContent,
			);
			expect(errors).toEqual([]);
			expect(text).toBe("mounted:works");
			await page.close();
		} finally {
			rmSync(standaloneDir, { recursive: true, force: true });
		}
	});
});
