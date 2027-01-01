export interface ClientExtensionActionContext {
	id: string;
	button: HTMLButtonElement;
	active: boolean;
	setActive: (active: boolean) => void;
}

export interface ClientExtensionLifecycle {
	mount?: (
		el: HTMLElement,
		props: Record<string, unknown>,
	) => undefined | (() => void);
	unmount?: (el: HTMLElement) => void;
	onActivate?: (ctx: ClientExtensionActionContext) => void;
	/** Called before SPA navigation or dev hot-reload swaps `.bk-main`. */
	beforeSwap?: (
		nextDocument: Document,
		reason: "navigation" | "reload",
	) => void | Promise<void>;
	/** Optional live-node patcher called during dev hot-reload before replacing `.bk-main`. */
	patchDocument?: (
		targetMain: HTMLElement,
		sourceMain: HTMLElement,
		nextDocument: Document,
	) => boolean;
}

export interface MrmdPageInfo {
	kind: "lesson" | "chapter";
	title: string;
	slug: string;
	path: string;
	theme: string;
	palette: string;
	ui: string;
	device: "desktop" | "phone";
}

export interface MrmdThemeEvent {
	theme: string;
	palette: string;
	ui: string;
	colors?: Record<string, string>;
	fonts?: Record<string, string>;
}

export interface MrmdEventMap {
	navigate: MrmdPageInfo;
	theme: MrmdThemeEvent;
	device: { device: "desktop" | "phone"; isPhone: boolean };
	hot: { event: string; payload: unknown };
}

export interface MrmdPanelOptions {
	id?: string;
	title: string;
	/** Optional activityBar item id to keep synced even when opened from commands or async hooks. */
	activityId?: string;
	/** Mount panel contents into the provided container; optionally return a cleanup callback. */
	mount: (container: HTMLElement) => undefined | (() => void);
	onClose?: () => void;
}

export interface MrmdPanelHandle {
	readonly id: string;
	open: () => void;
	close: () => void;
	toggle: () => void;
	isOpen: () => boolean;
	destroy: () => void;
}

export interface MrmdCommandOptions {
	id: string;
	label: string;
	group?: string;
	keywords?: string[];
	shortcut?: string;
	run: () => void | Promise<void>;
}

export interface MrmdToastOptions {
	tone?: "info" | "success" | "warning" | "error";
	duration?: number;
}

export interface MrmdUiApi {
	/** Create a core-managed side drawer/sheet with focus trap, Escape close, and mobile layout. */
	panel: (options: MrmdPanelOptions) => MrmdPanelHandle;
	/** Register an entry in the built-in Command Palette (Cmd/Ctrl+K). Returns an unregister callback. */
	command: (options: MrmdCommandOptions) => () => void;
	/** Open the built-in Command Palette programmatically. */
	openCommandPalette: () => void;
	/** Display a brief accessible status toast. */
	toast: (message: string, options?: MrmdToastOptions) => void;
}

export interface MrmdStateStorage {
	get(key: string): string | null;
	set(key: string, value: string): void;
	remove(key: string): void;
}

export interface MrmdBlockState<T = Record<string, unknown>> {
	readonly key: string;
	get: () => T | undefined;
	set: (value: T) => void;
	patch: (partial: Partial<T>) => T;
	clear: () => void;
	subscribe: (listener: (value: T | undefined) => void) => () => void;
}

export interface MrmdStateApi {
	/** Get a persisted state handle scoped to the current lesson and block ID (or island element). */
	block: <T = Record<string, unknown>>(
		idOrElement: string | HTMLElement,
	) => MrmdBlockState<T>;
	/** Get a persisted state handle shared across all lessons in the course. */
	course: <T = Record<string, unknown>>(key: string) => MrmdBlockState<T>;
	/** Swap the underlying storage backend (defaults to localStorage with memory fallback). */
	setStorage: (adapter: MrmdStateStorage) => void;
}

export interface MrmdServicesApi {
	/** Register a shared runtime service (e.g. "editor", "pyodide"). Returns a disposer. */
	provide: <T>(key: string, value: T) => () => void;
	/** Read a shared service synchronously, or undefined if not yet provided. */
	inject: <T>(key: string) => T | undefined;
	/** Check whether a service key is registered. */
	has: (key: string) => boolean;
	/** Subscribe to a service immediately if present or once provided later. */
	when: <T>(key: string, listener: (value: T) => void) => () => void;
}

export type MrmdTransientCloseReason = "back" | "navigation";

export interface MrmdTransientView {
	kind: string;
	id?: string;
	close?: (reason: MrmdTransientCloseReason) => void;
	onDismiss?: (reason?: MrmdTransientCloseReason) => void;
}

export interface MrmdHistoryApi {
	openTransient: (view: MrmdTransientView) => void;
	dismissTransient: (kind: string) => void;
	forgetTransient: (kind: string) => void;
}

export interface MrmdClientSdk {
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
	/** Navigate through mr-md's SPA router without losing client state. */
	navigate: (url: string, options?: { replace?: boolean }) => Promise<boolean>;
	readonly page: MrmdPageInfo;
	on: <K extends keyof MrmdEventMap>(
		event: K,
		listener: (payload: MrmdEventMap[K]) => void,
	) => () => void;
	readonly ui: MrmdUiApi;
	readonly state: MrmdStateApi;
	readonly services: MrmdServicesApi;
	readonly history: MrmdHistoryApi;
}

declare global {
	interface Window {
		MrMarkdown?: MrmdClientSdk;
	}
}
