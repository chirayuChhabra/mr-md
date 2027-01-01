import type {
	ClientExtensionLifecycle,
	MrmdBlockState,
	MrmdClientSdk,
	MrmdHistoryApi,
	MrmdPageInfo,
	MrmdPanelHandle,
	MrmdStateStorage,
	MrmdTransientView,
} from "./client-types.js";

export type {
	ClientExtensionActionContext,
	ClientExtensionLifecycle,
	MrmdBlockState,
	MrmdClientSdk,
	MrmdCommandOptions,
	MrmdEventMap,
	MrmdHistoryApi,
	MrmdPageInfo,
	MrmdPanelHandle,
	MrmdPanelOptions,
	MrmdServicesApi,
	MrmdStateApi,
	MrmdStateStorage,
	MrmdThemeEvent,
	MrmdToastOptions,
	MrmdTransientCloseReason,
	MrmdTransientView,
	MrmdUiApi,
} from "./client-types.js";

const noop = () => {};

type PendingExtensionWindow = Window & {
	__mrmdPendingExtensions?: Array<{
		name: string;
		lifecycle: ClientExtensionLifecycle;
	}>;
	__mrmdPendingSetups?: Array<() => void>;
	__mrmdBootedExtensions?: Set<string>;
};

export interface ClientExtensionSetupOptions {
	/** Optional lifecycle hooks registered with `window.MrMarkdown`. */
	lifecycle?: ClientExtensionLifecycle;
	/** Runs once per page lifetime when the extension boots (before the first `init`). */
	boot?: (mrmd: MrmdClientSdk) => void;
	/** Runs once the DOM is ready and again on every SPA navigation. */
	init?: (mrmd: MrmdClientSdk) => void;
	/** Called when the viewport crosses between desktop and phone layouts. */
	onDevice?: (
		event: { device: "desktop" | "phone"; isPhone: boolean },
		mrmd: MrmdClientSdk,
	) => void;
}

function resolveBlockId(idOrElement: string | HTMLElement): string {
	if (typeof idOrElement === "string") return idOrElement;
	return (
		idOrElement.getAttribute("data-mrmd-block-id") ||
		idOrElement.id ||
		idOrElement.getAttribute("data-mrmd-island") ||
		"block"
	);
}

function createFallbackSdk(): MrmdClientSdk {
	const memory = new Map<string, string>();
	let storage: MrmdStateStorage = {
		get: (k) => memory.get(k) ?? null,
		set: (k, v) => {
			memory.set(k, v);
		},
		remove: (k) => {
			memory.delete(k);
		},
	};
	const stateListeners = new Map<string, Set<(v: unknown) => void>>();
	const services = new Map<string, unknown>();
	const serviceWaiters = new Map<string, Set<(v: unknown) => void>>();
	let activeTransient: MrmdTransientView | undefined;

	const history: MrmdHistoryApi = {
		openTransient(view) {
			if (activeTransient?.kind === view.kind) return;
			const leaving = activeTransient;
			activeTransient = view;
			leaving?.close?.("navigation");
			leaving?.onDismiss?.("navigation");
		},
		dismissTransient(kind) {
			if (activeTransient?.kind !== kind) return;
			activeTransient = undefined;
		},
		forgetTransient(kind) {
			if (activeTransient?.kind !== kind) return;
			activeTransient = undefined;
		},
	};

	const notifyState = (key: string, value: unknown) => {
		const set = stateListeners.get(key);
		if (!set) return;
		for (const fn of Array.from(set)) fn(value);
	};

	const makeStateHandle = <T = Record<string, unknown>>(
		key: string,
	): MrmdBlockState<T> => {
		const read = (): T | undefined => {
			const raw = storage.get(key);
			if (raw === null) return undefined;
			try {
				return JSON.parse(raw) as T;
			} catch {
				return undefined;
			}
		};
		return {
			key,
			get: read,
			set: (value) => {
				if (value === undefined) {
					storage.remove(key);
					notifyState(key, undefined);
					return;
				}
				storage.set(key, JSON.stringify(value));
				notifyState(key, value);
			},
			patch: (partial) => {
				const prev = read();
				const next = {
					...(prev && typeof prev === "object" ? prev : {}),
					...partial,
				} as T;
				storage.set(key, JSON.stringify(next));
				notifyState(key, next);
				return next;
			},
			clear: () => {
				storage.remove(key);
				notifyState(key, undefined);
			},
			subscribe: (listener) => {
				let set = stateListeners.get(key);
				if (!set) {
					set = new Set();
					stateListeners.set(key, set);
				}
				const wrapped = listener as (v: unknown) => void;
				set.add(wrapped);
				return () => {
					set?.delete(wrapped);
					if (set && set.size === 0) stateListeners.delete(key);
				};
			},
		};
	};

	const page: MrmdPageInfo = {
		kind: "lesson",
		title: "",
		slug: "",
		path: "",
		theme: "light",
		palette: "ink",
		ui: "standard",
		device: "desktop",
	};

	return {
		registerExtension: noop,
		mountExtensions: noop,
		unmountExtensions: noop,
		setActivityActive: () => false,
		navigate: async () => false,
		get page() {
			return page;
		},
		on: () => noop,
		ui: {
			panel: (opts): MrmdPanelHandle => ({
				id: opts.id ?? "panel",
				open: noop,
				close: noop,
				toggle: noop,
				isOpen: () => false,
				destroy: noop,
			}),
			command: () => noop,
			openCommandPalette: noop,
			toast: noop,
		},
		state: {
			block: <T = Record<string, unknown>>(idOrElement: string | HTMLElement) =>
				makeStateHandle<T>(
					`mrmd:state:${JSON.stringify(["", resolveBlockId(idOrElement)])}`,
				),
			course: <T = Record<string, unknown>>(key: string) =>
				makeStateHandle<T>(`mrmd:course:${JSON.stringify(key)}`),
			setStorage: (adapter) => {
				storage = adapter;
			},
		},
		services: {
			provide: <T>(key: string, value: T) => {
				services.set(key, value);
				const waiters = serviceWaiters.get(key);
				if (waiters) {
					for (const cb of Array.from(waiters)) cb(value);
				}
				return () => {
					if (services.get(key) === value) services.delete(key);
				};
			},
			inject: <T>(key: string) => services.get(key) as T | undefined,
			has: (key: string) => services.has(key),
			when: <T>(key: string, listener: (value: T) => void) => {
				let disposed = false;
				let set = serviceWaiters.get(key);
				if (!set) {
					set = new Set();
					serviceWaiters.set(key, set);
				}
				const wrapped = listener as (v: unknown) => void;
				set.add(wrapped);
				if (services.has(key)) {
					const val = services.get(key) as T;
					queueMicrotask(() => {
						if (!disposed) listener(val);
					});
				}
				return () => {
					disposed = true;
					set?.delete(wrapped);
					if (set && set.size === 0) serviceWaiters.delete(key);
				};
			},
		},
		history,
	};
}

let fallbackSdk: MrmdClientSdk | undefined;

/**
 * Access the typed Mr. Markdown browser SDK (`window.MrMarkdown`).
 * Returns a safe fallback if called outside a browser page.
 */
export function useMrmd(): MrmdClientSdk {
	if (typeof window !== "undefined" && window.MrMarkdown) {
		return window.MrMarkdown;
	}
	fallbackSdk ??= createFallbackSdk();
	return fallbackSdk;
}

/**
 * Register a client-side extension lifecycle with the Mr. Markdown runtime.
 * Queues safely if called before `window.MrMarkdown` finishes initializing.
 */
export function registerExtension(
	name: string,
	lifecycle: ClientExtensionLifecycle,
): void {
	if (typeof window !== "undefined" && !window.MrMarkdown) {
		const win = window as PendingExtensionWindow;
		win.__mrmdPendingExtensions ??= [];
		win.__mrmdPendingExtensions.push({ name, lifecycle });
		return;
	}
	useMrmd().registerExtension(name, lifecycle);
}

/**
 * Boot a client-side extension once DOM is ready with idempotent global wiring,
 * optional lifecycle registration, and automatic SPA navigation/device hooks.
 */
export function setupExtension(
	name: string,
	options: ClientExtensionSetupOptions,
): void {
	if (typeof window === "undefined" || typeof document === "undefined") return;
	const run = () => {
		const win = window as PendingExtensionWindow;
		if (!win.MrMarkdown) {
			win.__mrmdPendingSetups ??= [];
			win.__mrmdPendingSetups.push(run);
			return;
		}
		win.__mrmdBootedExtensions ??= new Set<string>();
		const mrmd = win.MrMarkdown;
		if (!win.__mrmdBootedExtensions.has(name)) {
			win.__mrmdBootedExtensions.add(name);
			options.boot?.(mrmd);
			if (options.lifecycle) {
				registerExtension(name, options.lifecycle);
			}
			if (options.init) {
				mrmd.on("navigate", () => options.init?.(useMrmd()));
			}
			if (options.onDevice) {
				mrmd.on("device", (event) => options.onDevice?.(event, useMrmd()));
			}
		}
		options.init?.(mrmd);
	};
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", run, { once: true });
	} else {
		run();
	}
}
