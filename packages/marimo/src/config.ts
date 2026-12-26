import { readFileSync } from "node:fs";
import { z } from "zod";

export const marimoConfigSchema = z.strictObject({
	$schema: z.string().optional(),
	label: z.string().optional(),
	caption: z.string().optional(),
	height: z.number().finite().min(60).optional(),
	code: z.boolean().optional(),
	open: z.boolean().optional(),
	editable: z.boolean().optional(),
	isolated: z.boolean().optional(),
});

export type ValidatedMarimoConfig = z.infer<typeof marimoConfigSchema>;

export interface MarimoConfigIssue {
	field: string;
	message: string;
}

export class MarimoConfigError extends Error {
	readonly code = "INVALID_MARIMO_CONFIG";
	constructor(
		readonly source: string,
		readonly issues: MarimoConfigIssue[],
	) {
		super(
			`${source}\n${issues.map((issue) => `  ${issue.field}: ${issue.message}`).join("\n")}`,
		);
		this.name = "MarimoConfigError";
	}
}

export function validateMarimoConfig(
	value: unknown,
	source = "Marimo config",
): ValidatedMarimoConfig {
	const result = marimoConfigSchema.safeParse(value);
	if (!result.success) {
		throw new MarimoConfigError(
			source,
			result.error.issues.map((issue) => ({
				field: issue.path.join(".") || "config",
				message: issue.message,
			})),
		);
	}
	return result.data;
}

export function readMarimoConfig(source: string): ValidatedMarimoConfig {
	let value: unknown;
	try {
		value = JSON.parse(readFileSync(source, "utf8"));
	} catch (error) {
		throw new MarimoConfigError(source, [
			{
				field: "config",
				message: error instanceof Error ? error.message : String(error),
			},
		]);
	}
	return validateMarimoConfig(value, source);
}

export const marimoConfigJsonSchema = z.toJSONSchema(marimoConfigSchema);
