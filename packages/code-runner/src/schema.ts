import { z } from "zod";

export interface CodeRunnerRequest {
	language: string;
	code: string;
	stdin: string;
}

export interface CodeRunnerResponse {
	stdout: string;
	stderr: string;
	exitCode: number;
}

const SECRET_HEADER_NAMES = new Set([
	"authorization",
	"proxy-authorization",
	"cookie",
	"x-api-key",
	"api-key",
	"x-auth-token",
]);

export const resultPathSchema = z.union([
	z.string().min(1),
	z.array(z.string().min(1)).min(1),
]);

export type ResultPath = z.infer<typeof resultPathSchema>;

export const codeRunnerResultMapSchema = z.strictObject({
	stdout: resultPathSchema.default("stdout"),
	stderr: resultPathSchema.default("stderr"),
	exitCode: z.string().min(1).default("exitCode"),
});

export const publicHeadersSchema = z
	.record(z.string(), z.string())
	.superRefine((headers, ctx) => {
		for (const key of Object.keys(headers)) {
			if (SECRET_HEADER_NAMES.has(key.trim().toLowerCase())) {
				ctx.addIssue({
					code: "custom",
					path: [key],
					message: `Header "${key}" cannot be set in remote.headers because runner config is embedded in public page HTML. Route authenticated requests through a server-side proxy instead.`,
				});
			}
		}
	});

export const codeRunnerRemotePresetSchema = z.literal("wandbox");

export const codeRunnerRemoteObjectSchema = z.strictObject({
	url: z.string().url(),
	headers: publicHeadersSchema.optional(),
	body: z.record(z.string(), z.unknown()).optional(),
	result: codeRunnerResultMapSchema.optional(),
});

export const codeRunnerRemoteSchema = z.union([
	codeRunnerRemotePresetSchema,
	z.string().url(),
	codeRunnerRemoteObjectSchema,
]);

export const codeRunnerSettingsSchema = z.strictObject({
	languages: z.array(z.string().min(1)).optional(),
	web: z.boolean().default(true),
	remote: codeRunnerRemoteSchema.optional(),
	defaultTimeoutMs: z.number().int().positive().max(60000).default(3000),
});

export type CodeRunnerRemotePreset = z.infer<
	typeof codeRunnerRemotePresetSchema
>;
export type CodeRunnerRemoteObject = z.infer<
	typeof codeRunnerRemoteObjectSchema
>;
export type CodeRunnerRemoteConfig = z.infer<typeof codeRunnerRemoteSchema>;
export type CodeRunnerRemoteInput = z.input<typeof codeRunnerRemoteSchema>;
export type CodeRunnerSettings = z.infer<typeof codeRunnerSettingsSchema>;
export type CodeRunnerSettingsInput = z.input<typeof codeRunnerSettingsSchema>;

export interface ResolvedCodeRunnerRemote {
	preset?: CodeRunnerRemotePreset;
	url: string;
	headers?: Record<string, string>;
	body?: Record<string, unknown>;
	result?: {
		stdout?: ResultPath;
		stderr?: ResultPath;
		exitCode?: string;
	};
}

export interface CodeRunnerClientConfig {
	web: boolean;
	languages?: string[];
	remote?: ResolvedCodeRunnerRemote;
}
