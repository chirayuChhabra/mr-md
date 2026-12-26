import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml } from "./highlighter.js";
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

const distDir = path.dirname(fileURLToPath(import.meta.url));
let cachedCss: string | undefined;
let cachedJs: string | undefined;

function getClientAssets(): { css: string; js: string } {
	if (cachedCss === undefined) {
		const cssPath = path.join(distDir, "styles", "runner.css");
		cachedCss = existsSync(cssPath) ? readFileSync(cssPath, "utf8") : "";
	}
	if (cachedJs === undefined) {
		const jsPath = path.join(distDir, "client.bundle.js");
		cachedJs = existsSync(jsPath) ? readFileSync(jsPath, "utf8") : "";
	}
	return { css: cachedCss, js: cachedJs };
}

function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

function buildClientScript(
	settings: CodeRunnerSettingsInput,
	remote?: ResolvedCodeRunnerRemote,
): string {
	const { js } = getClientAssets();
	const clientConfig: CodeRunnerClientConfig = {
		web: settings.web ?? true,
		...(settings.languages ? { languages: settings.languages } : {}),
		...(remote ? { remote } : {}),
	};
	return `window.__MRMD_CODE_RUNNER__=${escapeScriptJson(clientConfig)};\n${js}`;
}

export interface CodeEngineContext {
	code: string;
	language: string;
	settings?: Readonly<Record<string, unknown>>;
	renderDefault?: () => string;
}

export function createCodeRunner(
	defaultSettings: CodeRunnerSettingsInput = {},
) {
	return {
		schema: codeRunnerSettingsSchema,
		spaCompatible: true,
		assets(settings?: Readonly<Record<string, unknown>>) {
			const merged: CodeRunnerSettingsInput = {
				...defaultSettings,
				...(settings as CodeRunnerSettingsInput | undefined),
			};
			const resolvedRemote = resolveRemoteConfig(merged.remote);
			const { css } = getClientAssets();
			return {
				css,
				js: buildClientScript(merged, resolvedRemote),
			};
		},
		render(context: CodeEngineContext) {
			const merged: CodeRunnerSettingsInput = {
				...defaultSettings,
				...(context.settings as CodeRunnerSettingsInput | undefined),
			};
			const resolvedRemote = resolveRemoteConfig(merged.remote);
			const html = renderRunnableCodeBlock(context.code, context.language, {
				...merged,
				hasRemote: Boolean(resolvedRemote?.url),
			});
			if (html === null) {
				return {
					html: context.renderDefault
						? context.renderDefault()
						: `<pre><code>${escapeHtml(context.code)}</code></pre>`,
				};
			}
			const { css } = getClientAssets();
			return {
				html,
				css,
				js: buildClientScript(merged, resolvedRemote),
			};
		},
	};
}

export interface CodeRunnerExtension {
	readonly name: string;
	readonly apiVersion: 1;
	readonly permissions: readonly (
		| "parse"
		| "slots"
		| "assets"
		| "scripts"
		| "rawHtml"
	)[];
	styles: string[];
	clientEntry: string;
	slots: {
		head: () => string;
	};
	markdown: (ctx: { trustHtml: (html: string) => string }) => {
		renderer: {
			code: (token: { text: string; lang?: string }) => string | false;
		};
	};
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
 * Configure in `mrmd.config.json` under `extensions`:
 *   `"extensions": [["@mr-md/code-runner", { "remote": "wandbox" }]]`
 */
export function codeRunnerExtension(
	rawSettings: CodeRunnerSettingsInput = {},
): CodeRunnerExtension {
	const parsed = codeRunnerSettingsSchema.parse(rawSettings ?? {});
	const resolvedRemote = resolveRemoteConfig(parsed.remote);
	const serializedConfig = serializeClientConfig(parsed, resolvedRemote);

	return {
		name: "@mr-md/code-runner",
		apiVersion: 1,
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
	};
}

export default codeRunnerExtension;
