import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import puppeteer, { type Browser } from "puppeteer";
import { renderMarimoCellsHtml } from "../src/renderer/markdown/marimo.js";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Marimo performance optimizations (browser)", () => {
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

	test("unifies non-colliding .py embeds, preserves isolated frames, and serves Service Worker", async () => {
		const dir = mkdtempSync(join(tmpdir(), "mr-md-marimo-perf-"));
		const mdPath = join(dir, "lesson.md");
		const unifiedPyPath = join(dir, "unified_nb.py");
		const iso1Path = join(dir, "iso1.py");
		const iso2Path = join(dir, "iso2.py");

		writeFileSync(
			unifiedPyPath,
			[
				"import marimo",
				"app = marimo.App()",
				"",
				"@app.cell",
				"def _():",
				"    import marimo as mo",
				'    mo.md("Unified Initial")',
				"    return",
			].join("\n"),
		);
		writeFileSync(
			iso1Path,
			[
				"import marimo",
				"app = marimo.App()",
				"",
				"@app.cell",
				"def _():",
				"    import marimo as mo",
				'    mo.md("Isolated First")',
				"    return",
			].join("\n"),
		);
		writeFileSync(join(dir, "iso1.config.json"), JSON.stringify({ isolated: true }));
		writeFileSync(iso2Path, ["x = 2", "x"].join("\n"));
		writeFileSync(join(dir, "iso2.config.json"), JSON.stringify({ isolated: true }));

		writeFileSync(
			mdPath,
			[
				"---",
				"title: Marimo Perf",
				"index: 1",
				"---",
				"",
				"Intro paragraph.",
				"",
				"```python marimo",
				"import marimo as mo",
				"inline_val = 7",
				"```",
				"",
				"![Unified](./unified_nb.py)",
				"",
				"![First Iso](./iso1.py)",
				"",
				'<div style="height: 2200px">spacer</div>',
				"",
				"![Second Iso](./iso2.py)",
			].join("\n"),
		);

		const child = spawn(process.execPath, [resolve("dist/cli.js"), "dev", dir], {
			env: { ...process.env, PORT: "0" },
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		child.stdout?.on("data", (c) => {
			output += c.toString();
		});
		child.stderr?.on("data", (c) => {
			output += c.toString();
		});

		const waitForOutput = async (needle: string, fromIndex = 0) => {
			const end = Date.now() + 12000;
			while (!output.slice(fromIndex).includes(needle)) {
				if (child.exitCode !== null || Date.now() > end) {
					throw new Error(`Timed out waiting for ${needle}:\n${output}`);
				}
				await pause(25);
			}
		};

		const page = await browser.newPage();
		try {
			await waitForOutput("Watching");
			await waitForOutput("http://localhost:");
			const baseUrl = output.match(/http:\/\/localhost:\d+/)?.[0];
			if (!baseUrl) throw new Error("Missing dev server URL");

			// Verify Service Worker endpoint, PyPI caching & proxy traversal protection
			const swRes = await fetch(`${baseUrl}/bk-marimo-sw.js`);
			expect(swRes.ok).toBe(true);
			expect(swRes.headers.get("Service-Worker-Allowed")).toBe("/");
			const swText = await swRes.text();
			expect(swText).toContain("https://pypi.org/simple/");
			expect(swText).toContain("https://pypi.org/pypi/");
			const badProxy = await fetch(`${baseUrl}/__bk_marimo/npm/..%2F..%2Fetc/passwd`);
			expect(badProxy.status).toBe(403);

			await page.goto(`${baseUrl}/lesson.html`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector('.bk-marimo-island[data-bk-src="./iso1.py"] iframe.bk-marimo-frame');

			const initialState = await page.evaluate(() => {
				const unified = document.querySelector(
					'.bk-marimo-island[data-bk-src="./unified_nb.py"]',
				);
				const isoIslands = Array.from(
					document.querySelectorAll('.bk-marimo-island[data-marimo-mode="isolated"]'),
				);
				const f0 = isoIslands[0]?.querySelector("iframe.bk-marimo-frame");
				const f1 = isoIslands[1]?.querySelector("iframe.bk-marimo-frame");
				if (f0) (f0 as unknown as { __bkAlive: boolean }).__bkAlive = true;
				return {
					metaBase:
						document
							.querySelector('meta[name="bk-marimo-cdn-base"]')
							?.getAttribute("content") || "",
					unifiedMode: unified?.getAttribute("data-marimo-mode") || "",
					unifiedHasIframe: Boolean(unified?.querySelector("iframe")),
					unifiedHash: unified?.getAttribute("data-marimo-hash") || "",
					f0HasSrcdoc: Boolean(f0?.hasAttribute("srcdoc")),
					f1LazyAttr: Boolean(f1?.hasAttribute("data-bk-marimo-srcdoc")),
					f1HasSrcdoc: Boolean(f1?.hasAttribute("srcdoc")),
					iso0Hash: isoIslands[0]?.getAttribute("data-marimo-hash") || "",
				};
			});

			expect(initialState.metaBase).toContain("/__bk_marimo/npm/@marimo-team/islands@");
			expect(initialState.unifiedMode).toBe("unified");
			expect(initialState.unifiedHasIframe).toBe(false);
			expect(initialState.f0HasSrcdoc).toBe(true);
			expect(initialState.f1LazyAttr).toBe(true);
			expect(initialState.f1HasSrcdoc).toBe(false);

			// 1. Editing markdown preserves the live isolated iframe DOM element without reload
			const mark1 = output.length;
			writeFileSync(
				mdPath,
				[
					"---",
					"title: Marimo Perf",
					"index: 1",
					"---",
					"",
					"Updated paragraph text.",
					"",
					"```python marimo",
					"import marimo as mo",
					"inline_val = 7",
					"```",
					"",
					"![Unified](./unified_nb.py)",
					"",
					"![First Iso](./iso1.py)",
					"",
					'<div style="height: 2200px">spacer</div>',
					"",
					"![Second Iso](./iso2.py)",
				].join("\n"),
			);
			await waitForOutput("Build successful", mark1);
			await page.waitForFunction(
				() =>
					document.body.textContent?.includes("Updated paragraph text.") ??
					false,
			);

			const afterMdEdit = await page.evaluate(() => {
				const f0 = document.querySelector(
					'.bk-marimo-island[data-bk-src="./iso1.py"] iframe.bk-marimo-frame',
				) as (HTMLIFrameElement & { __bkAlive?: boolean }) | null;
				return { alive: Boolean(f0?.__bkAlive) };
			});
			expect(afterMdEdit.alive).toBe(true);

			// 2. Editing unified .py updates host <marimo-cell-code> and hash without reloading page
			const mark2 = output.length;
			writeFileSync(
				unifiedPyPath,
				[
					"import marimo",
					"app = marimo.App()",
					"",
					"@app.cell",
					"def _():",
					"    import marimo as mo",
					'    mo.md("Unified Updated")',
					"    return",
				].join("\n"),
			);
			await waitForOutput("Build successful", mark2);
			await page.waitForFunction(
				(prevHash: string) => {
					const el = document.querySelector(
						'.bk-marimo-island[data-bk-src="./unified_nb.py"]',
					);
					return el && el.getAttribute("data-marimo-hash") !== prevHash;
				},
				{},
				initialState.unifiedHash,
			);

			const afterUnifiedEdit = await page.evaluate(() => {
				const unified = document.querySelector(
					'.bk-marimo-island[data-bk-src="./unified_nb.py"]',
				);
				const f0 = document.querySelector(
					'.bk-marimo-island[data-bk-src="./iso1.py"] iframe.bk-marimo-frame',
				) as (HTMLIFrameElement & { __bkAlive?: boolean }) | null;
				const cellsText = unified?.querySelector(
					"script.bk-marimo-cells-data",
				)?.textContent;
				const encodedCode = unified?.querySelector("marimo-cell-code")?.textContent || "";
				return {
					isoStillAlive: Boolean(f0?.__bkAlive),
					cellsText: cellsText || "",
					decodedCode: decodeURIComponent(encodedCode),
				};
			});
			expect(afterUnifiedEdit.isoStillAlive).toBe(true);
			expect(afterUnifiedEdit.cellsText).toContain("Unified Updated");
			expect(afterUnifiedEdit.decodedCode).not.toContain("import marimo as mo");

			// 3. Editing isolated .py sends incremental marimo-update without destroying iframe
			const mark3 = output.length;
			writeFileSync(
				iso1Path,
				[
					"import marimo",
					"app = marimo.App()",
					"",
					"@app.cell",
					"def _():",
					"    import marimo as mo",
					'    mo.md("Isolated Updated")',
					"    return",
				].join("\n"),
			);
			await waitForOutput("Build successful", mark3);
			await page.waitForFunction(
				(prevHash: string) => {
					const el = document.querySelector(
						'.bk-marimo-island[data-bk-src="./iso1.py"]',
					);
					return el && el.getAttribute("data-marimo-hash") !== prevHash;
				},
				{},
				initialState.iso0Hash,
			);

			const afterIsoEdit = await page.evaluate(() => {
				const island = document.querySelector(
					'.bk-marimo-island[data-bk-src="./iso1.py"]',
				);
				const f0 = island?.querySelector("iframe.bk-marimo-frame") as
					| (HTMLIFrameElement & { __bkAlive?: boolean })
					| null;
				const cellsText = island?.querySelector(
					"script.bk-marimo-cells-data",
				)?.textContent;
				return {
					alive: Boolean(f0?.__bkAlive),
					cellsText: cellsText || "",
				};
			});
			expect(afterIsoEdit.alive).toBe(true);
			expect(afterIsoEdit.cellsText).toContain("Isolated Updated");

			// 3b. Editing unified .py to introduce a symbol collision triggers reload & switches to isolated mode
			const markCollision = output.length;
			writeFileSync(
				unifiedPyPath,
				[
					"import marimo",
					"app = marimo.App()",
					"",
					"@app.cell",
					"def _():",
					"    import marimo as mo",
					"    inline_val = 99",
					'    mo.md(f"Collided: {inline_val}")',
					"    return",
				].join("\n"),
			);
			await waitForOutput("Build successful", markCollision);
			await page.waitForFunction(
				() =>
					document
						.querySelector('.bk-marimo-island[data-bk-src="./unified_nb.py"]')
						?.getAttribute("data-marimo-mode") === "isolated",
				{ timeout: 10000 },
			);
			const afterCollision = await page.evaluate(() => {
				const el = document.querySelector(
					'.bk-marimo-island[data-bk-src="./unified_nb.py"]',
				);
				return {
					mode: el?.getAttribute("data-marimo-mode") || "",
					hasIframe: Boolean(el?.querySelector("iframe.bk-marimo-frame")),
				};
			});
			expect(afterCollision.mode).toBe("isolated");
			expect(afterCollision.hasIframe).toBe(true);

			// 4. Chapter index carries prewarm & cdn-base meta, PJAX syncs cdn-base, and slider coalescing works
			await page.goto(`${baseUrl}/index.html`, { waitUntil: "domcontentloaded" });
			const indexMeta = await page.evaluate(() => ({
				cdnBase:
					document
						.querySelector('meta[name="bk-marimo-cdn-base"]')
						?.getAttribute("content") || "",
				prewarm:
					document
						.querySelector('meta[name="bk-marimo-prewarm"]')
						?.getAttribute("content") || "",
			}));
			expect(indexMeta.cdnBase).toContain("/__bk_marimo/npm/@marimo-team/islands@");
			expect(indexMeta.prewarm).toBe("true");

			await Promise.all([
				page.waitForFunction(
					() => location.pathname.endsWith("/lesson.html"),
					{ timeout: 10000 },
				),
				page.evaluate(() => {
					const link = document.querySelector<HTMLAnchorElement>(
						'a[href$="lesson.html"], a[href="./lesson.html"]',
					);
					link?.click();
				}),
			]);
			const afterPjaxCdn = await page.evaluate(
				() =>
					document
						.querySelector('meta[name="bk-marimo-cdn-base"]')
						?.getAttribute("content") || "",
			);
			expect(afterPjaxCdn).toContain("/__bk_marimo/npm/@marimo-team/islands@");

			// Verify wireMarimoEventCoalescer coalesces rapid marimo-value-ready bursts while dragging & flushes on pointerup
			const coalescerResult = await page.evaluate(async () => {
				const stage = document.createElement("div");
				stage.className = "bk-marimo-stage";
				const island = document.createElement("marimo-island");
				island.setAttribute("data-status", "running");
				const ui = document.createElement("marimo-ui-element");
				ui.setAttribute("object-id", "test-slider-0");
				const slider = document.createElement("marimo-slider");
				const thumb = document.createElement("span");
				thumb.setAttribute("role", "slider");
				slider.appendChild(thumb);
				ui.appendChild(slider);
				island.appendChild(ui);
				stage.appendChild(island);
				document.body.appendChild(stage);

				let bubbled = 0;
				const onReady = () => {
					bubbled++;
				};
				document.addEventListener("marimo-value-ready", onReady);

				thumb.dispatchEvent(
					new PointerEvent("pointerdown", { bubbles: true, composed: true }),
				);
				for (let i = 0; i < 6; i++) {
					// Real @marimo-team/islands dispatches marimo-value-ready directly on document.
					document.dispatchEvent(
						new CustomEvent("marimo-value-ready", {
							bubbles: true,
							composed: true,
							detail: { objectId: "test-slider-0" },
						}),
					);
				}
				const duringRunningDrag = bubbled;
				window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
				const afterPointerUp = bubbled;

				// Also verify element-targeted dispatch still coalesces cleanly.
				thumb.dispatchEvent(
					new PointerEvent("pointerdown", { bubbles: true, composed: true }),
				);
				for (let i = 0; i < 4; i++) {
					thumb.dispatchEvent(
						new CustomEvent("marimo-value-ready", {
							bubbles: true,
							composed: true,
							detail: { objectId: "test-slider-0" },
						}),
					);
				}
				const duringElDrag = bubbled;
				window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
				const afterElPointerUp = bubbled;

				document.removeEventListener("marimo-value-ready", onReady);
				stage.remove();
				return {
					duringRunningDrag,
					afterPointerUp,
					duringElDrag,
					afterElPointerUp,
				};
			});
			expect(coalescerResult.duringRunningDrag).toBe(0);
			expect(coalescerResult.afterPointerUp).toBe(1);
			expect(coalescerResult.duringElDrag).toBe(1);
			expect(coalescerResult.afterElPointerUp).toBe(2);

			// Verify cold boot durations do not poison subsequent idle slider drags into a 600ms freeze
			const streamAfterBoot = await page.evaluate(async () => {
				const stage = document.createElement("div");
				stage.className = "bk-marimo-island";
				const island = document.createElement("marimo-island");
				const out = document.createElement("marimo-cell-output");
				const loader = document.createElement("div");
				loader.className = "bk-marimo-loading";
				out.appendChild(loader);
				const ui = document.createElement("marimo-ui-element");
				ui.setAttribute("object-id", "test-slider-boot");
				const slider = document.createElement("marimo-slider");
				const thumb = document.createElement("span");
				thumb.setAttribute("role", "slider");
				slider.appendChild(thumb);
				ui.appendChild(slider);
				island.appendChild(out);
				island.appendChild(ui);
				stage.appendChild(island);
				document.body.appendChild(stage);

				island.setAttribute("data-status", "running");
				await new Promise((r) => setTimeout(r, 300));
				loader.remove();
				island.setAttribute("data-status", "idle");

				let streamedDuringDrag = 0;
				const onReady = () => {
					streamedDuringDrag++;
				};
				document.addEventListener("marimo-value-ready", onReady);

				thumb.dispatchEvent(
					new PointerEvent("pointerdown", { bubbles: true, composed: true }),
				);
				for (let i = 0; i < 4; i++) {
					document.dispatchEvent(
						new CustomEvent("marimo-value-ready", {
							bubbles: true,
							composed: true,
							detail: { objectId: "test-slider-boot" },
						}),
					);
					await new Promise((r) => setTimeout(r, 30));
				}
				const beforeUp = streamedDuringDrag;
				window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
				document.removeEventListener("marimo-value-ready", onReady);
				stage.remove();
				return { beforeUp, total: streamedDuringDrag };
			});
			expect(streamAfterBoot.beforeUp).toBeGreaterThanOrEqual(2);
		} finally {
			await page.close().catch(() => {});
			child.kill("SIGTERM");
			await new Promise<void>((r) => {
				if (child.exitCode !== null) r();
				else child.once("exit", () => r());
			});
			rmSync(dir, { recursive: true, force: true });
		}
	}, 30000);

	test("iframe doc processes bk:marimo-update-cells without MutationObserver", async () => {
		const html = renderMarimoCellsHtml(["x = 1", "x"], {
			isolated: true,
			frameId: "marimo-test",
		});
		const srcdocMatch = html.match(/srcdoc="([^"]*)"/);
		expect(srcdocMatch).not.toBeNull();
		const srcdoc = srcdocMatch![1]
			.replace(/&quot;/g, '"')
			.replace(/&lt;/g, "<")
			.replace(/&gt;/g, ">")
			.replace(/&amp;/g, "&");

		expect(srcdoc).not.toContain("MutationObserver");
		expect(srcdoc).toContain("ResizeObserver");
		expect(srcdoc).toContain("bk:marimo-update-cells");
		expect(srcdoc).toContain("wireIframeCoalescer");
		expect(srcdoc).toContain("canReplaceApp");
		expect(srcdoc).toContain('rel="preconnect"');
		expect(srcdoc).toContain('rel="modulepreload"');
		expect(srcdoc).toContain('rel="preload" as="style"');
	});

	test("executes real Python cells via Marimo islands and Pyodide in Chromium", async () => {
		const dir = mkdtempSync(join(tmpdir(), "mr-md-marimo-live-"));
		const mdPath = join(dir, "lesson.md");
		writeFileSync(
			mdPath,
			[
				"---",
				"title: Live Pyodide",
				"index: 1",
				"---",
				"",
				'```python marimo title="Live Cell"',
				"import marimo as mo",
				"x = 6 * 7",
				'mo.md(f"Pyodide Live Answer: {x}")',
				"```",
			].join("\n"),
		);

		const child = spawn(process.execPath, [resolve("dist/cli.js"), "dev", dir], {
			env: { ...process.env, PORT: "0" },
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		child.stdout?.on("data", (c) => {
			output += c.toString();
		});
		child.stderr?.on("data", (c) => {
			output += c.toString();
		});

		const page = await browser.newPage();
		try {
			const end = Date.now() + 12000;
			while (
				!(output.includes("Watching") && /http:\/\/localhost:\d+/.test(output))
			) {
				if (child.exitCode !== null || Date.now() > end) {
					throw new Error(`Timed out starting dev server:\n${output}`);
				}
				await pause(25);
			}
			const baseUrl = output.match(/http:\/\/localhost:\d+/)?.[0];
			if (!baseUrl) throw new Error("Missing dev server URL");

			await page.goto(`${baseUrl}/lesson.html`, {
				waitUntil: "domcontentloaded",
			});
			await page.waitForFunction(
				() => {
					const island = document.querySelector("marimo-island");
					return (
						island?.getAttribute("data-status") === "idle" &&
						(island.textContent?.includes("Pyodide Live Answer: 42") ?? false)
					);
				},
				{ timeout: 30000 },
			);
			const result = await page.evaluate(() => {
				const island = document.querySelector("marimo-island");
				return {
					text: island?.textContent?.trim() ?? "",
					hasLoader: Boolean(island?.querySelector(".bk-marimo-loading")),
				};
			});
			expect(result.text).toContain("Pyodide Live Answer: 42");
			expect(result.hasLoader).toBe(false);
		} finally {
			await page.close().catch(() => {});
			child.kill("SIGTERM");
			await new Promise<void>((r) => {
				if (child.exitCode !== null) r();
				else child.once("exit", () => r());
			});
			rmSync(dir, { recursive: true, force: true });
		}
	}, 60000);
});
