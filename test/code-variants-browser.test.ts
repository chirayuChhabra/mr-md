import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";
import puppeteer, { type Browser, type Page } from "puppeteer";

let browser: Browser;
let page: Page;
let server: ReturnType<typeof Bun.serve>;
let baseUrl = "";

beforeAll(async () => {
	const outDir = join(process.cwd(), "mr-markdown-documentation", "out");
	if (
		!existsSync(join(outDir, "coding.html")) ||
		!existsSync(join(outDir, "quickstart.html"))
	) {
		await $`bun dist/cli.js build mr-markdown-documentation`.quiet();
	}

	server = Bun.serve({
		port: 0,
		fetch(req) {
			const url = new URL(req.url);
			const relPath =
				url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
			const filePath = join(outDir, relPath);
			if (!existsSync(filePath)) {
				return new Response("Not Found", { status: 404 });
			}
			return new Response(Bun.file(filePath));
		},
	});
	baseUrl = `http://127.0.0.1:${server.port}`;

	browser = await puppeteer.launch({
		headless: true,
		args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
	});
	page = await browser.newPage();
	await page.setViewport({ width: 1280, height: 800 });

	// Stub clipboard.writeText cleanly inside the page context for deterministic verification
	await page.evaluateOnNewDocument(() => {
		(window as unknown as { __copiedTexts: string[] }).__copiedTexts = [];
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				writeText: async (text: string) => {
					(window as unknown as { __copiedTexts: string[] }).__copiedTexts.push(
						text,
					);
				},
			},
		});
	});
});

afterAll(async () => {
	if (browser) await browser.close();
	if (server) server.stop(true);
});

test("Code block dropdown switches variants, updates language badge, copies active snippet, and syncs across blocks", async () => {
	await page.goto(`${baseUrl}/coding.html`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(".bk-code-block--variants .bk-code-variant-select");

	// First variant block on coding.html is npm/bun/pnpm/yarn
	const initialVisible = await page.$eval(
		".bk-code-block--variants .bk-code-panel:not([hidden]) code",
		(el) => el.textContent?.trim(),
	);
	expect(initialVisible).toBe("npm install mr-md");

	// Switch to bun (option index 1)
	await page.select(
		".bk-code-block--variants .bk-code-variant-select",
		"1",
	);

	const afterSwitchVisible = await page.$eval(
		".bk-code-block--variants .bk-code-panel:not([hidden]) code",
		(el) => el.textContent?.trim(),
	);
	expect(afterSwitchVisible).toBe("bun add mr-md");

	// Copy button copies the currently selected variant
	await page.click(".bk-code-block--variants .bk-copy-btn");
	const copied = await page.evaluate(
		() => (window as unknown as { __copiedTexts: string[] }).__copiedTexts,
	);
	expect(copied.at(-1)?.trim()).toBe("bun add mr-md");

	// Second variant block on coding.html switches between TypeScript and JavaScript
	const secondSelectSelector =
		".bk-code-block--variants:nth-of-type(n) .bk-code-variant-select";
	const selects = await page.$$(secondSelectSelector);
	expect(selects.length).toBeGreaterThanOrEqual(2);

	const initialBadge = await page.evaluate(() => {
		const blocks = document.querySelectorAll(".bk-code-block--variants");
		return blocks[1]?.querySelector(".bk-code-lang")?.textContent?.trim();
	});
	expect(initialBadge).toBe("TypeScript");

	await page.evaluate(() => {
		const blocks = document.querySelectorAll(".bk-code-block--variants");
		const sel = blocks[1]?.querySelector(
			".bk-code-variant-select",
		) as HTMLSelectElement | null;
		if (sel) {
			sel.value = "1";
			sel.dispatchEvent(new Event("change", { bubbles: true }));
		}
	});

	const updatedLangAndCode = await page.evaluate(() => {
		const blocks = document.querySelectorAll(".bk-code-block--variants");
		const block = blocks[1];
		return {
			badge: block?.querySelector(".bk-code-lang")?.textContent?.trim(),
			code: block
				?.querySelector(".bk-code-panel:not([hidden]) code")
				?.textContent?.trim(),
		};
	});
	expect(updatedLangAndCode.badge).toBe("JavaScript");
	expect(updatedLangAndCode.code).toContain("const defaultProps");

	// Now verify cross-page and cross-block sync (coding had 4 options, quickstart has 3)
	await page.goto(`${baseUrl}/quickstart.html`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector(".bk-code-block--variants .bk-code-variant-select");

	// Cross-page auto-sync carried "bun" over from coding.html even though quickstart defaults to bun too;
	// switch quickstart to npm (index 1) and verify all quickstart blocks update and persist
	await page.select(
		".bk-code-block--variants .bk-code-variant-select",
		"1",
	);

	const allSelectedValues = await page.evaluate(() =>
		Array.from(
			document.querySelectorAll<HTMLSelectElement>(
				".bk-code-block--variants .bk-code-variant-select",
			),
		).map((sel) => sel.selectedOptions[0]?.textContent?.trim()),
	);
	expect(allSelectedValues.length).toBeGreaterThanOrEqual(3);
	expect(allSelectedValues.every((v) => v === "npm")).toBe(true);

	// Reload and navigate back to coding.html (4 options) to ensure npm carried across different option sets
	await page.reload({ waitUntil: "domcontentloaded" });
	await page.waitForSelector(".bk-code-block--variants .bk-code-variant-select");
	const persistedValue = await page.$eval(
		".bk-code-block--variants .bk-code-variant-select",
		(el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent?.trim(),
	);
	expect(persistedValue).toBe("npm");

	await page.goto(`${baseUrl}/coding.html`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(".bk-code-block--variants .bk-code-variant-select");
	const codingSelection = await page.evaluate(() => {
		const blocks = document.querySelectorAll(".bk-code-block--variants");
		return [
			blocks[0]?.querySelector<HTMLSelectElement>(".bk-code-variant-select")?.selectedOptions[0]?.textContent?.trim(),
			blocks[1]?.querySelector<HTMLSelectElement>(".bk-code-variant-select")?.selectedOptions[0]?.textContent?.trim(),
		];
	});
	expect(codingSelection).toEqual(["npm", "JavaScript"]);
});
