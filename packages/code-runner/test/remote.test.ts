import { describe, expect, test } from "bun:test";
import {
	buildRemotePayload,
	codeRunnerExtension,
	codeRunnerSettingsSchema,
	parseRemoteResponse,
	resolveRemoteConfig,
} from "../src/index.js";
import { renderLesson } from "mr-md/kit/testing";

describe("Code runner remote presets and schema", () => {
	test("wandbox preset resolves multi-language payloads and merges compile + runtime stderr", () => {
		const parsed = codeRunnerSettingsSchema.parse({ remote: "wandbox" });
		const resolved = resolveRemoteConfig(parsed.remote);
		expect(resolved?.preset).toBe("wandbox");
		expect(resolved?.url).toBe("https://wandbox.org/api/compile.json");

		const cppPayload = buildRemotePayload(resolved!, {
			language: "cpp",
			code: "int main() {}",
			stdin: "123",
		});
		expect(cppPayload).toEqual({
			compiler: "gcc-head",
			options: "c++23,warning",
			code: "int main() {}",
			stdin: "123",
		});

		const rustPayload = buildRemotePayload(resolved!, {
			language: "rust",
			code: "fn main() {}",
			stdin: "",
		});
		expect(rustPayload).toEqual({
			compiler: "rust-head",
			code: "fn main() {}",
			stdin: "",
		});

		const response = parseRemoteResponse(resolved!, {
			program_output: "42\n",
			compiler_error: "warning: unused",
			program_error: "runtime note",
			status: "0",
		});
		expect(response).toEqual({
			stdout: "42\n",
			stderr: "warning: unused\nruntime note",
			exitCode: 0,
		});
	});

	test("URL string shorthand expands to default JSON request and response contract", () => {
		const parsed = codeRunnerSettingsSchema.parse({
			remote: "https://run.example.com/execute",
		});
		const resolved = resolveRemoteConfig(parsed.remote);
		expect(resolved).toEqual({ url: "https://run.example.com/execute" });

		const payload = buildRemotePayload(resolved!, {
			language: "go",
			code: "package main",
			stdin: "hi",
		});
		expect(payload).toEqual({
			language: "go",
			code: "package main",
			stdin: "hi",
		});

		const response = parseRemoteResponse(resolved!, {
			stdout: "ok",
			stderr: "",
			exitCode: 0,
		});
		expect(response).toEqual({ stdout: "ok", stderr: "", exitCode: 0 });
	});

	test("custom remote object supports nested templates and dot-path arrays", () => {
		const parsed = codeRunnerSettingsSchema.parse({
			remote: {
				url: "https://api.example.com/v2/run",
				headers: { "X-Client": "mr-md-docs" },
				body: {
					lang: "{{language}}",
					files: [{ content: "{{code}}" }],
					input: "{{stdin}}",
				},
				result: {
					stdout: "run.stdout",
					stderr: ["compile.stderr", "run.stderr"],
					exitCode: "run.code",
				},
			},
		});
		const resolved = resolveRemoteConfig(parsed.remote)!;

		expect(
			buildRemotePayload(resolved, {
				language: "c",
				code: "int main(){}",
				stdin: "x",
			}),
		).toEqual({
			lang: "c",
			files: [{ content: "int main(){}" }],
			input: "x",
		});

		expect(
			parseRemoteResponse(resolved, {
				compile: { stderr: "" },
				run: { stdout: "done", stderr: "boom", code: 1 },
			}),
		).toEqual({ stdout: "done", stderr: "boom", exitCode: 1 });
	});

	test("rejects credential headers in remote.headers", () => {
		for (const header of ["Authorization", "x-api-key", "Cookie"]) {
			const res = codeRunnerSettingsSchema.safeParse({
				remote: {
					url: "https://api.example.com/run",
					headers: { [header]: "secret" },
				},
			});
			expect(res.success).toBe(false);
		}
	});

	test("codeRunnerExtension accepts wandbox and URL string shorthands", async () => {
		const wandbox = await renderLesson("# T\n\n```cpp run\nint main() { return 0; }\n```\n", {
			extensions: [codeRunnerExtension({ remote: "wandbox" })],
		});
		expect(wandbox.html).toContain('class="bk-code-runner"');
		expect(wandbox.html).toContain('"preset":"wandbox"');

		const customUrl = await renderLesson("# T\n\n```rust run\nfn main() {}\n```\n", {
			extensions: [
				codeRunnerExtension({ remote: "https://run.example.com/execute" }),
			],
		});
		expect(customUrl.html).toContain('class="bk-code-runner"');
		expect(customUrl.html).toContain('"url":"https://run.example.com/execute"');
	});

	test("web: false routes JS and Python to remote when remote is configured, and disables them otherwise", async () => {
		const pyRemote = await renderLesson("# T\n\n```python run\nprint(1)\n```\n", {
			extensions: [
				codeRunnerExtension({
					web: false,
					remote: "https://run.example.com/execute",
				}),
			],
		});
		expect(pyRemote.html).toContain('class="bk-code-runner"');
		expect(pyRemote.html).toContain('"web":false');

		const pyStatic = await renderLesson("# T\n\n```python run\nprint(1)\n```\n", {
			extensions: [codeRunnerExtension({ web: false })],
		});
		expect(pyStatic.html).toContain("bk-code-block");
		expect(pyStatic.html).not.toContain('class="bk-code-runner"');
	});
});
