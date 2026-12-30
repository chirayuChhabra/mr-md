import type { SchemaIssue, SchemaLike } from "../kit/types.js";

export type SchemaValidationResult<T> =
	| { success: true; data: T }
	| { success: false; issues: Array<{ path: string; message: string }> };

function normalizeIssuePath(rawPath: SchemaIssue["path"]): string {
	if (!rawPath || rawPath.length === 0) return "";
	return rawPath
		.map((segment) => {
			if (typeof segment === "object" && segment !== null && "key" in segment) {
				return String(segment.key);
			}
			return String(segment);
		})
		.join(".");
}

export function formatSchemaIssues(
	issues: ReadonlyArray<{ path: string; message: string }>,
): string {
	return issues
		.map((issue) =>
			issue.path ? `${issue.path}: ${issue.message}` : issue.message,
		)
		.join("; ");
}

/**
 * Validate arbitrary input against a Zod (v3/v4) or Standard Schema v1 object.
 */
export function validateSchema<T>(
	schema: SchemaLike<T>,
	input: unknown,
): SchemaValidationResult<T> {
	if ("safeParse" in schema && typeof schema.safeParse === "function") {
		const result = schema.safeParse(input);
		if (result.success) {
			return { success: true, data: result.data };
		}
		return {
			success: false,
			issues: result.error.issues.map((issue) => ({
				path: normalizeIssuePath(issue.path),
				message: issue.message,
			})),
		};
	}

	if (
		"~standard" in schema &&
		schema["~standard"] &&
		typeof schema["~standard"].validate === "function"
	) {
		const result = schema["~standard"].validate(input);
		if (result instanceof Promise) {
			throw new Error(
				"Async Standard Schema validators are not supported; use synchronous validation.",
			);
		}
		if (!result.issues) {
			return { success: true, data: result.value };
		}
		return {
			success: false,
			issues: result.issues.map((issue) => ({
				path: normalizeIssuePath(issue.path),
				message: issue.message,
			})),
		};
	}

	throw new Error(
		"Invalid schema: expected a Zod or Standard Schema validator",
	);
}
