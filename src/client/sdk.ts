import type {
	MrmdBlockState,
	MrmdClientSdk,
	MrmdCommandOptions,
	MrmdEventMap,
	MrmdHistoryApi,
	MrmdPageInfo,
	MrmdPanelHandle,
	MrmdPanelOptions,
	MrmdStateStorage,
	MrmdThemeEvent,
	MrmdToastOptions,
} from "../kit/client-types.js";
import { bkIsPhone } from "./device.js";
import {
	getActiveExtensionBarButton,
	mountClientExtensions,
	registerClientExtension,
	setExtensionActivityActive,
	unmountClientExtensions,
} from "./extensions.js";

function createDefaultStorage(): MrmdStateStorage {
	const memory = new Map<string, string>();
	return {
		get(key) {
			try {
				return localStorage.getItem(key);
			} catch {
				return memory.get(key) ?? null;
			}
		},
		set(key, value) {
			memory.set(key, value);
			try {
				localStorage.setItem(key, value);
			} catch {}
		},
		remove(key) {
			memory.delete(key);
			try {
				localStorage.removeItem(key);
			} catch {}
		},
	};
}

function fallbackSlugFromLocation(): string {
	try {
		const basePath = new URL(".", document.baseURI).pathname;
		const currentPath = location.pathname;
		let rel = currentPath.startsWith(basePath)
			? currentPath.slice(basePath.length)
			: currentPath.replace(/^\/+/, "");
		rel = rel.replace(/\.html$/i, "").replace(/\/+$/, "");
		return rel || "index";
	} catch {
		const pathPart = location.pathname.split("/").pop() ?? "";
		return pathPart.replace(/\.html$/i, "") || "index";
	}
}

function readPageInfo(): MrmdPageInfo {
	const root = document.documentElement;
	let kind: "lesson" | "chapter" = document.querySelector(
		'.bk-shell[data-is-chapter="true"]',
	)
		? "chapter"
		: "lesson";
	let slug = "";
	let title = document.title || "";
	const settingsEl = document.querySelector<HTMLScriptElement>(
		".bk-main .bk-page-settings",
	);
	if (settingsEl?.textContent) {
		try {
			const parsed = JSON.parse(settingsEl.textContent) as {
				kind?: "lesson" | "chapter";
				slug?: string;
				title?: string;
			};
			if (parsed.kind === "lesson" || parsed.kind === "chapter") {
				kind = parsed.kind;
			}
			if (typeof parsed.slug === "string") slug = parsed.slug;
			if (typeof parsed.title === "string" && parsed.title) {
				title = parsed.title;
			}
		} catch {}
	}
	if (!slug) {
		slug = fallbackSlugFromLocation();
	}
	return {
		kind,
		title,
		slug,
		path: location.pathname,
		theme: root.getAttribute("data-theme") || "light",
		palette: root.getAttribute("data-palette") || "ink",
		ui: root.getAttribute("data-ui") || "standard",
		device: bkIsPhone() ? "phone" : "desktop",
	};
}

function resolveBlockId(idOrElement: string | HTMLElement): string {
	if (typeof idOrElement === "string") return idOrElement;
	const explicit =
		idOrElement.getAttribute("data-mrmd-block-id") || idOrElement.id;
	if (explicit) return explicit;
	const ext = idOrElement.getAttribute("data-mrmd-ext") || "block";
	const island = idOrElement.getAttribute("data-mrmd-island") || "";
	const selector = island
		? `[data-mrmd-ext="${CSS.escape(ext)}"][data-mrmd-island="${CSS.escape(island)}"]`
		: `[data-mrmd-ext="${CSS.escape(ext)}"]`;
	const all = Array.from(document.querySelectorAll(selector));
	const idx = all.indexOf(idOrElement);
	return `${ext}:${island || "default"}:${Math.max(idx, 0)}`;
}

function isPhoneAppMode(): boolean {
	return document.documentElement.hasAttribute("data-phone-app");
}

const FOCUSABLE_SELECTOR =
	'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EDITABLE_SELECTOR =
	'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], .cm-editor';

const MAX_VISIBLE_TOASTS = 5;

export interface CreateMrmdClientSdkOptions {
	historyApi: MrmdHistoryApi;
	navigate: (url: string, opts?: { replace?: boolean }) => Promise<boolean>;
}

export function createMrmdClientSdk({
	historyApi,
	navigate,
}: CreateMrmdClientSdkOptions): MrmdClientSdk {
	// ─── State store ───────────────────────────────────────────────────────────
	let storage: MrmdStateStorage = createDefaultStorage();
	const stateListeners = new Map<string, Set<(value: unknown) => void>>();

	function notifyState(key: string, value: unknown): void {
		const set = stateListeners.get(key);
		if (!set) return;
		for (const listener of Array.from(set)) {
			try {
				listener(value);
			} catch (error) {
				console.error("mrmd.state subscriber failed:", error);
			}
		}
	}

	function createStateHandle<T = Record<string, unknown>>(
		fixedKey: string,
	): MrmdBlockState<T> {
		const read = (): T | undefined => {
			const raw = storage.get(fixedKey);
			if (raw === null) return undefined;
			try {
				return JSON.parse(raw) as T;
			} catch {
				return undefined;
			}
		};
		return {
			key: fixedKey,
			get: read,
			set: (value) => {
				if (value === undefined) {
					storage.remove(fixedKey);
					notifyState(fixedKey, undefined);
					return;
				}
				storage.set(fixedKey, JSON.stringify(value));
				notifyState(fixedKey, value);
			},
			patch: (partial) => {
				const prev = read();
				const next = {
					...(prev && typeof prev === "object" ? prev : {}),
					...partial,
				} as T;
				storage.set(fixedKey, JSON.stringify(next));
				notifyState(fixedKey, next);
				return next;
			},
			clear: () => {
				storage.remove(fixedKey);
				notifyState(fixedKey, undefined);
			},
			subscribe: (listener) => {
				let set = stateListeners.get(fixedKey);
				if (!set) {
					set = new Set();
					stateListeners.set(fixedKey, set);
				}
				const wrapped = listener as (v: unknown) => void;
				set.add(wrapped);
				return () => {
					set?.delete(wrapped);
					if (set && set.size === 0) stateListeners.delete(fixedKey);
				};
			},
		};
	}

	// ─── Shared services ───────────────────────────────────────────────────────
	const services = new Map<string, unknown>();
	const serviceWaiters = new Map<string, Set<(value: unknown) => void>>();

	// ─── UI: Command Palette state (declared early so Panel respects layering) ─
	const commands = new Map<string, MrmdCommandOptions>();
	let paletteOverlay: HTMLDivElement | null = null;
	let paletteOpen = false;
	let paletteShortcutWired = false;
	let paletteReturnFocus: HTMLElement | null = null;
	let paletteKeyHandler: ((e: KeyboardEvent) => void) | null = null;

	// ─── UI: Panels ────────────────────────────────────────────────────────────
	let panelSeq = 0;
	let activePanel: {
		id: string;
		close: (fromHistory?: boolean, replacing?: boolean) => void;
		takeReturnFocus: () => HTMLElement | null;
	} | null = null;
	let panelBackdrop: HTMLDivElement | null = null;

	function ensurePanelBackdrop(): HTMLDivElement {
		if (panelBackdrop?.isConnected) return panelBackdrop;
		panelBackdrop = document.createElement("div");
		panelBackdrop.className = "bk-kit-backdrop";
		panelBackdrop.hidden = true;
		panelBackdrop.addEventListener("click", () => {
			activePanel?.close(false);
		});
		document.body.appendChild(panelBackdrop);
		return panelBackdrop;
	}

	function createPanel(options: MrmdPanelOptions): MrmdPanelHandle {
		const id = options.id?.trim() || `bk-kit-panel-${++panelSeq}`;
		let openState = false;
		let destroyed = false;
		let mounted = false;
		let mountCleanup: (() => void) | undefined;
		let returnFocusEl: HTMLElement | null = null;
		let linkedActivityBtn: HTMLButtonElement | null = null;

		const drawer = document.createElement("aside");
		drawer.className = "bk-kit-panel";
		drawer.id = `bk-kit-panel-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
		drawer.setAttribute("role", "dialog");
		drawer.setAttribute("aria-modal", "true");
		const titleId = `${drawer.id}-title`;
		drawer.setAttribute("aria-labelledby", titleId);
		drawer.hidden = true;

		const header = document.createElement("div");
		header.className = "bk-kit-panel-header";
		const heading = document.createElement("h2");
		heading.className = "bk-kit-panel-title";
		heading.id = titleId;
		heading.textContent = options.title;
		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "bk-kit-panel-close";
		closeBtn.setAttribute("aria-label", `Close ${options.title}`);
		closeBtn.textContent = "×";
		closeBtn.addEventListener("click", () => close(false));
		header.append(heading, closeBtn);

		const body = document.createElement("div");
		body.className = "bk-kit-panel-body";
		drawer.append(header, body);

		const resolveExplicitActivityBtn = (): HTMLButtonElement | null => {
			if (!options.activityId) return null;
			return document.querySelector<HTMLButtonElement>(
				`.bk-ext-bar-btn[data-mrmd-action-id="${CSS.escape(options.activityId)}"]`,
			);
		};

		const syncLinkedActivity = (active: boolean) => {
			const btn = linkedActivityBtn?.isConnected
				? linkedActivityBtn
				: resolveExplicitActivityBtn();
			if (!btn?.isConnected) return;
			const extName = btn.getAttribute("data-mrmd-ext-action");
			const actionId = btn.getAttribute("data-mrmd-action-id");
			if (extName && actionId !== null) {
				setExtensionActivityActive(extName, actionId, active);
			}
		};

		const onKeyDown = (event: KeyboardEvent) => {
			if (!openState || paletteOpen) return;
			if (event.key === "Escape") {
				event.preventDefault();
				close(false);
				return;
			}
			if (event.key !== "Tab") return;
			const focusables = Array.from(
				drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
			).filter((node) => node.offsetParent !== null);
			if (focusables.length === 0) {
				event.preventDefault();
				return;
			}
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			const active = document.activeElement;
			if (!drawer.contains(active)) {
				event.preventDefault();
				(event.shiftKey ? last : first).focus();
			} else if (event.shiftKey && active === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && active === last) {
				event.preventDefault();
				first.focus();
			}
		};

		const close = (fromHistory = false, replacing = false) => {
			if (!openState) return;
			openState = false;
			drawer.hidden = true;
			drawer.removeAttribute("data-open");
			document.removeEventListener("keydown", onKeyDown, true);
			if (activePanel?.id === id) {
				activePanel = null;
				if (!replacing && panelBackdrop) panelBackdrop.hidden = true;
			}
			if (!isPhoneAppMode() && !replacing) {
				if (fromHistory) {
					historyApi.forgetTransient(`kit-panel:${id}`);
				} else {
					historyApi.dismissTransient(`kit-panel:${id}`);
				}
			}
			syncLinkedActivity(false);
			if (!replacing && returnFocusEl?.isConnected) {
				returnFocusEl.focus();
			}
			returnFocusEl = null;
			options.onClose?.();
		};

		const open = () => {
			if (destroyed || openState) return;
			const triggerBtn =
				resolveExplicitActivityBtn() ??
				getActiveExtensionBarButton() ??
				(document.activeElement instanceof HTMLButtonElement &&
				document.activeElement.matches(".bk-ext-bar-btn[data-mrmd-ext-action]")
					? document.activeElement
					: null);
			if (triggerBtn) {
				linkedActivityBtn = triggerBtn;
			}

			let inheritedFocus: HTMLElement | null = null;
			if (activePanel && activePanel.id !== id) {
				inheritedFocus = activePanel.takeReturnFocus();
				activePanel.close(false, true);
			}
			if (!drawer.isConnected) {
				document.body.appendChild(drawer);
			}
			if (!mounted) {
				mounted = true;
				try {
					const cleanup = options.mount(body);
					if (typeof cleanup === "function") mountCleanup = cleanup;
				} catch (error) {
					console.error(`mrmd.ui.panel("${id}") mount failed:`, error);
				}
			}
			returnFocusEl =
				inheritedFocus ??
				(document.activeElement instanceof HTMLElement
					? document.activeElement
					: null);
			openState = true;
			const backdrop = ensurePanelBackdrop();
			backdrop.hidden = false;
			drawer.hidden = false;
			drawer.setAttribute("data-open", "true");
			activePanel = {
				id,
				close,
				takeReturnFocus: () => {
					const el = returnFocusEl;
					returnFocusEl = null;
					return el;
				},
			};
			syncLinkedActivity(true);
			document.addEventListener("keydown", onKeyDown, true);
			if (!isPhoneAppMode()) {
				historyApi.openTransient({
					kind: `kit-panel:${id}`,
					close: () => close(true),
				});
			}
			const firstFocusable =
				body.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? closeBtn;
			firstFocusable.focus();
		};

		const destroy = () => {
			if (destroyed) return;
			close(false);
			destroyed = true;
			if (mountCleanup) {
				try {
					mountCleanup();
				} catch (error) {
					console.error(`mrmd.ui.panel("${id}") cleanup failed:`, error);
				}
				mountCleanup = undefined;
			}
			drawer.remove();
		};

		return {
			id,
			open,
			close: () => close(false),
			toggle: () => (openState ? close(false) : open()),
			isOpen: () => openState,
			destroy,
		};
	}

	// ─── UI: Command Palette ───────────────────────────────────────────────────
	function closeCommandPalette(fromHistory = false): void {
		if (!paletteOpen || !paletteOverlay) return;
		paletteOpen = false;
		paletteOverlay.hidden = true;
		if (paletteKeyHandler) {
			document.removeEventListener("keydown", paletteKeyHandler, true);
			paletteKeyHandler = null;
		}
		if (!isPhoneAppMode()) {
			if (fromHistory) historyApi.forgetTransient("kit-palette");
			else historyApi.dismissTransient("kit-palette");
		}
		if (paletteReturnFocus?.isConnected) {
			paletteReturnFocus.focus();
		}
		paletteReturnFocus = null;
	}

	function openCommandPalette(): void {
		if (paletteOpen) return;
		if (!paletteOverlay?.isConnected) {
			paletteOverlay = document.createElement("div");
			paletteOverlay.className = "bk-kit-palette-overlay";
			paletteOverlay.setAttribute("role", "dialog");
			paletteOverlay.setAttribute("aria-modal", "true");
			paletteOverlay.setAttribute("aria-label", "Command palette");
			paletteOverlay.innerHTML = `<div class="bk-kit-palette">
				<input type="search" class="bk-kit-palette-input" placeholder="Type a command…" aria-label="Search commands" autocomplete="off">
				<ul class="bk-kit-palette-list" role="listbox"></ul>
			</div>`;
			paletteOverlay.addEventListener("click", (e) => {
				if (e.target === paletteOverlay) closeCommandPalette();
			});
			document.body.appendChild(paletteOverlay);
		}

		const input = paletteOverlay.querySelector<HTMLInputElement>(
			".bk-kit-palette-input",
		);
		const list = paletteOverlay.querySelector<HTMLUListElement>(
			".bk-kit-palette-list",
		);
		if (!input || !list) return;

		let selectedIdx = 0;
		let filtered: MrmdCommandOptions[] = [];

		const updateSelectionInPlace = () => {
			const items = Array.from(list.children);
			items.forEach((item, idx) => {
				const selected = idx === selectedIdx;
				item.setAttribute("aria-selected", selected ? "true" : "false");
				if (selected && item instanceof HTMLElement) {
					item.scrollIntoView({ block: "nearest" });
				}
			});
		};

		const renderList = () => {
			const tokens = input.value
				.trim()
				.toLowerCase()
				.split(/\s+/)
				.filter(Boolean);
			filtered = Array.from(commands.values()).filter((cmd) => {
				if (tokens.length === 0) return true;
				const haystack = [cmd.label, cmd.group ?? "", ...(cmd.keywords ?? [])]
					.join(" ")
					.toLowerCase();
				return tokens.every((tok) => haystack.includes(tok));
			});
			if (selectedIdx >= filtered.length) selectedIdx = 0;
			list.innerHTML = "";
			if (filtered.length === 0) {
				const empty = document.createElement("li");
				empty.className = "bk-kit-palette-empty";
				empty.textContent = "No matching commands";
				list.appendChild(empty);
				return;
			}
			filtered.forEach((cmd, idx) => {
				const li = document.createElement("li");
				li.className = "bk-kit-palette-item";
				li.setAttribute("role", "option");
				li.setAttribute(
					"aria-selected",
					idx === selectedIdx ? "true" : "false",
				);
				const labelWrap = document.createElement("span");
				labelWrap.className = "bk-kit-palette-label";
				if (cmd.group) {
					const groupSpan = document.createElement("span");
					groupSpan.className = "bk-kit-palette-group";
					groupSpan.textContent = cmd.group;
					labelWrap.append(groupSpan);
				}
				const textSpan = document.createElement("span");
				textSpan.textContent = cmd.label;
				labelWrap.append(textSpan);
				li.appendChild(labelWrap);
				if (cmd.shortcut) {
					const kbd = document.createElement("kbd");
					kbd.className = "bk-kit-palette-kbd";
					kbd.textContent = cmd.shortcut;
					li.appendChild(kbd);
				}
				li.addEventListener("mouseenter", () => {
					selectedIdx = idx;
					updateSelectionInPlace();
				});
				li.addEventListener("click", () => {
					closeCommandPalette();
					void Promise.resolve(cmd.run()).catch((err) => {
						console.error(`Command "${cmd.id}" failed:`, err);
					});
				});
				list.appendChild(li);
			});
		};

		input.value = "";
		input.oninput = () => {
			selectedIdx = 0;
			renderList();
		};
		input.onkeydown = (e) => {
			if (e.key === "ArrowDown") {
				e.preventDefault();
				if (filtered.length > 0) {
					selectedIdx = (selectedIdx + 1) % filtered.length;
					updateSelectionInPlace();
				}
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				if (filtered.length > 0) {
					selectedIdx = (selectedIdx - 1 + filtered.length) % filtered.length;
					updateSelectionInPlace();
				}
			} else if (e.key === "Enter") {
				e.preventDefault();
				const chosen = filtered[selectedIdx];
				if (chosen) {
					closeCommandPalette();
					void Promise.resolve(chosen.run()).catch((err) => {
						console.error(`Command "${chosen.id}" failed:`, err);
					});
				}
			}
		};

		paletteKeyHandler = (e: KeyboardEvent) => {
			if (!paletteOpen) return;
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				closeCommandPalette();
				return;
			}
			if (e.key === "Tab") {
				e.preventDefault();
				input.focus();
			}
		};
		document.addEventListener("keydown", paletteKeyHandler, true);

		let inheritedFocus: HTMLElement | null = null;
		if (activePanel) {
			inheritedFocus = activePanel.takeReturnFocus();
			activePanel.close(false, true);
			if (panelBackdrop) panelBackdrop.hidden = true;
		}
		paletteReturnFocus =
			inheritedFocus ??
			(document.activeElement instanceof HTMLElement
				? document.activeElement
				: null);
		paletteOpen = true;
		paletteOverlay.hidden = false;
		if (!isPhoneAppMode()) {
			historyApi.openTransient({
				kind: "kit-palette",
				close: () => closeCommandPalette(true),
			});
		}
		renderList();
		input.focus();
	}

	function wirePaletteShortcut(): void {
		if (paletteShortcutWired) return;
		paletteShortcutWired = true;
		document.addEventListener("keydown", (event) => {
			if (
				event.defaultPrevented ||
				event.isComposing ||
				event.shiftKey ||
				event.altKey
			) {
				return;
			}
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				if (commands.size === 0) return;
				if (
					!paletteOpen &&
					event.target instanceof Element &&
					event.target.closest(EDITABLE_SELECTOR)
				) {
					return;
				}
				event.preventDefault();
				if (paletteOpen) closeCommandPalette();
				else openCommandPalette();
			}
		});
	}

	// ─── UI: Toasts ────────────────────────────────────────────────────────────
	let toastRegion: HTMLDivElement | null = null;

	function showToast(message: string, options: MrmdToastOptions = {}): void {
		if (!toastRegion?.isConnected) {
			toastRegion = document.createElement("div");
			toastRegion.className = "bk-kit-toast-region";
			toastRegion.setAttribute("role", "status");
			toastRegion.setAttribute("aria-live", "polite");
			document.body.appendChild(toastRegion);
		}
		while (toastRegion.children.length >= MAX_VISIBLE_TOASTS) {
			toastRegion.firstElementChild?.remove();
		}
		const tone = options.tone ?? "info";
		const toast = document.createElement("div");
		toast.className = `bk-kit-toast bk-kit-toast--${tone}`;
		if (tone === "error") {
			toast.setAttribute("role", "alert");
		}
		const msgSpan = document.createElement("span");
		msgSpan.className = "bk-kit-toast-msg";
		msgSpan.textContent = message;

		let dismissTimer: ReturnType<typeof setTimeout> | null = null;
		const dismiss = () => {
			if (dismissTimer !== null) {
				clearTimeout(dismissTimer);
				dismissTimer = null;
			}
			toast.setAttribute("data-leaving", "true");
			setTimeout(() => toast.remove(), 180);
		};

		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "bk-kit-toast-close";
		closeBtn.setAttribute("aria-label", "Dismiss notification");
		closeBtn.textContent = "×";
		closeBtn.addEventListener("click", dismiss);

		toast.append(msgSpan, closeBtn);
		toastRegion.appendChild(toast);

		const duration = options.duration ?? 3200;
		const scheduleDismiss = () => {
			if (duration > 0) {
				dismissTimer = setTimeout(dismiss, duration);
			}
		};
		if (duration > 0) {
			toast.addEventListener("pointerenter", () => {
				if (dismissTimer !== null) {
					clearTimeout(dismissTimer);
					dismissTimer = null;
				}
			});
			toast.addEventListener("pointerleave", scheduleDismiss);
			toast.addEventListener("focusin", () => {
				if (dismissTimer !== null) {
					clearTimeout(dismissTimer);
					dismissTimer = null;
				}
			});
			toast.addEventListener("focusout", scheduleDismiss);
			scheduleDismiss();
		}
	}

	// ─── Typed Events ──────────────────────────────────────────────────────────
	function on<K extends keyof MrmdEventMap>(
		event: K,
		listener: (payload: MrmdEventMap[K]) => void,
	): () => void {
		if (event === "navigate") {
			const handler = () => {
				(listener as (p: MrmdPageInfo) => void)(readPageInfo());
			};
			window.addEventListener("bk-page-loaded", handler);
			return () => window.removeEventListener("bk-page-loaded", handler);
		}
		if (event === "theme") {
			const handler = (e: Event) => {
				const detail = (e as CustomEvent<MrmdThemeEvent>).detail;
				if (detail) {
					(listener as (p: MrmdThemeEvent) => void)(detail);
				}
			};
			window.addEventListener("bk:theme-change", handler);
			return () => window.removeEventListener("bk:theme-change", handler);
		}
		if (event === "device") {
			const handler = (e: Event) => {
				const isPhone = Boolean(
					(e as CustomEvent<{ isPhone?: boolean }>).detail?.isPhone ??
						bkIsPhone(),
				);
				(listener as (p: MrmdEventMap["device"]) => void)({
					device: isPhone ? "phone" : "desktop",
					isPhone,
				});
			};
			window.addEventListener("bk-device-change", handler);
			return () => window.removeEventListener("bk-device-change", handler);
		}
		if (event === "hot") {
			const handler = (e: Event) => {
				const detail = (e as CustomEvent<MrmdEventMap["hot"]>).detail;
				if (detail) {
					(listener as (p: MrmdEventMap["hot"]) => void)(detail);
				}
			};
			window.addEventListener("mrmd:hot", handler);
			return () => window.removeEventListener("mrmd:hot", handler);
		}
		return () => {};
	}

	// Close open transient panels/palette cleanly on SPA route swaps.
	window.addEventListener("bk-page-loaded", () => {
		activePanel?.close(true);
		closeCommandPalette(true);
	});

	return {
		registerExtension: registerClientExtension,
		mountExtensions: mountClientExtensions,
		unmountExtensions: unmountClientExtensions,
		setActivityActive: setExtensionActivityActive,
		get page() {
			return readPageInfo();
		},
		navigate,
		on,
		ui: {
			panel: createPanel,
			command: (opts) => {
				wirePaletteShortcut();
				commands.set(opts.id, opts);
				return () => {
					commands.delete(opts.id);
				};
			},
			openCommandPalette,
			toast: showToast,
		},
		state: {
			block<T = Record<string, unknown>>(
				idOrElement: string | HTMLElement,
			): MrmdBlockState<T> {
				const id = resolveBlockId(idOrElement);
				const fixedKey = `mrmd:state:${JSON.stringify([readPageInfo().slug, id])}`;
				return createStateHandle<T>(fixedKey);
			},
			course<T = Record<string, unknown>>(key: string): MrmdBlockState<T> {
				return createStateHandle<T>(`mrmd:course:${JSON.stringify(key)}`);
			},
			setStorage: (adapter) => {
				storage = adapter;
			},
		},
		services: {
			provide<T>(key: string, value: T) {
				services.set(key, value);
				const waiters = serviceWaiters.get(key);
				if (waiters) {
					for (const cb of Array.from(waiters)) {
						try {
							cb(value);
						} catch (error) {
							console.error(`mrmd.services.when("${key}") failed:`, error);
						}
					}
				}
				return () => {
					if (services.get(key) === value) {
						services.delete(key);
					}
				};
			},
			inject<T>(key: string): T | undefined {
				return services.get(key) as T | undefined;
			},
			has(key: string): boolean {
				return services.has(key);
			},
			when<T>(key: string, listener: (value: T) => void) {
				let disposed = false;
				let set = serviceWaiters.get(key);
				if (!set) {
					set = new Set();
					serviceWaiters.set(key, set);
				}
				const wrapped = listener as (v: unknown) => void;
				set.add(wrapped);
				if (services.has(key)) {
					const current = services.get(key) as T;
					queueMicrotask(() => {
						if (disposed) return;
						try {
							listener(current);
						} catch (error) {
							console.error(`mrmd.services.when("${key}") failed:`, error);
						}
					});
				}
				return () => {
					disposed = true;
					set?.delete(wrapped);
					if (set && set.size === 0) serviceWaiters.delete(key);
				};
			},
		},
		history: {
			openTransient: (view) => historyApi.openTransient(view),
			dismissTransient: (kind) => historyApi.dismissTransient(kind),
			forgetTransient: (kind) => historyApi.forgetTransient(kind),
		},
	};
}
