import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { bkThemeColors } from "../src/client/theme.js";
import { rawThemeCSS } from "../src/renderer/templates/assets.js";

describe("simulation theme colors", () => {
	test("maps iframe text tokens to the host ink and muted colors", () => {
		const values: Record<string, string> = {
			"--bg": "#07090c",
			"--paper": "#121212",
			"--line": "#182028",
			"--line-strong": "#24303c",
			"--ink": "#f0f0f0",
			"--muted": "#a1a1aa",
			"--accent": "#60a5fa",
			"--accent-soft": "rgba(96, 165, 250, 0.1)",
		};
		const styles = {
			getPropertyValue(name: string) {
				return values[name] ?? "";
			},
		};

		expect(bkThemeColors(styles)).toEqual({
			bg: "#07090c",
			paper: "#121212",
			line: "#182028",
			"line-strong": "#24303c",
			text: "#f0f0f0",
			"text-light": "#a1a1aa",
			accent: "#60a5fa",
			"accent-soft": "rgba(96, 165, 250, 0.1)",
		});
	});

	test("theme.css includes Neo pseudo-element reset and timeline fixes", async () => {
		const css = rawThemeCSS();

		// Universal pseudo-element reset for Neo mode
		expect(css).toContain('html[data-ui="neo"] *::before');
		expect(css).toContain('html[data-ui="neo"] *::after');

		// Neo timeline card fixes (sharp corners, no inner curve pseudo element)
		expect(css).toContain('html[data-ui="neo"] .bk-timeline-content');
		expect(css).toContain('html[data-ui="neo"] .bk-timeline-content::before');
		expect(css).toContain('display: none !important');

		// Neo tag styling and tag overflow
		expect(css).toContain('html[data-ui="neo"] .bk-tag');
		expect(css).toContain('.bk-tag-overflow');

		// Neo settings panel & segmented control polish
		expect(css).toContain('html[data-ui="neo"] .bk-segmented-control');
		expect(css).toContain('html[data-ui="neo"] .bk-theme-panel');

		// Top bar and toggle consistency
		expect(css).toContain('.bk-sidebar-top-bar');
		expect(css).toContain('.bk-sidebar-collapse');
		expect(css).toContain('top: 50%');

		// Back link has transparent border to prevent hover reflow
		expect(css).toContain('.bk-back-link');
		expect(css).toContain('border-bottom: 1px solid transparent !important');

		// Hero eyebrow row and byline
		expect(css).toContain('.bk-hero-eyebrow-row');
		expect(css).toContain('.bk-hero-byline');

		// Sticky top bar and reading progress
		expect(css).toContain('.bk-topbar');
		expect(css).toContain('.bk-topbar-progress-bar');
		expect(css).toContain('.bk-backdrop');

		// Chapter dashboard and hero stats
		expect(css).toContain('.bk-chapter-hero');
		expect(css).toContain('.bk-chapter-stats-bar');
		expect(css).toContain('.bk-hero-start-btn');

		// Neo & Playful overrides for topbar and hero
		expect(css).toContain('html[data-ui="neo"] .bk-topbar');
		expect(css).toContain('html[data-ui="playful"] .bk-hero-start-btn');

		// World immersive exit button is prominent red by default and fills red on hover (provided by @mr-md/simulations)
		const simCss = readFileSync(
			resolve("packages/simulations/dist/styles/simulations.css"),
			"utf8",
		);
		expect(simCss).toContain('.bk-topbar-btn.bk-world-exit-topbar-btn');
		expect(simCss).toContain('color: #ef4444;');
		expect(simCss).toContain('color: #ffffff !important;');
		expect(simCss).toContain('background: #ef4444 !important;');
	});

});
