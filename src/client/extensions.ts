export type ClientExtensionLifecycle = {
	mount?: (
		el: HTMLElement,
		props: Record<string, unknown>,
	) => undefined | (() => void);
	unmount?: (el: HTMLElement) => void;
};

const clientExtensionRegistry = new Map<string, ClientExtensionLifecycle>();
const mountedElements = new WeakSet<HTMLElement>();
const mountedCleanups = new WeakMap<HTMLElement, () => void>();

function mountElement(
	el: HTMLElement,
	lifecycle: ClientExtensionLifecycle,
): void {
	if (mountedElements.has(el)) return;
	mountedElements.add(el);
	let props: Record<string, unknown> = {};
	const rawProps = el.getAttribute("data-mrmd-props");
	if (rawProps) {
		try {
			props = JSON.parse(rawProps) as Record<string, unknown>;
		} catch {
			props = {};
		}
	}
	try {
		const cleanup = lifecycle.mount?.(el, props);
		if (typeof cleanup === "function") {
			mountedCleanups.set(el, cleanup);
		} else if (lifecycle.unmount) {
			mountedCleanups.set(el, () => lifecycle.unmount?.(el));
		}
	} catch (error) {
		console.error("Extension mount failed:", error);
	}
}

function mountExtensionByName(
	name: string,
	lifecycle: ClientExtensionLifecycle,
	root: ParentNode = document,
): void {
	const nodes = root.querySelectorAll<HTMLElement>(
		`[data-mrmd-ext="${CSS.escape(name)}"]`,
	);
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
	const nodes = root.querySelectorAll<HTMLElement>("[data-mrmd-ext]");
	for (const el of nodes) {
		mountedElements.delete(el);
		const cleanup = mountedCleanups.get(el);
		if (!cleanup) continue;
		mountedCleanups.delete(el);
		try {
			cleanup();
		} catch {
			// Ensure one failing extension cleanup does not block others.
		}
	}
}

export function registerClientExtension(
	name: string,
	lifecycle: ClientExtensionLifecycle,
): void {
	clientExtensionRegistry.set(name, lifecycle);
	mountExtensionByName(name, lifecycle, document);
}
