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

/**
 * First-party `@mr-md/*` packages shipped from this workspace that may register
 * as external extensions and use their declared permissions in `restricted` mode.
 */
export const OFFICIAL_EXTENSION_NAMES = new Set<string>([
	"@mr-md/code-runner",
	"@mr-md/marimo",
	"@mr-md/quiz",
	"@mr-md/simulations",
]);

export const FORBIDDEN_MRMD_RUNTIME_ATTRS = [
	"data-mrmd-island-entry",
	"data-mrmd-island",
	"data-mrmd-hydrate",
	"data-mrmd-phone-view",
	"data-mrmd-ext-action",
	"data-mrmd-action-id",
	"data-mrmd-sync",
	"data-mrmd-block-id",
] as const;

const EXT_DOM_PURIFY_CONFIG = {
	USE_PROFILES: { html: true, mathMl: true, svg: true },
	FORBID_TAGS: [
		"script",
		"style",
		"link",
		"template",
		"iframe",
		"object",
		"embed",
		"base",
		"meta",
	],
	FORBID_ATTR: [
		"formaction",
		"data-mrmd-trusted",
		...FORBIDDEN_MRMD_RUNTIME_ATTRS,
	],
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

/**
 * Derive capabilities automatically from the hooks an extension defines, merged
 * with any explicitly declared `permissions` (such as `"rawHtml"`).
 */
export function deriveExtensionPermissions(
	extension: MrmdExtension,
): ExtensionPermission[] {
	const derived = new Set<ExtensionPermission>(extension.permissions ?? []);
	if (extension.beforeParse || extension.markdown) derived.add("parse");
	if (extension.blocks && Object.keys(extension.blocks).length > 0) {
		derived.add("blocks");
		for (const handler of Object.values(extension.blocks)) {
			if (
				handler &&
				typeof handler === "object" &&
				"island" in handler &&
				handler.island?.entry
			) {
				derived.add("scripts");
			}
		}
	}
	if (extension.transformLesson || extension.transformChapter) {
		derived.add("ast");
	}
	if (
		(extension.slots && Object.keys(extension.slots).length > 0) ||
		extension.activityBar
	) {
		derived.add("slots");
	}
	if (extension.layout || extension.chapterLayout) derived.add("layout");
	if (extension.transformHtml) derived.add("html");
	if (extension.styles && extension.styles.length > 0) derived.add("assets");
	if (extension.clientEntry) derived.add("scripts");
	if (extension.buildEnd) derived.add("build");
	if (extension.configureServer) derived.add("server");
	return Array.from(derived);
}

export function getSecurityMode(
	policy?: ExtensionSecurityPolicy,
): ExtensionSecurityMode {
	return policy?.mode ?? "trusted";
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
	official = false,
): Set<ExtensionPermission> | "all" {
	const explicitMode = policy?.mode;
	const mode = getSecurityMode(policy);
	const name = extension.name.trim();
	const allowList =
		policy?.allow && Object.hasOwn(policy.allow, name)
			? (policy.allow[name] ?? [])
			: [];

	if (mode === "trusted") {
		if (explicitMode === "trusted") {
			if (policy?.allowRawHtml === false) {
				const safeSet = new Set<ExtensionPermission>(EXTENSION_PERMISSIONS);
				safeSet.delete("rawHtml");
				safeSet.delete("html");
				safeSet.delete("layout");
				return safeSet;
			}
			return "all";
		}
		// Default trusted mode: hooks work out of the box; HTML stays sanitized
		// unless the extension explicitly opts into `"rawHtml"` (or allow-listed).
		const effective = new Set<ExtensionPermission>(
			EXTENSION_PERMISSIONS.filter((p) => p !== "rawHtml"),
		);
		const declaredRaw = extension.permissions?.includes("rawHtml") ?? false;
		if (policy?.allowRawHtml === false) {
			effective.delete("rawHtml");
			effective.delete("html");
			effective.delete("layout");
		} else if (declaredRaw || allowList.includes("rawHtml")) {
			effective.add("rawHtml");
		}
		return effective;
	}

	const effective = new Set<ExtensionPermission>();
	if (mode === "restricted") {
		const isOfficial = official && OFFICIAL_EXTENSION_NAMES.has(name);
		const sourcePerms = extension.permissions
			? extension.permissions
			: deriveExtensionPermissions(extension);
		for (const perm of sourcePerms) {
			if (isOfficial || !PRIVILEGED_PERMISSIONS.has(perm)) {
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
		effective.delete("html");
		effective.delete("layout");
	}
	return effective;
}

export function hasPermission(
	extension: MrmdExtension,
	permission: ExtensionPermission,
	policy?: ExtensionSecurityPolicy,
	builtin = false,
	official = false,
): boolean {
	if (builtin) return true;
	const effective = resolveEffectivePermissions(extension, policy, official);
	if (effective === "all") return true;
	return effective.has(permission);
}

export function assertPermission(
	extension: MrmdExtension,
	permission: ExtensionPermission,
	hook: string,
	policy?: ExtensionSecurityPolicy,
	builtin = false,
	official = false,
): void {
	if (hasPermission(extension, permission, policy, builtin, official)) return;
	const mode = getSecurityMode(policy);
	let hint: string;
	if (
		policy?.allowRawHtml === false &&
		["rawHtml", "html", "layout"].includes(permission)
	) {
		hint =
			" Set extensionSecurity.allowRawHtml to true (or omit it) to allow raw HTML/layout hooks.";
	} else if (mode === "strict") {
		hint = ` Add "${permission}" to extensionSecurity.allow["${extension.name}"] or change extensionSecurity.mode.`;
	} else if (permission === "rawHtml" && !policy?.mode) {
		hint = ` Declare "rawHtml" in permissions or add it to extensionSecurity.allow["${extension.name}"].`;
	} else if (mode === "restricted" && PRIVILEGED_PERMISSIONS.has(permission)) {
		hint = ` Add it to extensionSecurity.allow["${extension.name}"] or set extensionSecurity.mode to "trusted".`;
	} else {
		hint = ` Declare "${permission}" in permissions, add it to extensionSecurity.allow["${extension.name}"], or set extensionSecurity.mode to "trusted".`;
	}
	throw new Error(
		`Extension "${extension.name}" denied permission "${permission}" for ${hook} (security mode: ${mode}).${hint}`,
	);
}

export function shouldSanitizeExtensionHtml(
	extension: MrmdExtension,
	policy?: ExtensionSecurityPolicy,
	builtin = false,
	official = false,
): boolean {
	if (builtin) return false;
	return !hasPermission(extension, "rawHtml", policy, false, official);
}

export function sanitizeExtensionHtml(html: string): string {
	return DOMPurify.sanitize(html, EXT_DOM_PURIFY_CONFIG);
}

export function sanitizeExtensionHeadHtml(html: string): string {
	// Without rawHtml permission, disallow <style>/<link>/<template> to prevent CSS exfiltration or breakout.
	return DOMPurify.sanitize(html, {
		...EXT_DOM_PURIFY_CONFIG,
		FORBID_TAGS: [
			"script",
			"style",
			"link",
			"template",
			"iframe",
			"object",
			"embed",
			"base",
			"meta",
		],
	});
}

const EXT_ICON_DOM_PURIFY_CONFIG = {
	USE_PROFILES: { svg: true },
	FORBID_TAGS: [
		"script",
		"style",
		"foreignObject",
		"iframe",
		"object",
		"embed",
		"base",
		"meta",
		"a",
	],
	FORBID_ATTR: ["formaction", "style", ...FORBIDDEN_MRMD_RUNTIME_ATTRS],
	ADD_TAGS: [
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
	],
};

function escapeIconText(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

/**
 * Sanitize an extension activity-bar icon for safe insertion inside a native button.
 * Inline SVG is always sanitized with DOMPurify; plain text/emoji is HTML-escaped.
 */
export function sanitizeExtensionIcon(
	icon: string,
	fallbackLabel = "",
): string {
	const trimmed = typeof icon === "string" ? icon.trim() : "";
	if (trimmed.includes("<")) {
		const sanitized = DOMPurify.sanitize(
			trimmed,
			EXT_ICON_DOM_PURIFY_CONFIG,
		).trim();
		if (sanitized) return sanitized;
	} else if (trimmed) {
		return escapeIconText(trimmed);
	}
	const fallback = fallbackLabel.trim().charAt(0).toUpperCase();
	return escapeIconText(fallback || "•");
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
	if (withSlash.includes("//")) {
		throw new Error(
			`Extension server route prefix cannot contain empty path segments: "${prefix}"`,
		);
	}
	if (withSlash.split("/").some((seg) => seg === ".." || seg === ".")) {
		throw new Error(
			`Extension server route prefix cannot contain path traversal: "${prefix}"`,
		);
	}
	const normalized =
		withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
	if (!normalized || normalized === "/") {
		throw new Error(
			'Extension server route prefix cannot be "/" (use a scoped prefix such as "/_ext/my-ext")',
		);
	}
	return normalized;
}
