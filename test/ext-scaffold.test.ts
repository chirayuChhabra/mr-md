import { describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildProjectAsync } from "../src/compiler.js";
import { scaffoldExtension } from "../src/cli/ext.js";

describe("mr-md ext create scaffold", () => {
	test("scaffolds dual Node + Bun package structure with tsconfig, kit SDK, and build script", () => {
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-ext-scaffold-"));
		try {
			const res = scaffoldExtension("sparkline", tmp);
			expect(res.packageName).toBe("mr-md-ext-sparkline");
			expect(res.blockName).toBe("sparkline");

			const pkg = JSON.parse(
				readFileSync(path.join(res.dir, "package.json"), "utf8"),
			);
			expect(pkg.main).toBe("./dist/index.js");
			expect(pkg.types).toBe("./dist/index.d.ts");
			expect(pkg.exports["."]).toEqual({
				types: "./dist/index.d.ts",
				import: "./dist/index.js",
				default: "./dist/index.js",
			});
			expect(pkg.files).toEqual(["dist"]);
			expect(pkg.scripts.build).toContain("bun build ./src/index.ts");
			expect(pkg.scripts.build).toContain("bun build ./src/client.ts");
			expect(pkg.scripts.build).not.toContain("--external mr-md/kit/client");
			expect(pkg.scripts.test).toBe("bun test");
			expect(pkg["mr-md"]).toEqual({ extension: true });

			expect(existsSync(path.join(res.dir, "tsconfig.json"))).toBe(true);
			const tsconfig = JSON.parse(
				readFileSync(path.join(res.dir, "tsconfig.json"), "utf8"),
			);
			expect(tsconfig.compilerOptions.outDir).toBe("./dist");
			expect(tsconfig.compilerOptions.declaration).toBe(true);

			const indexSrc = readFileSync(
				path.join(res.dir, "src/index.ts"),
				"utf8",
			);
			expect(indexSrc).toContain('from "mr-md/kit"');
			expect(indexSrc).toContain("defineExtension");
			expect(indexSrc).toContain("defineBlock");
			expect(indexSrc).toContain('clientEntry: "./dist/client.js"');

			const clientSrc = readFileSync(
				path.join(res.dir, "src/client.ts"),
				"utf8",
			);
			expect(clientSrc).toContain('from "mr-md/kit/client"');
			expect(clientSrc).toContain("setupExtension");

			const testSrc = readFileSync(
				path.join(res.dir, "test/extension.test.ts"),
				"utf8",
			);
			expect(testSrc).toContain('from "mr-md/kit/testing"');
			expect(testSrc).toContain("renderLesson");
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});

	test("scaffolded extension builds dist/index.js and dist/client.js and renders in playground", async () => {
		const tmp = mkdtempSync(path.join(tmpdir(), "mrmd-ext-build-"));
		try {
			const res = scaffoldExtension("gauge", tmp);
			const nmDir = path.join(res.dir, "node_modules");
			mkdirSync(nmDir, { recursive: true });
			symlinkSync(
				process.cwd(),
				path.join(nmDir, "mr-md"),
				process.platform === "win32" ? "junction" : "dir",
			);
			const rootBinDir = path.join(process.cwd(), "node_modules", ".bin");
			const spawnEnv = existsSync(rootBinDir)
				? {
						...process.env,
						PATH: `${rootBinDir}${path.delimiter}${process.env.PATH ?? ""}`,
					}
				: process.env;

			const buildProc = Bun.spawnSync(["bun", "run", "build"], {
				cwd: res.dir,
				env: spawnEnv,
				stdout: "pipe",
				stderr: "pipe",
			});
			expect(
				buildProc.exitCode,
				`${buildProc.stdout.toString()}\n${buildProc.stderr.toString()}`,
			).toBe(0);
			expect(existsSync(path.join(res.dir, "dist/index.js"))).toBe(true);
			expect(existsSync(path.join(res.dir, "dist/index.d.ts"))).toBe(true);
			expect(existsSync(path.join(res.dir, "dist/client.js"))).toBe(true);

			const typecheckProc = Bun.spawnSync(["bun", "run", "typecheck"], {
				cwd: res.dir,
				env: spawnEnv,
				stdout: "pipe",
				stderr: "pipe",
			});
			expect(
				typecheckProc.exitCode,
				`${typecheckProc.stdout.toString()}\n${typecheckProc.stderr.toString()}`,
			).toBe(0);
			const builtClient = readFileSync(
				path.join(res.dir, "dist/client.js"),
				"utf8",
			);
			expect(builtClient).not.toContain('"mr-md/kit/client"');
			expect(builtClient).not.toContain("'mr-md/kit/client'");

			await buildProjectAsync(path.join(res.dir, "playground"));
			const html = readFileSync(
				path.join(res.dir, "playground", "out", "01-demo.html"),
				"utf8",
			);
			expect(html).toContain('data-mrmd-ext="mr-md-ext-gauge"');
			expect(html).toContain('data-mrmd-island="gauge"');
			expect(html).toContain("assets/ext/mr-md-ext-gauge/client.js");
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	});
});
