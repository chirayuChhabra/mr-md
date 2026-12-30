import { defineExtension, type MrmdExtension } from "mr-md/kit";
import {
	buildRemotePayload,
	parseRemoteResponse,
	resolveRemoteConfig,
} from "./remote.js";
import { renderRunnableCodeBlock } from "./render.js";
import {
	type CodeRunnerClientConfig,
	type CodeRunnerRemoteConfig,
	type CodeRunnerRemoteObject,
	type CodeRunnerRemotePreset,
	type CodeRunnerRequest,
	type CodeRunnerResponse,
	type CodeRunnerSettings,
	type CodeRunnerSettingsInput,
	type ResolvedCodeRunnerRemote,
	type ResultPath,
	codeRunnerRemoteObjectSchema,
	codeRunnerRemotePresetSchema,
	codeRunnerRemoteSchema,
	codeRunnerResultMapSchema,
	codeRunnerSettingsSchema,
} from "./schema.js";

export type {
	CodeRunnerClientConfig,
	CodeRunnerRemoteConfig,
	CodeRunnerRemoteObject,
	CodeRunnerRemotePreset,
	CodeRunnerRequest,
	CodeRunnerResponse,
	CodeRunnerSettings,
	CodeRunnerSettingsInput,
	ResolvedCodeRunnerRemote,
	ResultPath,
};
export {
	buildRemotePayload,
	codeRunnerRemoteObjectSchema,
	codeRunnerRemotePresetSchema,
	codeRunnerRemoteSchema,
	codeRunnerResultMapSchema,
	codeRunnerSettingsSchema,
	parseRemoteResponse,
	renderRunnableCodeBlock,
	resolveRemoteConfig,
};

function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

function serializeClientConfig(
	settings: CodeRunnerSettingsInput,
	remote?: ResolvedCodeRunnerRemote,
): string {
	const clientConfig: CodeRunnerClientConfig = {
		web: settings.web ?? true,
		...(settings.languages ? { languages: settings.languages } : {}),
		...(remote ? { remote } : {}),
	};
	return escapeScriptJson(clientConfig);
}

/**
 * Create the `@mr-md/code-runner` Mr. Markdown extension.
 * Configure in `mrmd.config.json`:
 *   `"extensions": [["@mr-md/code-runner", { "remote": "wandbox" }]]`
 */
export function codeRunnerExtension(
	rawSettings: CodeRunnerSettingsInput = {},
): MrmdExtension {
	const parsed = codeRunnerSettingsSchema.parse(rawSettings ?? {});
	const resolvedRemote = resolveRemoteConfig(parsed.remote);
	const serializedConfig = serializeClientConfig(parsed, resolvedRemote);

	return defineExtension({
		name: "@mr-md/code-runner",
		permissions: ["parse", "slots", "assets", "scripts", "rawHtml"],
		styles: ["./dist/styles/runner.css"],
		clientEntry: "./dist/client.bundle.js",
		slots: {
			head: () =>
				`<script>window.__MRMD_CODE_RUNNER__=${serializedConfig};</script>`,
		},
		markdown({ trustHtml }) {
			return {
				renderer: {
					code({ text, lang }: { text: string; lang?: string }) {
						const html = renderRunnableCodeBlock(text, lang ?? "", {
							...parsed,
							hasRemote: Boolean(resolvedRemote?.url),
						});
						if (html === null) return false;
						return trustHtml(html);
					},
				},
			};
		},
	});
}

export default codeRunnerExtension;
