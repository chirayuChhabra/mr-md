import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer from "puppeteer";
import { buildProjectAsync } from "../src/compiler.js";

describe("Extension Client Lifecycle (Browser E2E)", () => {
	let tempRoot: string;

	beforeAll(() => {
		tempRoot = mkdtempSync(path.join(tmpdir(), "mrmd-ext-e2e-"));
	});

	afterAll(() => {
		rmSync(tempRoot, { recursive: true, force: true });
	});

	test("mounts client extensions on load and invokes unmount cleanup on SPA navigation", async () => {
		const projDir = path.join(tempRoot, "spa-lifecycle");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "client.js"),
			`window.__extEvents = window.__extEvents || [];
window.MrMarkdown?.registerExtension("live-widget", {
  mount(el, props) {
    window.__extEvents.push("mount:" + props.id);
    el.dataset.mounted = "true";
    return () => {
      window.__extEvents.push("unmount:" + props.id);
    };
  },
});
`,
		);

		writeFileSync(
			path.join(projDir, "ext.mjs"),
			`export default {
  name: "spa-ext",
  apiVersion: 1,
  clientEntry: "./client.js",
  blocks: {
    "live-widget": {
      render(block) {
        return {
          html: '<div class="live-widget" data-mrmd-ext="live-widget" data-mrmd-props=\\'' + JSON.stringify(block.props) + '\\'>' + block.body + '</div>',
        };
      },
    },
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./ext.mjs"] }),
		);

		writeFileSync(
			path.join(projDir, "01-first.md"),
			`---
title: First Lesson
---

<live-widget id="one">Widget One</live-widget>
`,
		);

		writeFileSync(
			path.join(projDir, "02-second.md"),
			`---
title: Second Lesson
---

<live-widget id="two">Widget Two</live-widget>
`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);

		const server = Bun.serve({
			port: 0,
			async fetch(req) {
				const url = new URL(req.url);
				const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
				const file = Bun.file(path.join(outDir, rel));
				if (await file.exists()) {
					return new Response(file);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		const browser = await puppeteer.launch({
			headless: true,
			args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
		});

		try {
			const page = await browser.newPage();
			await page.goto(`http://localhost:${server.port}/01-first.html`, {
				waitUntil: "networkidle0",
			});

			const firstMounted = await page.evaluate(() => ({
				mounted: document
					.querySelector('[data-mrmd-ext="live-widget"]')
					?.getAttribute("data-mounted"),
				events: (window as unknown as { __extEvents?: string[] }).__extEvents,
			}));
			expect(firstMounted.mounted).toBe("true");
			expect(firstMounted.events).toEqual(["mount:one"]);

			await page.click('a.bk-end-link--next[href="02-second.html"]');
			await page.waitForFunction(
				() =>
					document
						.querySelector('[data-mrmd-ext="live-widget"]')
						?.textContent?.includes("Widget Two") &&
					document
						.querySelector('[data-mrmd-ext="live-widget"]')
						?.getAttribute("data-mounted") === "true",
			);

			const afterNav = await page.evaluate(
				() => (window as unknown as { __extEvents?: string[] }).__extEvents,
			);
			expect(afterNav).toEqual(["mount:one", "unmount:one", "mount:two"]);
		} finally {
			await browser.close();
			server.stop(true);
		}
	}, 20000);

	test("void mount runs once per element, isolated from throwing siblings, and wrapped layout uses full navigation", async () => {
		const projDir = path.join(tempRoot, "void-and-wrapped");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "throwing-client.js"),
			`window.MrMarkdown?.registerExtension("broken-widget", {
  mount() {
    throw new Error("boom in broken-widget");
  },
});
`,
		);

		writeFileSync(
			path.join(projDir, "void-client.js"),
			`window.__voidMountCount = 0;
window.MrMarkdown?.registerExtension("void-widget", {
  mount(el) {
    window.__voidMountCount += 1;
    el.dataset.voidMounted = String(window.__voidMountCount);
  },
});
`,
		);

		writeFileSync(
			path.join(projDir, "ext-a.mjs"),
			`export default {
  name: "ext-a",
  apiVersion: 1,
  clientEntry: "./throwing-client.js",
  blocks: {
    "broken-widget": {
      render(block) {
        return { html: '<div data-mrmd-ext="broken-widget">' + block.body + '</div>' };
      },
    },
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "ext-b.mjs"),
			`export default {
  name: "ext-b",
  apiVersion: 1,
  clientEntry: "./void-client.js",
  blocks: {
    "void-widget": {
      render(block) {
        return { html: '<div data-mrmd-ext="void-widget">' + block.body + '</div>' };
      },
    },
  },
  layout({ lesson, defaultRender }) {
    return defaultRender().replace("</body>", '<div id="custom-shell-banner">' + lesson.meta.slug + '</div></body>');
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./ext-a.mjs", "./ext-b.mjs"] }),
		);

		writeFileSync(
			path.join(projDir, "01-one.md"),
			`---
title: One
---

<broken-widget>Oops</broken-widget>

<void-widget>Stable</void-widget>
`,
		);

		writeFileSync(
			path.join(projDir, "02-two.md"),
			`---
title: Two
---

<void-widget>Second</void-widget>
`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);

		const server = Bun.serve({
			port: 0,
			async fetch(req) {
				const url = new URL(req.url);
				const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
				const file = Bun.file(path.join(outDir, rel));
				if (await file.exists()) {
					return new Response(file);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		const browser = await puppeteer.launch({
			headless: true,
			args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
		});

		try {
			const page = await browser.newPage();
			await page.goto(`http://localhost:${server.port}/01-one.html`, {
				waitUntil: "networkidle0",
			});

			const state = await page.evaluate(() => {
				window.MrMarkdown?.mountExtensions();
				return {
					count: (window as unknown as { __voidMountCount?: number })
						.__voidMountCount,
					attr: document
						.querySelector('[data-mrmd-ext="void-widget"]')
						?.getAttribute("data-void-mounted"),
					banner: document.querySelector("#custom-shell-banner")?.textContent,
				};
			});
			expect(state.count).toBe(1);
			expect(state.attr).toBe("1");
			expect(state.banner).toBe("01-one");

			await Promise.all([
				page.waitForNavigation({ waitUntil: "networkidle0" }),
				page.click('a.bk-end-link--next[href="02-two.html"]'),
			]);
			const secondBanner = await page.$eval(
				"#custom-shell-banner",
				(el) => el.textContent,
			);
			expect(secondBanner).toBe("02-two");
		} finally {
			await browser.close();
			server.stop(true);
		}
	}, 20000);

	test("keeps persistent sidebarTop extension mounted across SPA navigation and cleans up on re-register", async () => {
		const projDir = path.join(tempRoot, "persistent-slot");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "slot-client.js"),
			`const log = (window.__slotLog = []);
window.MrMarkdown.registerExtension("persist-badge", {
  mount(el, props) {
    log.push("mount:" + (props.v || "v1"));
    return () => log.push("unmount:" + (props.v || "v1"));
  },
});
`,
		);

		writeFileSync(
			path.join(projDir, "slot-ext.mjs"),
			`export default {
  name: "slot-ext",
  apiVersion: 1,
  clientEntry: "./slot-client.js",
  slots: {
    sidebarTop({ lesson }) {
      return '<div data-mrmd-ext="persist-badge" data-mrmd-props=\\'' + JSON.stringify({ v: lesson?.meta?.slug || "" }) + '\\'>Badge</div>';
    },
  },
};
`,
		);

		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({ extensionSecurity: { mode: "trusted" }, extensions: ["./slot-ext.mjs"] }),
		);
		writeFileSync(
			path.join(projDir, "01-first.md"),
			"---\ntitle: First\n---\n\nAlpha\n",
		);
		writeFileSync(
			path.join(projDir, "02-second.md"),
			"---\ntitle: Second\n---\n\nBeta\n",
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);

		const server = Bun.serve({
			port: 0,
			async fetch(req) {
				const url = new URL(req.url);
				const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
				const file = Bun.file(path.join(outDir, rel));
				if (await file.exists()) return new Response(file);
				return new Response("Not Found", { status: 404 });
			},
		});

		const browser = await puppeteer.launch({
			headless: true,
			args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
		});

		try {
			const page = await browser.newPage();
			await page.goto(`http://localhost:${server.port}/01-first.html`, {
				waitUntil: "networkidle0",
			});

			await page.click('a.bk-end-link--next[href="02-second.html"]');
			await page.waitForFunction(
				() => document.title.includes("Second"),
				{ timeout: 5000 },
			);

			const afterNav = await page.evaluate(
				() => (window as unknown as { __slotLog: string[] }).__slotLog.slice(),
			);
			expect(afterNav).toEqual(["mount:01-first"]);

			const afterReregister = await page.evaluate(() => {
				const log = (window as unknown as { __slotLog: string[] }).__slotLog;
				window.MrMarkdown?.registerExtension("persist-badge", {
					mount() {
						log.push("mount:v2");
						return () => log.push("unmount:v2");
					},
				});
				return log.slice();
			});
			expect(afterReregister).toEqual([
				"mount:01-first",
				"unmount:01-first",
				"mount:v2",
			]);
		} finally {
			await browser.close();
			server.stop(true);
		}
	}, 20000);

	test("toggles right-side extension bar active state on click and persists across SPA navigation", async () => {
		const projDir = path.join(tempRoot, "ext-bar-e2e");
		mkdirSync(projDir, { recursive: true });

		writeFileSync(
			path.join(projDir, "client.js"),
			`window.__barEvents = [];
window.MrMarkdown?.registerExtension("tutor-ext", {
  onActivate({ id, active }) {
    window.__barEvents.push(id + ":" + active);
  },
});
`,
		);
		writeFileSync(
			path.join(projDir, "ext.mjs"),
			`export default {
  name: "tutor-ext",
  apiVersion: 1,
  permissions: ["slots"],
  clientEntry: "./client.js",
  activityBar: {
    id: "tutor",
    label: "Open Tutor",
    icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  },
};
`,
		);
		writeFileSync(
			path.join(projDir, "mrmd.config.json"),
			JSON.stringify({
				extensionSecurity: { mode: "restricted", allow: { "tutor-ext": ["slots", "scripts"] } },
				extensions: ["./ext.mjs"],
			}),
		);
		writeFileSync(
			path.join(projDir, "01-first.md"),
			`---\ntitle: First Lesson\n---\n\nFirst content\n`,
		);
		writeFileSync(
			path.join(projDir, "02-second.md"),
			`---\ntitle: Second Lesson\n---\n\nSecond content\n`,
		);

		const indexPath = await buildProjectAsync(projDir);
		const outDir = path.dirname(indexPath);

		const server = Bun.serve({
			port: 0,
			async fetch(req) {
				const url = new URL(req.url);
				const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
				const file = Bun.file(path.join(outDir, rel));
				if (await file.exists()) {
					return new Response(file);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		const browser = await puppeteer.launch({
			headless: true,
			args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
		});

		try {
			const page = await browser.newPage();
			await page.goto(`http://localhost:${server.port}/01-first.html`, {
				waitUntil: "networkidle0",
			});

			const btnSelector = '.bk-ext-bar-btn[data-mrmd-ext-action="tutor-ext"]';
			const initialPressed = await page.$eval(btnSelector, (el) =>
				el.getAttribute("aria-pressed"),
			);
			expect(initialPressed).toBe("false");

			// Activate on click
			await page.click(btnSelector);
			const activeState = await page.$eval(btnSelector, (el) => ({
				pressed: el.getAttribute("aria-pressed"),
				active: el.getAttribute("data-active"),
			}));
			expect(activeState).toEqual({ pressed: "true", active: "true" });

			// Navigate via SPA: bar button and active state persist
			await page.click('a.bk-end-link--next[href="02-second.html"]');
			await page.waitForFunction(
				(sel: string) => {
					if (
						!document.title.includes("Second") ||
						!window.location.pathname.endsWith("02-second.html")
					) {
						return false;
					}
					const btn = document.querySelector(sel);
					if (!btn) return false;
					const rect = btn.getBoundingClientRect();
					if (rect.width === 0 || rect.height === 0) return false;
					const hit = document.elementFromPoint(
						rect.left + rect.width / 2,
						rect.top + rect.height / 2,
					);
					return Boolean(hit && btn.contains(hit));
				},
				{ timeout: 5000 },
				btnSelector,
			);
			const afterNavState = await page.$eval(btnSelector, (el) => ({
				pressed: el.getAttribute("aria-pressed"),
				active: el.getAttribute("data-active"),
			}));
			expect(afterNavState).toEqual({ pressed: "true", active: "true" });

			// Toggle off on second click
			await page.click(btnSelector);
			await page.waitForFunction(
				(sel: string) =>
					document.querySelector(sel)?.getAttribute("aria-pressed") === "false",
				{ timeout: 5000 },
				btnSelector,
			);
			const finalState = await page.$eval(btnSelector, (el) => ({
				pressed: el.getAttribute("aria-pressed"),
				active: el.getAttribute("data-active"),
			}));
			expect(finalState).toEqual({ pressed: "false", active: "false" });

			const events = await page.evaluate(
				() => (window as unknown as { __barEvents: string[] }).__barEvents,
			);
			expect(events).toEqual(["tutor:true", "tutor:false"]);
		} finally {
			await browser.close();
			server.stop(true);
		}
	}, 20000);
});
