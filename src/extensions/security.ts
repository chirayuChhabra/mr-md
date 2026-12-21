import DOMPurify from "isomorphic-dompurify";
import {
	EXTENSION_PERMISSIONS,
	type ExtensionPermission,
	type ExtensionSecurityMode,
	type ExtensionSecurityPolicy,
	type MrmdExtension,
	PRIVILEGED_EXTENSION_PERMISSIONS,
} from "./types.js";

const VALID_PERMISSIONS = new Set<string>(EXTENSION_PERMISSIONS);
const PRIVILEGED_PERMISSIONS = new Set<string>(
	PRIVILEGED_EXTENSION_PERMISSIONS,
);

const EXT_DOM_PURIFY_CONFIG = {
	USE_PROFILES: { html: true, mathMl: true, svg: true },
	FORBID_TAGS: ["script", "iframe", "object", "embed", "base", "meta"],
	FORBID_ATTR: ["formaction"],
	ALLOW_DATA_ATTR: true,
	ADD_TAGS: [
		"semantics",
		"annotation",
		"svg",
		"path",
		"polyline",
		"polygon",
		"rect",
		"line",
		"circle",
		"g",
		"defs",
	],
	ADD_ATTR: [
		"encoding",
		"d",
		"viewBox",
		"preserveAspectRatio",
		"fill",
		"stroke",
		"stroke-width",
		"stroke-linecap",
		"stroke-linejoin",
		"cx",
		"cy",
		"r",
		"x",
		"y",
		"x1",
		"y1",
		"x2",
		"y2",
		"width",
		"height",
		"points",
		"transform",
		"target",
		"rel",
	],
};

export function getSecurityMode(
	policy?: ExtensionSecurityPolicy,
): ExtensionSecurityMode {
	return policy?.mode ?? "restricted";
}

export function validateDeclaredPermissions(extension: MrmdExtension): void {
	if (!extension.permissions) return;
	for (const perm of extension.permissions) {
		if (!VALID_PERMISSIONS.has(perm)) {
			throw new Error(
				`Extension "${extension.name}" declares unknown permission "${String(perm)}"`,
			);
		}
	}
}

export function resolveEffectivePermissions(
	extension: MrmdExtension,
	policy?: ExtensionSecurityPolicy,
): Set<ExtensionPermission> | "all" {
	const mode = getSecurityMode(policy);
	if (mode === "trusted") return "all";

	const effective = new Set<ExtensionPermission>();
	const allowList = policy?.allow?.[extension.name.trim()] ?? [];

	if (mode === "restricted") {
		for (const perm of extension.permissions ?? []) {
			if (!PRIVILEGED_PERMISSIONS.has(perm)) {
				effective.add(perm);
			}
		}
	}
	// Explicit config allow-lists grant both standard and privileged capabilities.
	// In "strict", config allow-lists are the sole source of truth (deny-by-default).
	for (const perm of allowList) {
		effective.add(perm);
	}

	if (policy?.allowRawHtml === false) {
		effective.delete("rawHtml");
	}
	return effective;
}

export function hasPermission(
	extension: MrmdExtension,
	permission: ExtensionPermission,
	policy?: ExtensionSecurityPolicy,
	builtin = false,
): boolean {
	if (builtin) return true;
	const mode = getSecurityMode(policy);
	if (mode === "trusted") {
		if (permission === "rawHtml" && policy?.allowRawHtml === false) {
			return false;
		}
		return true;
	}
	const effective = resolveEffectivePermissions(extension, policy);
	if (effective === "all") return true;
	return effective.has(permission);
}

export function assertPermission(
	extension: MrmdExtension,
	permission: ExtensionPermission,
	hook: string,
	policy?: ExtensionSecurityPolicy,
	builtin = false,
): void {
	if (hasPermission(extension, permission, policy, builtin)) return;
	const mode = getSecurityMode(policy);
	const hint =
		mode === "restricted" && PRIVILEGED_PERMISSIONS.has(permission)
			? ` Add it to extensionSecurity.allow["${extension.name}"] or set extensionSecurity.mode to "trusted".`
			: ` Declare "${permission}" in permissions, add it to extensionSecurity.allow["${extension.name}"], or set extensionSecurity.mode to "trusted".`;
	throw new Error(
		`Extension "${extension.name}" denied permission "${permission}" for ${hook} (security mode: ${mode}).${hint}`,
	);
}

export function shouldSanitizeExtensionHtml(
	extension: MrmdExtension,
	policy?: ExtensionSecurityPolicy,
	builtin = false,
): boolean {
	if (builtin) return false;
	return !hasPermission(extension, "rawHtml", policy, false);
}

export function sanitizeExtensionHtml(html: string): string {
	return DOMPurify.sanitize(html, EXT_DOM_PURIFY_CONFIG);
}

export function sanitizeExtensionHeadHtml(html: string): string {
	// FORCE_BODY prevents DOMPurify from dropping leading <style>/<link> nodes in fragment mode.
	return DOMPurify.sanitize(html, {
		...EXT_DOM_PURIFY_CONFIG,
		FORCE_BODY: true,
		ADD_TAGS: [...EXT_DOM_PURIFY_CONFIG.ADD_TAGS, "style", "link"],
		ADD_ATTR: [
			...EXT_DOM_PURIFY_CONFIG.ADD_ATTR,
			"href",
			"media",
			"type",
			"as",
		],
		FORBID_TAGS: ["script", "iframe", "object", "embed", "base", "meta"],
	});
}

export function normalizeExtensionRoutePrefix(prefix: string): string {
	if (!prefix || typeof prefix !== "string") {
		throw new Error("Extension server route prefix must be a non-empty string");
	}
	for (let i = 0; i < prefix.length; i++) {
		const code = prefix.charCodeAt(i);
		const ch = prefix[i];
		if (
			code <= 0x1f ||
			code === 0x7f ||
			ch === "\\" ||
			ch === "?" ||
			ch === "#"
		) {
			throw new Error(
				`Extension server route prefix contains invalid characters: "${prefix}"`,
			);
		}
	}
	const withSlash = prefix.startsWith("/") ? prefix : `/${prefix}`;
	if (withSlash.split("/").some((seg) => seg === "..")) {
		throw new Error(
			`Extension server route prefix cannot contain path traversal: "${prefix}"`,
		);
	}
	const normalized =
		withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
	if (normalized === "/") {
		throw new Error(
			'Extension server route prefix cannot be "/" (use a scoped prefix such as "/_ext/my-ext")',
		);
	}
	return normalized;
}
