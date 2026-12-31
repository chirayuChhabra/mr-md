import { afterEach, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildProjectAsync } from "../../../src/compiler.js";
import codeRunnerExtension from "../src/index.js";

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
	tmpDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tmpDirs.length > 0) {
		const dir = tmpDirs.pop();
		if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
	}
});

describe("@mr-md/code-runner as MrmdExtension", () => {
	test("default export is a valid MrmdExtension factory", () => {
		const ext = codeRunnerExtension({ remote: "wandbox" });
		expect(ext.name).toBe("@mr-md/code-runner");
		expect(ext.apiVersion).toBe(1);
		expect(ext.styles).toEqual(["./dist/styles/runner.css"]);
		expect(ext.clientEntry).toBe("./dist/client.bundle.js");
		expect(ext.slots?.head?.({ options: {} })).toContain(
			"window.__MRMD_CODE_RUNNER__=",
		);
		expect(ext.slots?.head?.({ options: {} })).toContain("wandbox.org");
	});

	test("builds a project with @mr-md/code-runner configured in extensions", async () => {
		const projectDir = makeTempDir("mrmd-code-runner-ext-");
		const outDir = path.join(projectDir, "out");
		mkdirSync(projectDir, { recursive: true });
		mkdirSync(path.join(projectDir, "node_modules", "@mr-md"), {
			recursive: true,
		});
		symlinkSync(
			path.resolve("packages/code-runner"),
			path.join(projectDir, "node_modules", "@mr-md", "code-runner"),
			"junction",
		);
		writeFileSync(
			path.join(projectDir, "mrmd.config.json"),
			JSON.stringify(
				{
					title: "Code Runner Ext Test",
					extensions: [["@mr-md/code-runner", { remote: "wandbox" }]],
				},
				null,
				2,
			),
		);
		writeFileSync(
			path.join(projectDir, "01-intro.md"),
			[
				"# Intro",
				"",
				"```js run",
				"console.log(2 + 2);",
				"```",
				"",
				"```js",
				"// static block falls back to Shiki",
				"const x = 1;",
				"```",
			].join("\n"),
		);

		await buildProjectAsync(projectDir, { outDir });

		const html = readFileSync(path.join(outDir, "01-intro.html"), "utf-8");
		expect(html).toContain("bk-code-runner");
		expect(html).toContain("bk-code-block");
		expect(html).toContain("window.__MRMD_CODE_RUNNER__=");
		expect(html).toContain("assets/ext/mr-md-code-runner/runner.css");
		expect(html).toContain("assets/ext/mr-md-code-runner/client.bundle.js");
		expect(
			existsSync(path.join(outDir, "assets/ext/mr-md-code-runner/runner.css")),
		).toBe(true);
		expect(
			existsSync(
				path.join(outDir, "assets/ext/mr-md-code-runner/client.bundle.js"),
			),
		).toBe(true);
	});
});
