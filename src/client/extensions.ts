import type {
	ClientExtensionActionContext,
	ClientExtensionLifecycle,
} from "../kit/client-types.js";
import type { IslandHydrateStrategy } from "../kit/types.js";

export type {
	ClientExtensionActionContext,
	ClientExtensionLifecycle,
	IslandHydrateStrategy,
};

const clientExtensionRegistry = new Map<string, ClientExtensionLifecycle>();
const islandLifecycleRegistry = new Map<string, ClientExtensionLifecycle>();
const mountedElements = new WeakSet<HTMLElement>();
const mountedCleanups = new WeakMap<HTMLElement, () => void>();
const pendingHydrations = new WeakMap<HTMLElement, () => void>();
const loadedIslandEntries = new Map<
	string,
	Promise<ClientExtensionLifecycle | undefined>
>();
let extensionBarWired = false;
let coreRuntimeReady = false;
let activeActionButton: HTMLButtonElement | null = null;

const UNSAFE_PROP_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_PROP_DEPTH = 32;

export function markClientRuntimeReady(): void {
	coreRuntimeReady = true;
}

export function getActiveExtensionBarButton(): HTMLButtonElement | null {
	return activeActionButton;
}

function islandKey(extName: string, islandName: string): string {
	return `${extName}\0${islandName}`;
}

function sanitizePropValue(value: unknown, depth: number): unknown {
	if (depth > MAX_PROP_DEPTH || value === null || typeof value !== "object") {
		return value;
	}
	if (Array.isArray(value)) {
		return value.map((item) => sanitizePropValue(item, depth + 1));
	}
	const safe: Record<string, unknown> = Object.create(null);
	for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
		if (!UNSAFE_PROP_KEYS.has(key)) {
			safe[key] = sanitizePropValue(entry, depth + 1);
		}
	}
	return safe;
}

function sanitizeParsedProps(
	raw: Record<string, unknown>,
): Record<string, unknown> {
	return sanitizePropValue(raw, 0) as Record<string, unknown>;
}

export function isAllowedIslandEntryUrl(href: string): URL | null {
	try {
		if (!href || /\\|%2e|%2f|%5c/i.test(href)) {
			return null;
		}
		const resolved = new URL(href, document.baseURI);
		if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
			return null;
		}
		if (resolved.origin !== location.origin) {
			return null;
		}
		if (resolved.search || resolved.hash) {
			return null;
		}
		const extPrefix = new URL("assets/ext/", document.baseURI).pathname;
		if (!resolved.pathname.startsWith(extPrefix)) {
			return null;
		}
		const tail = resolved.pathname.slice(extPrefix.length);
		if (!tail || !/\.m?js$/i.test(tail)) {
			return null;
		}
		const segments = tail.split("/");
		for (const segment of segments) {
			let decoded: string;
			try {
				decoded = decodeURIComponent(segment);
			} catch {
				return null;
			}
			if (
				!decoded ||
				decoded === "." ||
				decoded === ".." ||
				decoded.includes("/") ||
				decoded.includes("\\")
			) {
				return null;
			}
		}
		return resolved;
	} catch {
		return null;
	}
}

function unwrapIslandModule(
	mod: unknown,
): ClientExtensionLifecycle | undefined {
	if (!mod || typeof mod !== "object") return undefined;
	const candidate = (mod as { default?: unknown }).default;
	if (typeof candidate === "function") {
		return {
			mount: candidate as ClientExtensionLifecycle["mount"],
		};
	}
	if (
		candidate &&
		typeof candidate === "object" &&
		("mount" in candidate || "unmount" in candidate)
	) {
		return candidate as ClientExtensionLifecycle;
	}
	if (
		"mount" in mod &&
		typeof (mod as { mount?: unknown }).mount === "function"
	) {
		return mod as ClientExtensionLifecycle;
	}
	return undefined;
}

function loadIslandEntry(
	href: string,
	extName: string,
	islandName: string | null,
): Promise<ClientExtensionLifecycle | undefined> {
	const resolved = isAllowedIslandEntryUrl(href);
	if (!resolved) {
		console.error(`Blocked untrusted island entry URL: "${href}"`);
		return Promise.resolve(undefined);
	}
	const cacheKey = `${resolved.href}\0${extName}\0${islandName ?? ""}`;
	let pending = loadedIslandEntries.get(cacheKey);
	if (!pending) {
		pending = import(/* @vite-ignore */ resolved.href)
			.then((mod) => {
				const directLifecycle = unwrapIslandModule(mod);
				if (directLifecycle && islandName) {
					islandLifecycleRegistry.set(
						islandKey(extName, islandName),
						directLifecycle,
					);
					return directLifecycle;
				}
				return islandName
					? (islandLifecycleRegistry.get(islandKey(extName, islandName)) ??
							clientExtensionRegistry.get(extName))
					: clientExtensionRegistry.get(extName);
			})
			.catch((error) => {
				loadedIslandEntries.delete(cacheKey);
				console.error(`Failed to load island entry "${href}":`, error);
				return undefined;
			});
		loadedIslandEntries.set(cacheKey, pending);
	}
	return pending;
}

function cancelPendingHydration(el: HTMLElement): void {
	const cancel = pendingHydrations.get(el);
	if (!cancel) return;
	pendingHydrations.delete(el);
	try {
		cancel();
	} catch {}
}

function mountElementNow(
	el: HTMLElement,
	lifecycle: ClientExtensionLifecycle,
): void {
	cancelPendingHydration(el);
	if (mountedElements.has(el)) return;
	mountedElements.add(el);
	el.setAttribute("data-mrmd-hydrated", "true");
	let props: Record<string, unknown> = Object.create(null);
	const rawProps = el.getAttribute("data-mrmd-props");
	if (rawProps) {
		try {
			const parsed: unknown = JSON.parse(rawProps);
			if (
				parsed !== null &&
				typeof parsed === "object" &&
				!Array.isArray(parsed)
			) {
				props = sanitizeParsedProps(parsed as Record<string, unknown>);
			} else {
				console.warn("Expected data-mrmd-props JSON to be an object");
			}
		} catch (error) {
			console.warn("Invalid data-mrmd-props JSON:", error);
			props = Object.create(null);
		}
	}
	try {
		const cleanup = lifecycle.mount?.(el, props);
		if (typeof cleanup === "function" && lifecycle.unmount) {
			const unmountFn = lifecycle.unmount.bind(lifecycle);
			mountedCleanups.set(el, () => {
				try {
					cleanup();
				} catch (error) {
					console.error("Extension cleanup failed:", error);
				}
				unmountFn(el);
			});
		} else if (typeof cleanup === "function") {
			mountedCleanups.set(el, cleanup);
		} else if (lifecycle.unmount) {
			mountedCleanups.set(el, () => lifecycle.unmount?.(el));
		}
	} catch (error) {
		console.error("Extension mount failed:", error);
	}
}

function triggerElementHydration(el: HTMLElement, extName: string): void {
	cancelPendingHydration(el);
	if (mountedElements.has(el)) return;
	const islandName = el.getAttribute("data-mrmd-island");
	const entryHref = el.getAttribute("data-mrmd-island-entry");

	// Per-island entries take precedence and never collide with extension-level clientEntry.
	if (entryHref) {
		const existingIsland = islandName
			? islandLifecycleRegistry.get(islandKey(extName, islandName))
			: undefined;
		if (existingIsland) {
			mountElementNow(el, existingIsland);
			return;
		}
		void loadIslandEntry(entryHref, extName, islandName).then((lifecycle) => {
			if (!el.isConnected || mountedElements.has(el) || !lifecycle) return;
			mountElementNow(el, lifecycle);
		});
		return;
	}

	const islandLifecycle = islandName
		? islandLifecycleRegistry.get(islandKey(extName, islandName))
		: undefined;
	const lifecycle = islandLifecycle ?? clientExtensionRegistry.get(extName);
	if (lifecycle) {
		mountElementNow(el, lifecycle);
	}
}

function scheduleElementHydration(el: HTMLElement, extName: string): void {
	if (mountedElements.has(el) || pendingHydrations.has(el)) return;
	const strategy = (el.getAttribute("data-mrmd-hydrate") ||
		"load") as IslandHydrateStrategy;

	if (strategy === "load") {
		triggerElementHydration(el, extName);
		return;
	}

	if (strategy === "idle") {
		const win = window as Window & {
			requestIdleCallback?: (
				cb: () => void,
				opts?: { timeout: number },
			) => number;
			cancelIdleCallback?: (id: number) => void;
		};
		if (typeof win.requestIdleCallback === "function") {
			const id = win.requestIdleCallback(
				() => {
					pendingHydrations.delete(el);
					if (el.isConnected) triggerElementHydration(el, extName);
				},
				{ timeout: 1500 },
			);
			pendingHydrations.set(el, () => win.cancelIdleCallback?.(id));
		} else {
			const timer = setTimeout(() => {
				pendingHydrations.delete(el);
				if (el.isConnected) triggerElementHydration(el, extName);
			}, 120);
			pendingHydrations.set(el, () => clearTimeout(timer));
		}
		return;
	}

	if (strategy === "visible") {
		if (typeof IntersectionObserver !== "function") {
			triggerElementHydration(el, extName);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) {
						observer.disconnect();
						pendingHydrations.delete(el);
						triggerElementHydration(el, extName);
						return;
					}
				}
			},
			{ rootMargin: "200px 0px" },
		);
		observer.observe(el);
		pendingHydrations.set(el, () => observer.disconnect());
		return;
	}

	if (strategy === "interaction") {
		const events = ["pointerdown", "focusin", "keydown", "click"] as const;
		const onInteract = () => {
			cleanup();
			triggerElementHydration(el, extName);
		};
		const cleanup = () => {
			for (const evt of events) {
				el.removeEventListener(evt, onInteract, true);
			}
			pendingHydrations.delete(el);
		};
		for (const evt of events) {
			el.addEventListener(evt, onInteract, { capture: true, once: true });
		}
		pendingHydrations.set(el, cleanup);
		return;
	}

	triggerElementHydration(el, extName);
}

function unmountElement(el: HTMLElement): void {
	cancelPendingHydration(el);
	mountedElements.delete(el);
	el.removeAttribute("data-mrmd-hydrated");
	const cleanup = mountedCleanups.get(el);
	if (!cleanup) return;
	mountedCleanups.delete(el);
	try {
		cleanup();
	} catch (error) {
		// Ensure one failing extension cleanup does not block others.
		console.error("Extension cleanup failed:", error);
	}
}

function mountExtensionByName(name: string, root: ParentNode = document): void {
	const selector = `[data-mrmd-ext="${CSS.escape(name)}"]`;
	if (root instanceof HTMLElement && root.matches(selector)) {
		scheduleElementHydration(root, name);
	}
	const nodes = root.querySelectorAll<HTMLElement>(selector);
	for (const el of nodes) {
		scheduleElementHydration(el, name);
	}
}

function mountIslandByName(
	extName: string,
	islandName: string,
	root: ParentNode = document,
): void {
	const selector = `[data-mrmd-ext="${CSS.escape(extName)}"][data-mrmd-island="${CSS.escape(islandName)}"]`;
	if (root instanceof HTMLElement && root.matches(selector)) {
		scheduleElementHydration(root, extName);
	}
	for (const el of root.querySelectorAll<HTMLElement>(selector)) {
		scheduleElementHydration(el, extName);
	}
}

/**
 * Register a standalone/inlined island module so `data-mrmd-island` blocks
 * hydrate cleanly without an external `data-mrmd-island-entry` URL.
 */
export function registerClientIsland(
	extName: string,
	islandName: string,
	mod: unknown,
): void {
	const lifecycle = unwrapIslandModule(mod);
	if (!lifecycle) return;
	islandLifecycleRegistry.set(islandKey(extName, islandName), lifecycle);
	if (coreRuntimeReady || document.readyState === "complete") {
		mountIslandByName(extName, islandName, document);
	}
}

export function mountClientExtensions(root: ParentNode = document): void {
	for (const name of clientExtensionRegistry.keys()) {
		mountExtensionByName(name, root);
	}
	const islandSelector = "[data-mrmd-ext][data-mrmd-island-entry]";
	if (root instanceof HTMLElement && root.matches(islandSelector)) {
		const extName = root.getAttribute("data-mrmd-ext");
		if (extName) scheduleElementHydration(root, extName);
	}
	for (const el of root.querySelectorAll<HTMLElement>(islandSelector)) {
		const extName = el.getAttribute("data-mrmd-ext");
		if (extName) scheduleElementHydration(el, extName);
	}
	// Mount inline/standalone registered islands that do not carry an external entry URL.
	if (islandLifecycleRegistry.size > 0) {
		const inlineIslandSelector =
			"[data-mrmd-ext][data-mrmd-island]:not([data-mrmd-island-entry])";
		if (root instanceof HTMLElement && root.matches(inlineIslandSelector)) {
			const extName = root.getAttribute("data-mrmd-ext");
			const islandName = root.getAttribute("data-mrmd-island");
			if (
				extName &&
				islandName &&
				islandLifecycleRegistry.has(islandKey(extName, islandName))
			) {
				scheduleElementHydration(root, extName);
			}
		}
		for (const el of root.querySelectorAll<HTMLElement>(inlineIslandSelector)) {
			const extName = el.getAttribute("data-mrmd-ext");
			const islandName = el.getAttribute("data-mrmd-island");
			if (
				extName &&
				islandName &&
				islandLifecycleRegistry.has(islandKey(extName, islandName))
			) {
				scheduleElementHydration(el, extName);
			}
		}
	}
}

export function unmountClientExtensions(root: ParentNode = document): void {
	if (root instanceof HTMLElement && root.hasAttribute("data-mrmd-ext")) {
		unmountElement(root);
	}
	const nodes = root.querySelectorAll<HTMLElement>("[data-mrmd-ext]");
	for (const el of nodes) {
		unmountElement(el);
	}
}

export async function runBeforeSwapExtensions(
	nextDocument: Document,
	reason: "navigation" | "reload",
): Promise<void> {
	for (const lifecycle of clientExtensionRegistry.values()) {
		if (!lifecycle.beforeSwap) continue;
		try {
			await lifecycle.beforeSwap(nextDocument, reason);
		} catch (error) {
			console.error("Extension beforeSwap failed:", error);
		}
	}
}

export function tryPatchDocumentExtensions(
	targetMain: HTMLElement,
	sourceMain: HTMLElement,
	nextDocument: Document,
): boolean {
	for (const lifecycle of clientExtensionRegistry.values()) {
		if (!lifecycle.patchDocument) continue;
		try {
			if (lifecycle.patchDocument(targetMain, sourceMain, nextDocument)) {
				return true;
			}
		} catch (error) {
			console.error("Extension patchDocument failed:", error);
		}
	}
	return false;
}

export function registerClientExtension(
	name: string,
	lifecycle: ClientExtensionLifecycle,
): void {
	if (clientExtensionRegistry.has(name)) {
		const selector = `[data-mrmd-ext="${CSS.escape(name)}"]:not([data-mrmd-island-entry])`;
		for (const el of document.querySelectorAll<HTMLElement>(selector)) {
			unmountElement(el);
		}
	}
	clientExtensionRegistry.set(name, lifecycle);
	// Defer mounting until DOMContentLoaded / core initialization so page settings
	// and theme tokens are applied before extension mount() executes.
	if (coreRuntimeReady || document.readyState === "complete") {
		mountExtensionByName(name, document);
	}
}

function setExtensionBarButtonActive(
	btn: HTMLButtonElement,
	active: boolean,
): void {
	const value = active ? "true" : "false";
	btn.setAttribute("aria-pressed", value);
	btn.setAttribute("data-active", value);
}

/**
 * Sync an activity bar button's active state from outside `onActivate`
 * (for example, keyboard shortcuts or closing a drawer/modal).
 * Returns `true` if a matching button was found and updated.
 */
export function setExtensionActivityActive(
	extensionName: string,
	id: string,
	active: boolean,
): boolean {
	const selector = `.bk-ext-bar-btn[data-mrmd-ext-action="${CSS.escape(extensionName)}"][data-mrmd-action-id="${CSS.escape(id)}"]`;
	const btn = document.querySelector<HTMLButtonElement>(selector);
	if (!btn) return false;
	setExtensionBarButtonActive(btn, Boolean(active));
	return true;
}

export function wireExtensionBar(): void {
	if (extensionBarWired) return;
	extensionBarWired = true;
	document.addEventListener("click", (event) => {
		const target = event.target;
		if (!(target instanceof Element)) return;
		const btn = target.closest<HTMLButtonElement>(
			".bk-ext-bar-btn[data-mrmd-ext-action]",
		);
		if (!btn) return;
		const extName = btn.getAttribute("data-mrmd-ext-action");
		if (!extName) return;
		const id = btn.getAttribute("data-mrmd-action-id") ?? "";
		const prevActive = btn.getAttribute("aria-pressed") === "true";
		const nextActive = !prevActive;
		setExtensionBarButtonActive(btn, nextActive);
		const lifecycle = clientExtensionRegistry.get(extName);
		activeActionButton = btn;
		try {
			lifecycle?.onActivate?.({
				id,
				button: btn,
				active: nextActive,
				setActive: (active) =>
					setExtensionBarButtonActive(btn, Boolean(active)),
			});
		} catch (error) {
			setExtensionBarButtonActive(btn, prevActive);
			console.error("Extension activation failed:", error);
		} finally {
			activeActionButton = null;
		}
		btn.dispatchEvent(
			new CustomEvent("mrmd:extension-activate", {
				bubbles: true,
				detail: {
					extension: extName,
					id,
					active: btn.getAttribute("aria-pressed") === "true",
				},
			}),
		);
	});
}
