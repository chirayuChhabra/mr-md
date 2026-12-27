export type ClientExtensionActionContext = {
	id: string;
	button: HTMLButtonElement;
	active: boolean;
	setActive: (active: boolean) => void;
};

export type ClientExtensionLifecycle = {
	mount?: (
		el: HTMLElement,
		props: Record<string, unknown>,
	) => undefined | (() => void);
	unmount?: (el: HTMLElement) => void;
	onActivate?: (ctx: ClientExtensionActionContext) => void;
	beforeSwap?: (
		nextDocument: Document,
		reason: "navigation" | "reload",
	) => void | Promise<void>;
	patchDocument?: (
		targetMain: HTMLElement,
		sourceMain: HTMLElement,
		nextDocument: Document,
	) => boolean;
};

export type MrMarkdownHistoryApi = {
	openTransient: (view: {
		kind: string;
		close: (reason: "back" | "navigation") => void;
	}) => void;
	dismissTransient: (kind: string) => void;
	forgetTransient: (kind: string) => void;
};

export type MrMarkdownClientApi = {
	registerExtension: (
		name: string,
		lifecycle: ClientExtensionLifecycle,
	) => void;
	mountExtensions: (root?: ParentNode) => void;
	unmountExtensions: (root?: ParentNode) => void;
	setActivityActive: (
		extensionName: string,
		id: string,
		active: boolean,
	) => boolean;
	history?: MrMarkdownHistoryApi;
};

const clientExtensionRegistry = new Map<string, ClientExtensionLifecycle>();
const mountedElements = new WeakSet<HTMLElement>();
const mountedCleanups = new WeakMap<HTMLElement, () => void>();
let extensionBarWired = false;

const UNSAFE_PROP_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeParsedProps(
	raw: Record<string, unknown>,
): Record<string, unknown> {
	const safe: Record<string, unknown> = Object.create(null);
	for (const [key, value] of Object.entries(raw)) {
		if (!UNSAFE_PROP_KEYS.has(key)) {
			safe[key] = value;
		}
	}
	return safe;
}

function mountElement(
	el: HTMLElement,
	lifecycle: ClientExtensionLifecycle,
): void {
	if (mountedElements.has(el)) return;
	mountedElements.add(el);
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

function unmountElement(el: HTMLElement): void {
	mountedElements.delete(el);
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

function mountExtensionByName(
	name: string,
	lifecycle: ClientExtensionLifecycle,
	root: ParentNode = document,
): void {
	const selector = `[data-mrmd-ext="${CSS.escape(name)}"]`;
	if (root instanceof HTMLElement && root.matches(selector)) {
		mountElement(root, lifecycle);
	}
	const nodes = root.querySelectorAll<HTMLElement>(selector);
	for (const el of nodes) {
		mountElement(el, lifecycle);
	}
}

export function mountClientExtensions(root: ParentNode = document): void {
	for (const [name, lifecycle] of clientExtensionRegistry.entries()) {
		mountExtensionByName(name, lifecycle, root);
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
		const selector = `[data-mrmd-ext="${CSS.escape(name)}"]`;
		for (const el of document.querySelectorAll<HTMLElement>(selector)) {
			unmountElement(el);
		}
	}
	clientExtensionRegistry.set(name, lifecycle);
	mountExtensionByName(name, lifecycle, document);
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
