// @ts-nocheck

import { MARIMO_SW_FILENAME } from "../renderer/markdown/marimo-sw.js";
import {
	MARIMO_BK_UI_CSS,
	MARIMO_ISLANDS_CSS_URL,
	MARIMO_ISLANDS_JS_URL,
} from "../renderer/markdown/marimo-theme.js";
import { bkBroadcastTheme } from "./theme.js";

interface MarimoIslandsModule {
	initialize?: () => Promise<void>;
	stopApp?: (appId?: string) => Promise<void>;
	canReplaceApp?: () => boolean;
}

export interface MarimoDevUpdate {
	srcs: string[];
	cells: string[];
	hash: string;
	highlightedHtml?: string;
	sourceStats?: string;
}

let marimoModulePromise: Promise<MarimoIslandsModule> | null = null;
let loadedModule: MarimoIslandsModule | null = null;
let firstImportHadIslands = false;
let themeObserverWired = false;
let frameBridgeWired = false;
let coalescerWired = false;
let hasActiveApp = false;
let swRegistered = false;
let prewarmScheduled = false;
let marimoLazyObs: IntersectionObserver | null = null;
let unifiedUpdateQueue: Promise<void> = Promise.resolve();
let initGeneration = 0;
let bootStartAt = 0;
let statusTickerRaf = 0;
let statusTickerTimer: ReturnType<typeof setInterval> | null = null;
const activeBlockRuns = new Map<
	Element,
	{ startedAt: number; wasBoot: boolean }
>();
const observedAnywidgets = new WeakSet<Element>();

function formatElapsedMs(ms: number): string {
	return `${Math.max(0, Math.round(ms))} ms`;
}

function setBootLoaderStage(label: string): void {
	document
		.querySelectorAll(
			".bk-marimo-loading:not(.bk-marimo-error) .bk-marimo-loading-label",
		)
		.forEach((el) => {
			el.textContent = label;
		});
}

function getStatusPill(container: Element): HTMLElement | null {
	return container.querySelector<HTMLElement>(
		":scope > .bk-marimo-status, :scope > .bk-marimo-header .bk-marimo-status",
	);
}

function setStatusPillRunning(container: Element, ms: number): void {
	const pill = getStatusPill(container);
	if (!pill) return;
	pill.hidden = false;
	pill.dataset.state = "running";
	pill.textContent = formatElapsedMs(ms);
}

function setStatusPillDone(container: Element, ms: number): void {
	const pill = getStatusPill(container);
	if (!pill) return;
	pill.hidden = false;
	pill.dataset.state = "done";
	pill.textContent = formatElapsedMs(ms);
}

function stopMarimoTicker(): void {
	if (statusTickerRaf && typeof cancelAnimationFrame === "function") {
		cancelAnimationFrame(statusTickerRaf);
	}
	statusTickerRaf = 0;
	if (statusTickerTimer !== null) {
		clearInterval(statusTickerTimer);
		statusTickerTimer = null;
	}
}

function tickMarimoTimers(): void {
	const now = performance.now();
	const bootTimers = document.querySelectorAll<HTMLElement>(
		".bk-marimo-loading .bk-marimo-timer",
	);
	if (bootTimers.length > 0 && bootStartAt > 0) {
		const text = formatElapsedMs(now - bootStartAt);
		bootTimers.forEach((el) => {
			el.textContent = text;
		});
	}
	for (const [container, state] of activeBlockRuns.entries()) {
		if (!container.isConnected) {
			activeBlockRuns.delete(container);
			continue;
		}
		if (!container.querySelector(".bk-marimo-loading")) {
			setStatusPillRunning(container, now - state.startedAt);
		}
	}
	if (bootTimers.length === 0 && activeBlockRuns.size === 0) {
		stopMarimoTicker();
		return;
	}
	if (typeof requestAnimationFrame === "function" && statusTickerRaf) {
		statusTickerRaf = requestAnimationFrame(tickMarimoTimers);
	}
}

function ensureMarimoTicker(): void {
	if (typeof requestAnimationFrame === "function") {
		if (!statusTickerRaf) {
			statusTickerRaf = requestAnimationFrame(tickMarimoTimers);
		}
		return;
	}
	if (statusTickerTimer !== null) return;
	statusTickerTimer = setInterval(tickMarimoTimers, 40);
}

function wireMarimoEventCoalescer(): void {
	if (coalescerWired) return;
	coalescerWired = true;

	let activeDragObjectId: string | null = null;
	let isPointerDragging = false;
	const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
	const pendingTargets = new Map<string, EventTarget>();
	const lastSentAt = new Map<string, number>();
	const islandRunStart = new WeakMap<
		Element,
		{ startedAt: number; wasBoot: boolean }
	>();
	const stageRunDurationMs = new WeakMap<Element, number>();
	let bypassEvent: Event | null = null;

	function findStageContainer(node: EventTarget | null): Element | null {
		if (!(node instanceof Element)) return null;
		return (
			node.closest(".bk-marimo-island") || node.closest("marimo-island") || null
		);
	}

	function findUiElementByObjectId(objectId: string): Element | null {
		const escaped =
			typeof CSS !== "undefined" && typeof CSS.escape === "function"
				? CSS.escape(objectId)
				: objectId.replace(/["\\]/g, "\\$&");
		const direct = document.querySelector(
			`marimo-ui-element[object-id="${escaped}"], [data-object-id="${escaped}"]`,
		);
		if (direct) return direct;
		const all = document.querySelectorAll(
			"marimo-ui-element, [data-object-id]",
		);
		for (const el of all) {
			if (
				el.getAttribute("object-id") === objectId ||
				el.getAttribute("data-object-id") === objectId
			) {
				return el;
			}
		}
		return null;
	}

	const statusObserver = new MutationObserver((mutations) => {
		const now = performance.now();
		const newAnywidgets = new Set<Element>();
		for (const mut of mutations) {
			if (mut.type === "childList") {
				for (const node of mut.addedNodes) {
					if (!(node instanceof Element)) continue;
					if (node.tagName === "MARIMO-ANYWIDGET") {
						newAnywidgets.add(node);
					} else {
						const nested = node.querySelector?.("marimo-anywidget");
						if (nested) newAnywidgets.add(nested);
					}
				}
				continue;
			}
			if (
				mut.type !== "attributes" ||
				mut.attributeName !== "data-status" ||
				!(mut.target instanceof Element)
			) {
				continue;
			}
			const el = mut.target;
			if (el.tagName !== "MARIMO-ISLAND") continue;
			const status = el.getAttribute("data-status");
			const container = el.closest(".bk-marimo-island") || el;
			if (status === "running" || status === "queued") {
				const existingRun = activeBlockRuns.get(container);
				const hasLoader = Boolean(
					container.querySelector(".bk-marimo-loading"),
				);
				if (status === "running" && !islandRunStart.has(el)) {
					islandRunStart.set(el, {
						startedAt: now,
						wasBoot: hasLoader || Boolean(existingRun?.wasBoot),
					});
				}
				if (!existingRun) {
					const startedAt = hasLoader && bootStartAt > 0 ? bootStartAt : now;
					activeBlockRuns.set(container, { startedAt, wasBoot: hasLoader });
					if (hasLoader) {
						const lbl = container.querySelector<HTMLElement>(
							".bk-marimo-loading:not(.bk-marimo-error) .bk-marimo-loading-label",
						);
						if (lbl) lbl.textContent = "Running Python cells";
					} else {
						setStatusPillRunning(container, 0);
					}
					ensureMarimoTicker();
				}
			} else if (status === "idle") {
				const started = islandRunStart.get(el);
				if (started !== undefined) {
					islandRunStart.delete(el);
					// Exclude cold boot/package import runs so interactive drags pace from reactive cost.
					if (!started.wasBoot) {
						const dur = now - started.startedAt;
						const prev = stageRunDurationMs.get(container) ?? 0;
						stageRunDurationMs.set(
							container,
							prev === 0 ? dur : Math.round(prev * 0.35 + dur * 0.65),
						);
					}
				}
				const stillBusy = Boolean(
					container.querySelector(
						'marimo-island[data-status="running"], marimo-island[data-status="queued"]',
					),
				);
				const runState = activeBlockRuns.get(container);
				if (!stillBusy && runState) {
					activeBlockRuns.delete(container);
					const elapsed = now - runState.startedAt;
					setStatusPillDone(container, elapsed);
					// Sync only anywidgets inside the settled container without full-document scans.
					const theme =
						document.documentElement.getAttribute("data-theme") === "dark"
							? "dark"
							: "light";
					container.querySelectorAll("marimo-anywidget").forEach((aw) => {
						syncAnywidgetElement(aw, theme);
					});
				}
			}
		}
		if (newAnywidgets.size > 0) {
			const theme =
				document.documentElement.getAttribute("data-theme") === "dark"
					? "dark"
					: "light";
			for (const aw of newAnywidgets) {
				syncAnywidgetElement(aw, theme);
			}
		}
	});
	statusObserver.observe(document.documentElement, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ["data-status"],
	});

	function findObjectIdInPath(path: EventTarget[]): string | null {
		for (const node of path) {
			if (node instanceof Element) {
				const oid =
					node.getAttribute("object-id") || node.getAttribute("data-object-id");
				if (oid) return oid;
			}
		}
		return null;
	}

	function isPythonBusy(target: EventTarget): boolean {
		const doc =
			target instanceof Node ? (target.ownerDocument ?? document) : document;
		return Boolean(
			doc.querySelector(
				'marimo-island[data-status="running"], marimo-island[data-status="queued"]',
			),
		);
	}

	function isSliderNode(path: EventTarget[]): boolean {
		for (const node of path) {
			if (node instanceof Element) {
				if (
					node.getAttribute("role") === "slider" ||
					node.getAttribute("data-testid") === "track" ||
					node.getAttribute("data-testid") === "thumb" ||
					(node instanceof HTMLInputElement && node.type === "range") ||
					node.tagName === "MARIMO-SLIDER" ||
					node.tagName === "MARIMO-RANGE-SLIDER"
				) {
					return true;
				}
			}
		}
		return false;
	}

	function isSliderUiElement(uiEl: Element | null): boolean {
		if (!uiEl) return false;
		return Boolean(
			uiEl.matches(
				'marimo-slider, marimo-range-slider, [role="slider"], input[type="range"]',
			) ||
				uiEl.querySelector(
					'marimo-slider, marimo-range-slider, [role="slider"], input[type="range"]',
				),
		);
	}

	function isTextInputNode(path: EventTarget[]): boolean {
		for (const node of path) {
			if (node instanceof HTMLTextAreaElement) return true;
			if (
				node instanceof HTMLInputElement &&
				node.type !== "range" &&
				node.type !== "checkbox" &&
				node.type !== "radio" &&
				node.type !== "button" &&
				node.type !== "submit"
			) {
				return true;
			}
			if (
				node instanceof Element &&
				(node.tagName === "MARIMO-TEXT" ||
					node.tagName === "MARIMO-TEXT-AREA" ||
					node.tagName === "MARIMO-NUMBER")
			) {
				return true;
			}
		}
		return false;
	}

	function isTextUiElement(uiEl: Element | null): boolean {
		if (!uiEl) return false;
		return Boolean(
			uiEl.matches("marimo-text, marimo-text-area, marimo-number, textarea") ||
				uiEl.querySelector(
					'marimo-text, marimo-text-area, marimo-number, textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"])',
				),
		);
	}

	function flushObject(objectId: string, force = false): void {
		const timer = pendingTimers.get(objectId);
		if (timer !== undefined) {
			clearTimeout(timer);
			pendingTimers.delete(objectId);
		}
		const target = pendingTargets.get(objectId);
		if (!target) return;
		if (!force && isPointerDragging && isPythonBusy(target)) {
			pendingTimers.set(
				objectId,
				setTimeout(() => flushObject(objectId), 50),
			);
			return;
		}
		pendingTargets.delete(objectId);
		lastSentAt.set(objectId, Date.now());
		const evt = new CustomEvent("marimo-value-ready", {
			bubbles: true,
			composed: true,
			detail: { objectId },
		});
		bypassEvent = evt;
		target.dispatchEvent(evt);
		bypassEvent = null;
	}

	document.addEventListener(
		"pointerdown",
		(event) => {
			const path = event.composedPath();
			if (!isSliderNode(path)) return;
			isPointerDragging = true;
			activeDragObjectId = findObjectIdInPath(path);
		},
		{ capture: true, passive: true },
	);

	const endDrag = () => {
		if (!isPointerDragging) return;
		isPointerDragging = false;
		const oid = activeDragObjectId;
		activeDragObjectId = null;
		if (oid && pendingTargets.has(oid)) {
			flushObject(oid, true);
			return;
		}
		for (const pendingId of Array.from(pendingTargets.keys())) {
			flushObject(pendingId, true);
		}
	};
	window.addEventListener("pointerup", endDrag, {
		capture: true,
		passive: true,
	});
	window.addEventListener("pointercancel", endDrag, {
		capture: true,
		passive: true,
	});
	window.addEventListener("blur", endDrag, { passive: true });

	document.addEventListener(
		"marimo-value-ready",
		(event) => {
			if (event === bypassEvent) return;
			const detail = (event as CustomEvent<{ objectId?: string }>).detail;
			const objectId = detail?.objectId;
			if (!objectId) return;

			const path = event.composedPath();
			const uiEl = findUiElementByObjectId(objectId);
			const draggingThis =
				isPointerDragging &&
				(activeDragObjectId === null || activeDragObjectId === objectId) &&
				(isSliderNode(path) || isSliderUiElement(uiEl));
			const typingThis =
				!draggingThis && (isTextInputNode(path) || isTextUiElement(uiEl));
			if (!draggingThis && !typingThis) return;

			event.stopImmediatePropagation();
			pendingTargets.set(objectId, event.target || document);

			if (draggingThis) {
				const container = findStageContainer(uiEl ?? event.target);
				const lastCost = container
					? (stageRunDurationMs.get(container) ?? 0)
					: 0;
				const existing = pendingTimers.get(objectId);
				if (existing === undefined) {
					// Pace updates from recent reactive cost while flushObject defers if Python is busy.
					const interval =
						lastCost < 100
							? 24
							: Math.min(160, Math.max(40, Math.round(lastCost * 0.45)));
					const last = lastSentAt.get(objectId) ?? 0;
					const elapsed = Date.now() - last;
					const delay = elapsed >= interval ? 0 : interval - elapsed;
					pendingTimers.set(
						objectId,
						setTimeout(() => flushObject(objectId), delay),
					);
				}
			} else {
				const existing = pendingTimers.get(objectId);
				if (existing !== undefined) clearTimeout(existing);
				pendingTimers.set(
					objectId,
					setTimeout(() => flushObject(objectId), 150),
				);
			}
		},
		{ capture: true },
	);
}

const frameByWindow = new WeakMap<Window, HTMLIFrameElement>();
const pendingCellsByFrame = new WeakMap<HTMLIFrameElement, string[]>();

function ensureMarimoServiceWorker(): void {
	if (swRegistered) return;
	if (
		typeof navigator === "undefined" ||
		!("serviceWorker" in navigator) ||
		(location.protocol !== "https:" && location.protocol !== "http:")
	) {
		return;
	}
	swRegistered = true;
	const isDevServer = Boolean(
		document.querySelector('meta[name="bk-marimo-cdn-base"]'),
	);
	const courseBase = document
		.querySelector<HTMLBaseElement>("base[data-bk-course-root]")
		?.getAttribute("href");
	const swUrl = isDevServer
		? `/${MARIMO_SW_FILENAME}`
		: courseBase
			? new URL(MARIMO_SW_FILENAME, new URL(courseBase, location.href)).href
			: `./${MARIMO_SW_FILENAME}`;
	navigator.serviceWorker.register(swUrl).catch(() => {});
}

function getMarimoAssetUrls(): { cssUrl: string; jsUrl: string } {
	const base = document
		.querySelector<HTMLMetaElement>('meta[name="bk-marimo-cdn-base"]')
		?.getAttribute("content");
	if (base) {
		return {
			cssUrl: `${base}/dist/style.css`,
			jsUrl: `${base}/dist/main.js`,
		};
	}
	return {
		cssUrl: MARIMO_ISLANDS_CSS_URL,
		jsUrl: MARIMO_ISLANDS_JS_URL,
	};
}

function ensureMarimoStyles(): void {
	const { cssUrl } = getMarimoAssetUrls();
	if (!document.querySelector('link[data-bk-marimo-styles="true"]')) {
		const link = document.createElement("link");
		link.rel = "stylesheet";
		link.href = cssUrl;
		link.crossOrigin = "anonymous";
		link.dataset.bkMarimoStyles = "true";
		document.head.appendChild(link);
	}
	if (!document.querySelector('style[data-bk-marimo-ui="true"]')) {
		const style = document.createElement("style");
		style.title = "marimo-bk-theme";
		style.dataset.bkMarimoUi = "true";
		style.textContent = MARIMO_BK_UI_CSS;
		document.head.appendChild(style);
	}
}

function loadMarimoModule(): Promise<MarimoIslandsModule> {
	if (loadedModule) return Promise.resolve(loadedModule);
	if (marimoModulePromise) return marimoModulePromise;

	firstImportHadIslands = document.querySelectorAll("marimo-island").length > 0;
	ensureMarimoStyles();
	const { jsUrl } = getMarimoAssetUrls();
	// Dynamic URL import avoids bundler resolution during `bun run build`.
	const importRemote = new Function("url", "return import(url)");
	marimoModulePromise = (importRemote(jsUrl) as Promise<MarimoIslandsModule>)
		.then((mod) => {
			loadedModule = mod;
			return mod;
		})
		.catch((err) => {
			marimoModulePromise = null;
			firstImportHadIslands = false;
			throw err;
		});
	return marimoModulePromise;
}

function syncAnywidgetRoot(
	root: ShadowRoot | Element,
	theme: "dark" | "light",
): void {
	root.querySelectorAll(".marimo, .contents").forEach((el) => {
		el.classList.toggle("dark", theme === "dark");
		el.classList.toggle("light", theme === "light");
	});
	root.querySelectorAll(".latex-tangle").forEach((el) => {
		el.classList.toggle("dark", theme === "dark");
		el.classList.toggle("light", theme === "light");
		el.classList.toggle("latex-tangle--theme-dark", theme === "dark");
		el.classList.toggle("latex-tangle--theme-light", theme === "light");
	});
}

function syncAnywidgetElement(el: Element, theme: "dark" | "light"): void {
	el.classList.toggle("dark", theme === "dark");
	el.classList.toggle("light", theme === "light");
	if (el.shadowRoot) {
		syncAnywidgetRoot(el.shadowRoot, theme);
		if (!observedAnywidgets.has(el)) {
			observedAnywidgets.add(el);
			const obs = new MutationObserver(() => {
				const curTheme =
					document.documentElement.getAttribute("data-theme") === "dark"
						? "dark"
						: "light";
				if (el.shadowRoot) syncAnywidgetRoot(el.shadowRoot, curTheme);
			});
			obs.observe(el.shadowRoot, { childList: true, subtree: true });
		}
	} else {
		syncAnywidgetRoot(el, theme);
	}
}

function syncMarimoTheme(): void {
	const theme =
		document.documentElement.getAttribute("data-theme") === "dark"
			? "dark"
			: "light";
	document
		.querySelectorAll("marimo-island, .bk-marimo-island, marimo-anywidget")
		.forEach((el) => {
			if (el.tagName === "MARIMO-ANYWIDGET") {
				syncAnywidgetElement(el, theme);
				return;
			}
			el.classList.toggle("dark", theme === "dark");
			el.classList.toggle("light", theme === "light");
		});
}

function wireThemeObserver(): void {
	if (themeObserverWired) return;
	themeObserverWired = true;
	const observer = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			if (
				mutation.attributeName === "data-theme" ||
				mutation.attributeName === "data-palette" ||
				mutation.attributeName === "data-ui"
			) {
				syncMarimoTheme();
				bkBroadcastTheme();
				break;
			}
		}
	});
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme", "data-palette", "data-ui"],
	});
}

function findMarimoFrame(
	source: MessageEventSource | null,
	frameId?: string,
): HTMLIFrameElement | undefined {
	if (source && typeof source === "object") {
		const cached = frameByWindow.get(source as Window);
		if (cached?.isConnected) return cached;
	}
	const frames = document.querySelectorAll<HTMLIFrameElement>(
		"iframe.bk-marimo-frame",
	);
	for (const frame of frames) {
		if (frame.contentWindow) {
			frameByWindow.set(frame.contentWindow, frame);
		}
		if (source && frame.contentWindow === source) {
			return frame;
		}
	}
	if (frameId && !source) {
		for (const frame of frames) {
			if (frame.dataset.bkMarimoFrame === frameId) return frame;
		}
	}
	return undefined;
}

function flushPendingCells(frame: HTMLIFrameElement): void {
	const pending = pendingCellsByFrame.get(frame);
	if (!pending || !frame.contentWindow) return;
	pendingCellsByFrame.delete(frame);
	frame.contentWindow.postMessage(
		{ type: "bk:marimo-update-cells", cells: pending },
		"*",
	);
}

function wireFrameLoad(frame: HTMLIFrameElement): void {
	if (frame.contentWindow) {
		frameByWindow.set(frame.contentWindow, frame);
	}
	if (frame.dataset.bkMarimoLoadWired === "true") return;
	frame.dataset.bkMarimoLoadWired = "true";
	frame.addEventListener("load", () => {
		if (frame.contentWindow) {
			frameByWindow.set(frame.contentWindow, frame);
		}
		bkBroadcastTheme(frame.contentWindow);
		flushPendingCells(frame);
	});
}

function hydrateMarimoFrame(frame: HTMLIFrameElement): void {
	const srcdoc = frame.getAttribute("data-bk-marimo-srcdoc");
	if (!srcdoc) return;
	frame.removeAttribute("data-bk-marimo-srcdoc");
	frame.setAttribute("srcdoc", srcdoc);
	wireFrameLoad(frame);
}

export function bkPushCellsToMarimoFrame(
	targetIframe: HTMLIFrameElement,
	cells: string[],
	sourceIframe?: HTMLIFrameElement | null,
): void {
	if (targetIframe.hasAttribute("data-bk-marimo-srcdoc")) {
		const nextSrcdoc =
			sourceIframe?.getAttribute("data-bk-marimo-srcdoc") ??
			sourceIframe?.getAttribute("srcdoc");
		if (nextSrcdoc) {
			targetIframe.setAttribute("data-bk-marimo-srcdoc", nextSrcdoc);
			pendingCellsByFrame.delete(targetIframe);
			return;
		}
	}
	if (targetIframe.contentWindow) {
		pendingCellsByFrame.delete(targetIframe);
		targetIframe.contentWindow.postMessage(
			{ type: "bk:marimo-update-cells", cells },
			"*",
		);
	} else {
		pendingCellsByFrame.set(targetIframe, cells);
	}
}

function renderHostMarimoIslands(stage: Element, cells: string[]): void {
	bootStartAt = performance.now();
	ensureMarimoTicker();
	const frag = document.createDocumentFragment();
	for (let i = 0; i < cells.length; i++) {
		const code = cells[i];
		const island = document.createElement("marimo-island");
		island.setAttribute("data-app-id", "main");
		island.setAttribute("data-reactive", "true");
		const out = document.createElement("marimo-cell-output");
		if (i === 0) {
			const loading = document.createElement("div");
			loading.className = "bk-marimo-loading";
			loading.setAttribute("role", "status");
			loading.setAttribute("aria-live", "polite");
			loading.innerHTML = `<div class="bk-marimo-loading-row"><span class="bk-marimo-spinner" aria-hidden="true"></span><span class="bk-marimo-loading-label">Updating interactive cells</span><span class="bk-marimo-timer">0 ms</span></div><div class="bk-marimo-skeleton" aria-hidden="true"><span class="bk-marimo-skel-line bk-marimo-skel-line--lg"></span><span class="bk-marimo-skel-line bk-marimo-skel-line--md"></span></div>`;
			out.appendChild(loading);
		} else {
			const loading = document.createElement("span");
			loading.className = "bk-marimo-loading bk-marimo-loading--sibling";
			loading.hidden = true;
			out.appendChild(loading);
		}
		const codeEl = document.createElement("marimo-cell-code");
		codeEl.setAttribute("hidden", "");
		codeEl.textContent = encodeURIComponent(code);
		island.appendChild(out);
		island.appendChild(codeEl);
		frag.appendChild(island);
	}
	stage.replaceChildren(frag);
}

function applyDevUpdates(updates: MarimoDevUpdate[]): void {
	if (!Array.isArray(updates) || updates.length === 0) return;
	const islands = Array.from(
		document.querySelectorAll<HTMLElement>(".bk-marimo-island[data-bk-src]"),
	);
	if (islands.length === 0) return;

	let needsHostReinit = false;

	for (const update of updates) {
		const srcSet = new Set(update.srcs || []);
		for (const island of islands) {
			const src = island.getAttribute("data-bk-src") || "";
			if (srcSet.size > 0 && !srcSet.has(src)) continue;
			if (island.getAttribute("data-marimo-hash") === update.hash) continue;

			island.setAttribute("data-marimo-hash", update.hash);
			const dataScript = island.querySelector<HTMLScriptElement>(
				"script.bk-marimo-cells-data",
			);
			if (dataScript) {
				dataScript.textContent = JSON.stringify(update.cells);
			}
			if (typeof update.highlightedHtml === "string") {
				const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
				const sourceBody = sourceEl?.querySelector<HTMLElement>(
					".bk-marimo-source-body",
				);
				if (sourceEl && sourceBody) {
					const activeView =
						sourceEl.getAttribute("data-marimo-view") || "cells";
					sourceBody.innerHTML = update.highlightedHtml;
					const panels = sourceBody.querySelectorAll<HTMLElement>(
						"[data-marimo-panel]",
					);
					const hasTarget = Array.from(panels).some(
						(p) => p.getAttribute("data-marimo-panel") === activeView,
					);
					const resolvedView = hasTarget ? activeView : "full";
					sourceEl.setAttribute("data-marimo-view", resolvedView);
					panels.forEach((panel) => {
						panel.hidden =
							panel.getAttribute("data-marimo-panel") !== resolvedView;
					});
					if (sourceEl.getAttribute("data-marimo-expanded") === "true") {
						sourceBody
							.querySelectorAll<HTMLElement>(".bk-marimo-cell-card")
							.forEach((card) => {
								setCellFoldedState(card, true);
							});
					}
					updateSourceExpandButton(sourceEl);
					const statsEl = sourceEl.querySelector<HTMLElement>(
						".bk-marimo-source-stats",
					);
					if (statsEl && typeof update.sourceStats === "string") {
						statsEl.textContent = update.sourceStats;
					}
				}
			}

			const mode = island.getAttribute("data-marimo-mode");
			if (mode === "isolated") {
				const iframe = island.querySelector<HTMLIFrameElement>(
					"iframe.bk-marimo-frame",
				);
				if (iframe) {
					if (iframe.hasAttribute("data-bk-marimo-srcdoc")) {
						pendingCellsByFrame.set(iframe, update.cells);
					} else {
						bkPushCellsToMarimoFrame(iframe, update.cells);
					}
				}
			} else {
				const stage = island.querySelector(".bk-marimo-stage");
				if (stage) {
					renderHostMarimoIslands(stage, update.cells);
					needsHostReinit = true;
				}
			}
		}
	}

	if (needsHostReinit) {
		unifiedUpdateQueue = unifiedUpdateQueue.then(async () => {
			try {
				const mod = await loadMarimoModule();
				const canReplace =
					typeof mod.canReplaceApp === "function" && mod.canReplaceApp();
				if (hasActiveApp && !canReplace && typeof mod.stopApp === "function") {
					await mod.stopApp().catch(() => {});
				}
				hasActiveApp = true;
				if (typeof mod.initialize === "function") {
					await mod.initialize();
				}
				syncMarimoTheme();
			} catch (err) {
				console.error("Failed to hot-update Marimo cells:", err);
			}
		});
	}
}

const MARIMO_COPY_ICON =
	'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const MARIMO_CELL_COPY_ICON =
	'<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const MARIMO_CHECK_ICON =
	'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

async function copyTextToClipboard(text: string): Promise<boolean> {
	if (navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall back to textarea copy when clipboard API lacks focus or permission.
		}
	}
	try {
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		document.body.appendChild(ta);
		ta.select();
		const ok = document.execCommand("copy");
		document.body.removeChild(ta);
		return ok;
	} catch {
		return false;
	}
}

function updateSourceExpandButton(sourceEl: HTMLElement): void {
	const expandBtn = sourceEl.querySelector<HTMLButtonElement>(
		".bk-marimo-expand-btn",
	);
	if (!expandBtn) return;
	const isExpanded = sourceEl.getAttribute("data-marimo-expanded") === "true";
	const view = sourceEl.getAttribute("data-marimo-view") || "full";
	const isCells = view === "cells";
	expandBtn.setAttribute("aria-pressed", isExpanded ? "true" : "false");
	const labelEl = expandBtn.querySelector("span");
	if (labelEl) {
		labelEl.textContent = isExpanded
			? isCells
				? "Collapse all"
				: "Collapse"
			: isCells
				? "Expand all"
				: "Expand";
	}
	expandBtn.title = isExpanded ? "Collapse code height" : "Expand all code";
}

function setCellFoldedState(card: HTMLElement, expanded: boolean): void {
	const lineCount = Number(card.getAttribute("data-marimo-cell-lines") || "0");
	const moreBtn = card.querySelector<HTMLButtonElement>(".bk-marimo-cell-more");
	if (!moreBtn || !Number.isFinite(lineCount) || lineCount <= 18) return;
	card.classList.toggle("is-folded", !expanded);
	moreBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
	const hiddenLines = lineCount - 14;
	moreBtn.textContent = expanded
		? "Show less"
		: `Show all ${lineCount} lines (${hiddenLines} more)`;
}

function wireMarimoSourceControls(): void {
	document.addEventListener("click", async (event) => {
		const target = event.target as HTMLElement | null;
		if (!target) return;

		const toggleBtn = target.closest?.(
			".bk-marimo-code-toggle",
		) as HTMLButtonElement | null;
		if (toggleBtn) {
			const island = toggleBtn.closest(".bk-marimo-island");
			const sourceEl = island?.querySelector<HTMLElement>(".bk-marimo-source");
			if (!sourceEl) return;
			const nextOpen = sourceEl.hidden;
			sourceEl.hidden = !nextOpen;
			toggleBtn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
			return;
		}

		const viewBtn = target.closest?.(
			".bk-marimo-view-btn",
		) as HTMLButtonElement | null;
		if (viewBtn) {
			const sourceEl = viewBtn.closest<HTMLElement>(".bk-marimo-source");
			const nextView = viewBtn.getAttribute("data-marimo-view-target");
			if (!sourceEl || !nextView) return;
			sourceEl.setAttribute("data-marimo-view", nextView);
			sourceEl
				.querySelectorAll<HTMLButtonElement>(".bk-marimo-view-btn")
				.forEach((btn) => {
					const active =
						btn.getAttribute("data-marimo-view-target") === nextView;
					btn.classList.toggle("is-active", active);
					btn.setAttribute("aria-pressed", active ? "true" : "false");
				});
			sourceEl
				.querySelectorAll<HTMLElement>("[data-marimo-panel]")
				.forEach((panel) => {
					panel.hidden = panel.getAttribute("data-marimo-panel") !== nextView;
				});
			updateSourceExpandButton(sourceEl);
			return;
		}

		const expandBtn = target.closest?.(
			".bk-marimo-expand-btn",
		) as HTMLButtonElement | null;
		if (expandBtn) {
			const sourceEl = expandBtn.closest<HTMLElement>(".bk-marimo-source");
			if (!sourceEl) return;
			const nextExpanded =
				sourceEl.getAttribute("data-marimo-expanded") !== "true";
			if (nextExpanded) {
				sourceEl.setAttribute("data-marimo-expanded", "true");
			} else {
				sourceEl.removeAttribute("data-marimo-expanded");
			}
			sourceEl
				.querySelectorAll<HTMLElement>(".bk-marimo-cell-card")
				.forEach((card) => {
					setCellFoldedState(card, nextExpanded);
					if (nextExpanded) {
						card.classList.remove("is-collapsed");
						const body = card.querySelector<HTMLElement>(
							".bk-marimo-cell-body",
						);
						const cellToggle = card.querySelector<HTMLButtonElement>(
							".bk-marimo-cell-toggle",
						);
						if (body) body.hidden = false;
						if (cellToggle) cellToggle.setAttribute("aria-expanded", "true");
					}
				});
			updateSourceExpandButton(sourceEl);
			return;
		}

		const cellToggle = target.closest?.(
			".bk-marimo-cell-toggle",
		) as HTMLButtonElement | null;
		if (cellToggle) {
			const card = cellToggle.closest<HTMLElement>(".bk-marimo-cell-card");
			const body = card?.querySelector<HTMLElement>(".bk-marimo-cell-body");
			if (!card || !body) return;
			const nextOpen = body.hidden;
			body.hidden = !nextOpen;
			card.classList.toggle("is-collapsed", !nextOpen);
			cellToggle.setAttribute("aria-expanded", nextOpen ? "true" : "false");
			return;
		}

		const cellMore = target.closest?.(
			".bk-marimo-cell-more",
		) as HTMLButtonElement | null;
		if (cellMore) {
			const card = cellMore.closest<HTMLElement>(".bk-marimo-cell-card");
			if (!card) return;
			const nextExpanded = card.classList.contains("is-folded");
			setCellFoldedState(card, nextExpanded);
			return;
		}

		const cellCopy = target.closest?.(
			".bk-marimo-cell-copy",
		) as HTMLButtonElement | null;
		if (cellCopy) {
			const card = cellCopy.closest<HTMLElement>(".bk-marimo-cell-card");
			const codeEl = card?.querySelector<HTMLElement>("pre > code");
			if (!codeEl) return;
			const copied = await copyTextToClipboard(codeEl.textContent || "");
			if (!copied) return;
			cellCopy.innerHTML = `${MARIMO_CHECK_ICON}<span>Copied</span>`;
			cellCopy.classList.add("copied");
			setTimeout(() => {
				cellCopy.innerHTML = `${MARIMO_CELL_COPY_ICON}<span>Copy</span>`;
				cellCopy.classList.remove("copied");
			}, 2000);
			return;
		}

		const copyBtn = target.closest?.(
			".bk-marimo-copy-btn",
		) as HTMLButtonElement | null;
		if (copyBtn) {
			const sourceEl = copyBtn.closest<HTMLElement>(".bk-marimo-source");
			if (!sourceEl) return;
			const activePanel =
				sourceEl.querySelector<HTMLElement>(
					"[data-marimo-panel]:not([hidden])",
				) || sourceEl.querySelector<HTMLElement>(".bk-marimo-source-body");
			if (!activePanel) return;
			const codeBlocks = Array.from(activePanel.querySelectorAll("pre > code"));
			const text =
				codeBlocks.length > 0
					? codeBlocks.map((el) => el.textContent || "").join("\n\n")
					: activePanel.textContent || "";
			const copied = await copyTextToClipboard(text);
			if (!copied) return;
			copyBtn.innerHTML = `${MARIMO_CHECK_ICON}<span>Copied</span>`;
			copyBtn.classList.add("copied");
			setTimeout(() => {
				copyBtn.innerHTML = `${MARIMO_COPY_ICON}<span>Copy</span>`;
				copyBtn.classList.remove("copied");
			}, 2000);
		}
	});
}

export function bkWireMarimoIslands(): void {
	if (frameBridgeWired) return;
	frameBridgeWired = true;
	wireMarimoSourceControls();
	if (
		document.querySelector(
			'meta[name="bk-marimo-prewarm"], .bk-marimo-island, marimo-island',
		)
	) {
		ensureMarimoServiceWorker();
	}
	wireMarimoEventCoalescer();
	window.addEventListener("message", (event) => {
		const data = event.data;
		if (!data || typeof data !== "object") return;
		if (data.type === "bk:marimo-resize" && typeof data.frameId === "string") {
			const h = Number(data.height);
			if (!Number.isFinite(h) || h <= 0) return;
			const frame = findMarimoFrame(event.source, data.frameId);
			if (frame) {
				frame.style.height = `${Math.max(80, Math.min(6000, Math.ceil(h)))}px`;
			}
		} else if (data.type === "bk:request-theme" && event.source) {
			const frame = findMarimoFrame(event.source);
			if (frame) {
				bkBroadcastTheme(event.source as Window);
				flushPendingCells(frame);
			}
		}
	});
	window.addEventListener("bk-marimo-update", (event) => {
		const detail = (event as CustomEvent<{ updates?: MarimoDevUpdate[] }>)
			.detail;
		if (detail?.updates) {
			applyDevUpdates(detail.updates);
		}
	});
}

export async function bkPrepareMarimoForSwap(): Promise<void> {
	if (!loadedModule || !hasActiveApp) return;
	hasActiveApp = false;
	if (typeof loadedModule.stopApp === "function") {
		await loadedModule.stopApp().catch(() => {});
	}
}

export async function bkInitMarimoIslands(): Promise<void> {
	marimoLazyObs?.disconnect();
	marimoLazyObs = null;

	const frames = Array.from(
		document.querySelectorAll<HTMLIFrameElement>("iframe.bk-marimo-frame"),
	);
	const hasFrames = frames.length > 0;
	const islands = Array.from(document.querySelectorAll("marimo-island"));

	if (hasFrames || islands.length > 0) {
		ensureMarimoServiceWorker();
	}
	if (islands.length > 0 && document.querySelector(".bk-marimo-loading")) {
		bootStartAt = performance.now();
		ensureMarimoTicker();
	}

	for (const frame of frames) {
		wireFrameLoad(frame);
	}

	const lazyFrames = frames.filter((f) =>
		f.hasAttribute("data-bk-marimo-srcdoc"),
	);
	if (lazyFrames.length > 0) {
		if (typeof IntersectionObserver !== "undefined") {
			marimoLazyObs = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (!entry.isIntersecting) continue;
						const frame = entry.target as HTMLIFrameElement;
						marimoLazyObs?.unobserve(frame);
						hydrateMarimoFrame(frame);
					}
				},
				{ rootMargin: "900px 0px" },
			);
			for (const frame of lazyFrames) {
				marimoLazyObs.observe(frame);
			}
		} else {
			for (const frame of lazyFrames) {
				hydrateMarimoFrame(frame);
			}
		}
	}

	if (hasFrames || islands.length > 0) {
		wireThemeObserver();
		syncMarimoTheme();
		if (hasFrames) bkBroadcastTheme();
	}

	if (islands.length === 0) {
		if (loadedModule?.stopApp && hasActiveApp) {
			await loadedModule.stopApp().catch(() => {});
			hasActiveApp = false;
		}
		if (
			!prewarmScheduled &&
			document.querySelector('meta[name="bk-marimo-prewarm"]')
		) {
			prewarmScheduled = true;
			ensureMarimoServiceWorker();
			const schedule =
				window.requestIdleCallback || ((fn: () => void) => setTimeout(fn, 150));
			schedule(() => {
				// Warm HTTP/SW cache for the islands entry without evaluating ~190 JS modules into V8 RAM.
				const { cssUrl, jsUrl } = getMarimoAssetUrls();
				if (
					!document.querySelector(`link[rel="modulepreload"][href="${jsUrl}"]`)
				) {
					const link = document.createElement("link");
					link.rel = "modulepreload";
					link.href = jsUrl;
					link.crossOrigin = "anonymous";
					document.head.appendChild(link);
				}
				if (!document.querySelector(`link[rel="preload"][href="${cssUrl}"]`)) {
					const cssLink = document.createElement("link");
					cssLink.rel = "preload";
					cssLink.as = "style";
					cssLink.href = cssUrl;
					cssLink.crossOrigin = "anonymous";
					document.head.appendChild(cssLink);
				}
			});
		}
		return;
	}

	const generation = ++initGeneration;
	const wasAlreadyLoaded = loadedModule !== null;
	const hadInFlightImport = marimoModulePromise !== null;
	try {
		setBootLoaderStage(
			wasAlreadyLoaded ? "Starting Python kernel" : "Loading Python runtime",
		);
		const mod = await loadMarimoModule();
		if (generation !== initGeneration) return;
		setBootLoaderStage("Loading packages & starting cells");
		hasActiveApp = true;
		const needsInit =
			wasAlreadyLoaded || hadInFlightImport || !firstImportHadIslands;
		if (needsInit && typeof mod.initialize === "function") {
			// Yield one frame so PJAX page swaps paint immediately before Marimo mounts islands.
			if (wasAlreadyLoaded && typeof requestAnimationFrame === "function") {
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => resolve()),
				);
				if (generation !== initGeneration) return;
			}
			await mod.initialize();
		}
		syncMarimoTheme();
	} catch (err) {
		console.error("Failed to initialize Marimo islands:", err);
		document.querySelectorAll(".bk-marimo-loading").forEach((el) => {
			const lbl = el.querySelector(".bk-marimo-loading-label");
			if (lbl) {
				lbl.textContent = "Unable to load interactive lab.";
			} else {
				el.textContent = "Unable to load interactive lab.";
			}
			el.classList.add("bk-marimo-error");
		});
	}
}
