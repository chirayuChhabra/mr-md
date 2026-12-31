import { expect, test } from "bun:test";
import { ExtensionRegistry } from "../src/extensions/index.js";
import { defineExtension } from "../src/kit/index.js";
import { mdToHtml, renderCodeBlock } from "../src/renderer/markdown/index.js";

function withCodeExtension(
	handler: (input: { code: string; language: string }) => string | false,
): ExtensionRegistry {
	const registry = new ExtensionRegistry();
	registry.register(
		defineExtension({
			name: "test-code-ext",
			markdown: () => ({
				renderer: {
					code(token: { text?: string; lang?: string }) {
						return handler({
							code: token.text ?? "",
							language: token.lang ?? "",
						});
					},
				},
			}),
		}),
	);
	return registry;
}

test("uses the first rendered H1 or H2 as the Markdown title", () => {
	const markdown =
		"```md\n# Code example\n```\n\n### Detail\n\n## Lesson title\n\n# Later";
	expect(mdToHtml(markdown).title).toBe("Lesson title");
	expect(mdToHtml("### Detail").title).toBe("");
});

test("markdown extension code hook receives full fence info and preserves surrounding content order", () => {
	const calls: { code: string; language: string }[] = [];
	const extensionRegistry = withCodeExtension(({ code, language }) => {
		calls.push({ code, language });
		return '<section class="replacement-code">Replacement</section>';
	});
	const { html } = mdToHtml(
		"Before\n\n```js run readonly\nconsole.log(1)\n```\n\nAfter",
		{ extensionRegistry },
	);
	expect(calls).toEqual([
		{ code: "console.log(1)", language: "js run readonly" },
	]);
	expect(html.indexOf("Before")).toBeLessThan(html.indexOf("Replacement"));
	expect(html.indexOf("Replacement")).toBeLessThan(html.indexOf("After"));
	expect(html).not.toContain("bk-code-runner");
});

test("markdown extension code hook also receives nested and unlabelled code", () => {
	const languages: string[] = [];
	const extensionRegistry = withCodeExtension(({ language }) => {
		languages.push(language);
		return "<pre>replacement</pre>";
	});
	mdToHtml("> ```python\n> print(1)\n> ```\n\n```\nplain\n```", {
		extensionRegistry,
	});
	expect(languages).toEqual(["python", ""]);
});

test("default code rendering emits static code blocks and escapes source", () => {
	const source = 'console.log("<script>")';
	const block = renderCodeBlock(source, "js run readonly");
	expect(block).toContain('class="bk-code-block"');
	expect(block).not.toContain('class="bk-code-runner"');
	expect(block).not.toContain('console.log("<script>")');
	expect(mdToHtml('```js\nalert("<script>")\n```').html).toContain(
		"bk-code-block",
	);
});

test("custom code HTML uses the existing sanitization boundary", () => {
	const extensionRegistry = withCodeExtension(
		() => '<section onclick="bad()">Safe</section><script>bad()</script>',
	);
	const { html } = mdToHtml("```js\ncode\n```", { extensionRegistry });
	expect(html).toContain("Safe");
	expect(html).not.toContain("onclick");
	expect(html).not.toContain("<script>");
});

test("core theme styles keep .bk-object base styles independent of code-runner", async () => {
	const themeObjectCss = await Bun.file(
		"src/styles/theme/03-code-runner.css",
	).text();
	const runnerCss = await Bun.file(
		"packages/code-runner/src/styles/runner.css",
	).text();
	expect(themeObjectCss).toContain(".bk-object {");
	expect(themeObjectCss).toContain(".bk-object--maximized {");
	expect(themeObjectCss).not.toContain(".bk-code-runner {");
	expect(runnerCss).not.toContain(".bk-object {");
});

test("markdown extension code hook receives raw single-fence variant block intact", () => {
	const calls: { code: string; language: string }[] = [];
	const body = "--- npm\nnpm i mr-md\n--- bun\nbun add mr-md";
	const extensionRegistry = withCodeExtension(({ code, language }) => {
		calls.push({ code, language });
		return `<pre>${code}</pre>`;
	});
	mdToHtml(`\`\`\`bash\n${body}\n\`\`\``, { extensionRegistry });
	expect(calls).toEqual([{ code: body, language: "bash" }]);
});
