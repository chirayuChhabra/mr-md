import type { EditorView } from "@codemirror/view";
import { buildMarimoIframeDoc } from "../iframe.js";
import {
	analyzePythonCell,
	extractMarimoCellInfos,
	hashMarimoCells,
	type MarimoCellInfo,
	serializeMarimoNotebook,
	stripDuplicateImportsFromCell,
	validatePythonSyntax,
} from "../python-analyzer.js";
import { MARIMO_SW_FILENAME } from "../sw.js";
import {
	MARIMO_BK_UI_CSS,
	MARIMO_ISLANDS_VERSION,
	resolveMarimoAssetUrls,
} from "../theme.js";
import { createMarimoCellEditor } from "./cm-editor.js";

function bkBroadcastTheme(targetWindow?: Window | null): void {
	const root = document.documentElement;
	const styles = getComputedStyle(root);
	const state = {
		theme: root.dataset.theme || "light",
		palette: root.dataset.palette || "ink",
		ui: root.dataset.ui || "standard",
		colors: {
			bg: styles.getPropertyValue("--bg").trim(),
			paper: styles.getPropertyValue("--paper").trim(),
			line: styles.getPropertyValue("--line").trim(),
			"line-strong": styles.getPropertyValue("--line-strong").trim(),
			text: styles.getPropertyValue("--ink").trim(),
			"text-light": styles.getPropertyValue("--muted").trim(),
			accent: styles.getPropertyValue("--accent").trim(),
			"accent-soft": styles.getPropertyValue("--accent-soft").trim(),
			"accent-fg": styles.getPropertyValue("--accent-foreground").trim(),
		},
		fonts: {
			sans: styles.getPropertyValue("--font-sans").trim(),
			display: styles.getPropertyValue("--font-display").trim(),
			mono: styles.getPropertyValue("--font-mono").trim(),
		},
	};
	if (targetWindow) {
		targetWindow.postMessage({ type: "bk:theme-sync", state }, "*");
	} else {
		document
			.querySelectorAll<HTMLIFrameElement>("iframe.bk-marimo-frame")
			.forEach((iframe) => {
				if (iframe.contentWindow) {
					iframe.contentWindow.postMessage(
						{ type: "bk:theme-sync", state },
						"*",
					);
				}
			});
	}
}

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

interface MarimoNotebookState {
	originalCells: string[];
	originalCellInfos: MarimoCellInfo[];
	originalFullSource: string;
	originalStatsText: string;
	hasCellSplit: boolean;
	cellEditors: Map<HTMLElement, EditorView>;
	fullEditor: EditorView | null;
	fullSyncedFromCells: boolean;
	fullEditedDirectly: boolean;
	lastExecutedHash: string;
	sourceBodyRef: HTMLElement | null;
}

const notebookStates = new WeakMap<HTMLElement, MarimoNotebookState>();
const capturedRuntimeCells = new WeakMap<HTMLElement, string[]>();

function readDomMarimoCells(block: HTMLElement): string[] {
	const dataScript = block.querySelector<HTMLScriptElement>(
		"script.bk-marimo-cells-data",
	);
	if (dataScript?.textContent) {
		try {
			const parsed = JSON.parse(dataScript.textContent);
			if (Array.isArray(parsed)) {
				return parsed.map((c) => String(c || "pass"));
			}
		} catch {
			// Fall back to DOM cell code elements.
		}
	}
	const codeEls = Array.from(block.querySelectorAll("marimo-cell-code"));
	if (codeEls.length === 0) return [];
	return codeEls.map((el) => {
		try {
			return decodeURIComponent(el.textContent || "").trim() || "pass";
		} catch {
			return (el.textContent || "").trim() || "pass";
		}
	});
}

function snapshotAllMarimoBlockCells(): void {
	document
		.querySelectorAll<HTMLElement>(".bk-marimo-island")
		.forEach((block) => {
			const cells = readDomMarimoCells(block);
			if (cells.length > 0) {
				capturedRuntimeCells.set(block, cells);
			}
		});
}

let stageLockSeq = 0;

function createStageSnapshot(stage: Element): HTMLElement | null {
	const existingGhost = stage.querySelector<HTMLElement>(
		":scope > .bk-marimo-stage-ghost",
	);
	if (existingGhost) return existingGhost;
	const islands = stage.querySelectorAll("marimo-island");
	if (islands.length === 0) return null;
	let hasContent = false;
	const ghost = document.createElement("div");
	ghost.className = "bk-marimo-stage-ghost";
	ghost.setAttribute("aria-hidden", "true");
	for (const isl of islands) {
		const out = isl.querySelector(".output");
		if (!out || isl.querySelector(".bk-marimo-loading")) continue;
		hasContent = true;
		const clone = out.cloneNode(true) as HTMLElement;
		const origAll = Array.from(out.querySelectorAll("*"));
		const cloneAll = Array.from(clone.querySelectorAll("*"));
		for (let i = 0; i < origAll.length; i++) {
			const sr = origAll[i].shadowRoot;
			if (!sr) continue;
			const target = cloneAll[i];
			if (!target || target.shadowRoot) continue;
			try {
				const newSr = target.attachShadow({ mode: "open" });
				if ("adoptedStyleSheets" in newSr && sr.adoptedStyleSheets) {
					newSr.adoptedStyleSheets = [...sr.adoptedStyleSheets];
				}
				for (const child of Array.from(sr.childNodes)) {
					newSr.appendChild(child.cloneNode(true));
				}
			} catch {}
		}
		ghost.appendChild(clone);
	}
	return hasContent ? ghost : null;
}

function revealStageBuffer(stageEl: HTMLElement): void {
	stageEl.querySelector(":scope > .bk-marimo-stage-ghost")?.remove();
	stageEl
		.querySelector(":scope > .bk-marimo-stage-buffer.is-buffering")
		?.classList.remove("is-buffering");
}

function scheduleReleaseStageHeight(container: Element): void {
	const stageEl = container.querySelector<HTMLElement>(".bk-marimo-stage");
	if (!stageEl?.dataset.bkLockedHeight) return;
	const gen = stageEl.dataset.bkLockedGen || "";
	const release = () => {
		if (!stageEl.isConnected || stageEl.dataset.bkLockedGen !== gen) return;
		if (
			container.querySelector(
				'marimo-island[data-status="running"], marimo-island[data-status="queued"], .bk-marimo-loading:not(.bk-marimo-error):not([hidden])',
			)
		) {
			return;
		}
		revealStageBuffer(stageEl);
		delete stageEl.dataset.bkLockedHeight;
		delete stageEl.dataset.bkLockedGen;
		stageEl.style.minHeight = "";
	};
	if (typeof requestAnimationFrame === "function") {
		requestAnimationFrame(() => requestAnimationFrame(release));
	} else {
		setTimeout(release, 32);
	}
}

const statusHideTimers = new WeakMap<
	HTMLElement,
	ReturnType<typeof setTimeout>
>();

function formatElapsedMs(ms: number): string {
	const safe = Math.max(0, ms);
	if (safe >= 1000) {
		return `${(safe / 1000).toFixed(1)} s`;
	}
	return `${Math.round(safe)} ms`;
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

function clearStatusPill(container: Element): void {
	const pill = getStatusPill(container);
	if (!pill) return;
	const existing = statusHideTimers.get(pill);
	if (existing !== undefined) {
		clearTimeout(existing);
		statusHideTimers.delete(pill);
	}
	pill.hidden = true;
	delete pill.dataset.state;
	pill.textContent = "";
}

function setStatusPillRunning(container: Element, ms: number): void {
	const pill = getStatusPill(container);
	if (!pill) return;
	const existing = statusHideTimers.get(pill);
	if (existing !== undefined) {
		clearTimeout(existing);
		statusHideTimers.delete(pill);
	}
	if (ms < 120) return;
	pill.hidden = false;
	pill.dataset.state = "running";
	pill.textContent = formatElapsedMs(ms);
}

function setStatusPillDone(container: Element, ms: number): void {
	const pill = getStatusPill(container);
	if (!pill) return;
	const existing = statusHideTimers.get(pill);
	if (existing !== undefined) {
		clearTimeout(existing);
		statusHideTimers.delete(pill);
	}
	pill.hidden = false;
	pill.dataset.state = "done";
	pill.textContent = formatElapsedMs(ms);
	statusHideTimers.set(
		pill,
		setTimeout(() => {
			if (pill.dataset.state === "done") {
				pill.hidden = true;
			}
			statusHideTimers.delete(pill);
		}, 2400),
	);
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
		".bk-marimo-loading:not(.bk-marimo-error) .bk-marimo-timer",
	);
	if (bootTimers.length > 0 && bootStartAt > 0) {
		const text = formatElapsedMs(now - bootStartAt);
		bootTimers.forEach((el) => {
			if (el.textContent !== text) el.textContent = text;
		});
	}
	for (const [container, state] of activeBlockRuns.entries()) {
		if (!container.isConnected) {
			activeBlockRuns.delete(container);
			continue;
		}
		if (!state.wasBoot && !container.querySelector(".bk-marimo-loading")) {
			setStatusPillRunning(container, now - state.startedAt);
		}
	}
	if (bootTimers.length === 0 && activeBlockRuns.size === 0) {
		stopMarimoTicker();
	}
}

function ensureMarimoTicker(): void {
	if (statusTickerTimer !== null) return;
	statusTickerTimer = setInterval(tickMarimoTimers, 100);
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
					activeBlockRuns.set(container, { startedAt: now, wasBoot: hasLoader });
					if (hasLoader) {
						const lbl = container.querySelector<HTMLElement>(
							".bk-marimo-loading:not(.bk-marimo-error) .bk-marimo-loading-label",
						);
						if (lbl) lbl.textContent = "Running Python cells";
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
					if (runState.wasBoot) {
						clearStatusPill(container);
					} else {
						setStatusPillDone(container, now - runState.startedAt);
					}
					// Sync only anywidgets inside the settled container without full-document scans.
					const theme =
						document.documentElement.getAttribute("data-theme") === "dark"
							? "dark"
							: "light";
					container.querySelectorAll("marimo-anywidget").forEach((aw) => {
						syncAnywidgetElement(aw, theme);
					});
					scheduleReleaseStageHeight(container);
				} else if (!stillBusy) {
					scheduleReleaseStageHeight(container);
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
const readyFrames = new WeakSet<HTMLIFrameElement>();
const pendingCellsByFrame = new WeakMap<
	HTMLIFrameElement,
	{ cells: string[]; forceRerun?: boolean }
>();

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
		document.querySelector(
			'meta[name="bk-marimo-cdn-base"][data-bk-dev="true"]',
		),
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

function trimTrailingSlashes(value: string): string {
	let end = value.length;
	while (end > 0 && value.charCodeAt(end - 1) === 47) {
		end--;
	}
	return value.slice(0, end);
}

function trimTrailingNewlines(value: string): string {
	let end = value.length;
	while (
		end > 0 &&
		(value.charCodeAt(end - 1) === 10 || value.charCodeAt(end - 1) === 13)
	) {
		end--;
	}
	return value.slice(0, end);
}

function getMarimoAssetUrls(): { cssUrl: string; jsUrl: string } {
	const rawBase = document
		.querySelector<HTMLMetaElement>('meta[name="bk-marimo-cdn-base"]')
		?.getAttribute("content");
	if (rawBase) {
		const resolvedBase = trimTrailingSlashes(
			new URL(trimTrailingSlashes(rawBase), document.baseURI).href,
		);
		return resolveMarimoAssetUrls(resolvedBase);
	}
	return resolveMarimoAssetUrls();
}

function ensureMarimoStyles(): void {
	const { cssUrl } = getMarimoAssetUrls();
	const existing = document.querySelector<HTMLLinkElement>(
		'link[data-bk-marimo-styles="true"]',
	);
	if (!existing) {
		const link = document.createElement("link");
		link.rel = "stylesheet";
		link.href = cssUrl;
		link.crossOrigin = "anonymous";
		link.dataset.bkMarimoStyles = "true";
		document.head.appendChild(link);
	} else if (existing.href !== cssUrl) {
		existing.href = cssUrl;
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
	const pre = window as unknown as {
		__bkMarimoModulePromise?: Promise<MarimoIslandsModule>;
		__bkMarimoPreloadUrl?: string;
	};
	const preloaded =
		pre.__bkMarimoModulePromise && pre.__bkMarimoPreloadUrl === jsUrl
			? pre.__bkMarimoModulePromise
			: null;
	// Runtime URL import avoids bundler static resolution without eval / new Function.
	marimoModulePromise = (
		preloaded ?? (import(/* @vite-ignore */ jsUrl) as Promise<MarimoIslandsModule>)
	)
		.then((mod) => {
			loadedModule = mod;
			return mod;
		})
		.catch((err) => {
			marimoModulePromise = null;
			pre.__bkMarimoModulePromise = undefined;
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
	if (!source || typeof source !== "object") return undefined;
	const cached = frameByWindow.get(source as Window);
	if (cached?.isConnected && cached.contentWindow === source) {
		if (frameId && cached.dataset.bkMarimoFrame !== frameId) return undefined;
		return cached;
	}
	const frames = document.querySelectorAll<HTMLIFrameElement>(
		"iframe.bk-marimo-frame",
	);
	for (const frame of frames) {
		if (frame.contentWindow) {
			frameByWindow.set(frame.contentWindow, frame);
		}
		if (frame.contentWindow === source) {
			if (frameId && frame.dataset.bkMarimoFrame !== frameId) return undefined;
			return frame;
		}
	}
	return undefined;
}

function flushPendingCells(frame: HTMLIFrameElement): void {
	const pending = pendingCellsByFrame.get(frame);
	if (!pending || !frame.contentWindow) return;
	pendingCellsByFrame.delete(frame);
	frame.contentWindow.postMessage(
		{
			type: "bk:marimo-update-cells",
			cells: pending.cells,
			forceRerun: Boolean(pending.forceRerun),
		},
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
		readyFrames.add(frame);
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
	readyFrames.delete(frame);
	frame.removeAttribute("data-bk-marimo-srcdoc");
	frame.setAttribute("srcdoc", srcdoc);
	wireFrameLoad(frame);
}

export function bkPushCellsToMarimoFrame(
	targetIframe: HTMLIFrameElement,
	cells: string[],
	sourceIframe?: HTMLIFrameElement | null,
	forceRerun = false,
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
		pendingCellsByFrame.set(targetIframe, { cells, forceRerun });
		return;
	}
	if (readyFrames.has(targetIframe) && targetIframe.contentWindow) {
		pendingCellsByFrame.delete(targetIframe);
		targetIframe.contentWindow.postMessage(
			{ type: "bk:marimo-update-cells", cells, forceRerun },
			"*",
		);
	} else {
		pendingCellsByFrame.set(targetIframe, { cells, forceRerun });
	}
}

function renderHostMarimoIslands(stage: Element, cells: string[]): void {
	bootStartAt = performance.now();
	ensureMarimoTicker();
	const parentBlock = stage.closest<HTMLElement>(".bk-marimo-island");
	if (parentBlock) {
		capturedRuntimeCells.set(parentBlock, cells);
	}
	const stageEl = stage as HTMLElement;
	const prevHeight = Math.round(stageEl.getBoundingClientRect().height);
	const ghost = prevHeight > 0 ? createStageSnapshot(stageEl) : null;
	if (prevHeight > 0) {
		stageEl.style.minHeight = `${prevHeight}px`;
		stageEl.dataset.bkLockedHeight = String(prevHeight);
		stageEl.dataset.bkLockedGen = String(++stageLockSeq);
	}
	const loaderHtml = ghost
		? '<span class="bk-marimo-loading bk-marimo-loading--sibling" hidden></span>'
		: '<div class="bk-marimo-loading" role="status" aria-live="polite"><div class="bk-marimo-loading-row"><span class="bk-marimo-spinner" aria-hidden="true"></span><span class="bk-marimo-loading-label">Updating interactive cells</span><span class="bk-marimo-timer">0 ms</span></div><div class="bk-marimo-skeleton" aria-hidden="true"><span class="bk-marimo-skel-line bk-marimo-skel-line--lg"></span><span class="bk-marimo-skel-line bk-marimo-skel-line--md"></span></div></div>';
	// Parse via innerHTML so @marimo-team/islands' constructor classList.add("marimo")
	// upgrades cleanly without triggering createElement's attribute restriction.
	const tmp = document.createElement("div");
	tmp.innerHTML = cells
		.map((_, i) =>
			i === 0
				? `<marimo-island data-app-id="main" data-reactive="true"><marimo-cell-output>${loaderHtml}</marimo-cell-output><marimo-cell-code hidden></marimo-cell-code></marimo-island>`
				: '<marimo-island data-app-id="main" data-reactive="true"><marimo-cell-output><span class="bk-marimo-loading bk-marimo-loading--sibling" hidden></span></marimo-cell-output><marimo-cell-code hidden></marimo-cell-code></marimo-island>',
		)
		.join("");
	const islands = Array.from(tmp.children);
	for (let i = 0; i < islands.length; i++) {
		const codeEl = islands[i].querySelector("marimo-cell-code");
		if (codeEl) codeEl.textContent = encodeURIComponent(cells[i]);
	}
	if (ghost) {
		const buffer = document.createElement("div");
		buffer.className = "bk-marimo-stage-buffer is-buffering";
		buffer.append(...islands);
		stageEl.replaceChildren(ghost, buffer);
	} else {
		stageEl.replaceChildren(...islands);
	}
}

function applyDevUpdates(updates: MarimoDevUpdate[]): void {
	if (!Array.isArray(updates) || updates.length === 0) return;
	const islands = Array.from(
		document.querySelectorAll<HTMLElement>(".bk-marimo-island[data-bk-src]"),
	);
	if (islands.length === 0) return;

	let needsHostReinit = false;
	const updatedHostBlocks: HTMLElement[] = [];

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
					destroyNotebookEditors(island);
					notebookStates.delete(island);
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
					initEditableNotebookForIsland(island);
				}
			}

			const mode = island.getAttribute("data-marimo-mode");
			if (mode === "isolated") {
				const iframe = island.querySelector<HTMLIFrameElement>(
					"iframe.bk-marimo-frame",
				);
				if (iframe) {
					if (iframe.hasAttribute("data-bk-marimo-srcdoc")) {
						pendingCellsByFrame.set(iframe, { cells: update.cells });
					} else {
						bkPushCellsToMarimoFrame(iframe, update.cells);
					}
				}
			} else {
				const stage = island.querySelector(".bk-marimo-stage");
				if (stage) {
					renderHostMarimoIslands(stage, update.cells);
					updatedHostBlocks.push(island);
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
				for (const blk of updatedHostBlocks) {
					scheduleReleaseStageHeight(blk);
				}
			} catch (err) {
				console.error("Failed to hot-update Marimo cells:", err);
				for (const blk of updatedHostBlocks) {
					scheduleReleaseStageHeight(blk);
				}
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

function countLines(text: string): number {
	const trimmed = trimTrailingNewlines(text);
	return trimmed ? trimmed.split(/\r?\n/).length : 0;
}

function escapeHtmlText(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function destroyNotebookEditors(island: HTMLElement): void {
	const state = notebookStates.get(island);
	if (!state) return;
	for (const view of state.cellEditors.values()) {
		view.destroy();
	}
	state.cellEditors.clear();
	if (state.fullEditor) {
		state.fullEditor.destroy();
		state.fullEditor = null;
	}
}

function getCardStaticCode(card: HTMLElement): string {
	return trimTrailingNewlines(
		card.querySelector<HTMLElement>(".bk-code-scroll pre > code")
			?.textContent ?? "",
	);
}

function getCellCode(island: HTMLElement, card: HTMLElement): string {
	const state = notebookStates.get(island);
	const editor = state?.cellEditors.get(card);
	if (editor) {
		return trimTrailingNewlines(editor.state.doc.toString());
	}
	return getCardStaticCode(card);
}

function getCurrentCells(island: HTMLElement): string[] {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	if (!sourceEl) return [];
	const state = notebookStates.get(island);
	if (state?.hasCellSplit) {
		const cards = Array.from(
			sourceEl.querySelectorAll<HTMLElement>(".bk-marimo-cell-card"),
		);
		return cards.map((card) => getCellCode(island, card));
	}
	return [getFullPanelCode(island)];
}

function getFullPanelCode(island: HTMLElement): string {
	const state = notebookStates.get(island);
	if (state?.fullEditor) {
		return trimTrailingNewlines(state.fullEditor.state.doc.toString());
	}
	const fullPanel = island.querySelector<HTMLElement>(
		".bk-marimo-code-panel--full",
	);
	return trimTrailingNewlines(
		fullPanel?.querySelector<HTMLElement>(".bk-code-scroll pre > code")
			?.textContent ?? "",
	);
}

function arraysEqual(a: string[], b: string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

function isNotebookDirty(island: HTMLElement): boolean {
	const state = notebookStates.get(island);
	if (!state) return false;
	if (state.fullEditedDirectly) {
		return getFullPanelCode(island) !== state.originalFullSource;
	}
	return !arraysEqual(getCurrentCells(island), state.originalCells);
}

function setCellError(container: HTMLElement, message: string | null): void {
	const errEl = container.querySelector<HTMLElement>(".bk-marimo-cell-error");
	if (!errEl) return;
	if (message) {
		errEl.textContent = message;
		errEl.hidden = false;
	} else {
		errEl.textContent = "";
		errEl.hidden = true;
	}
}

function clearAllNotebookErrors(sourceEl: HTMLElement): void {
	sourceEl
		.querySelectorAll<HTMLElement>(".bk-marimo-cell-error")
		.forEach((el) => {
			el.textContent = "";
			el.hidden = true;
		});
}

function syncNotebookStatsAndDirty(island: HTMLElement): void {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	const state = notebookStates.get(island);
	if (!sourceEl || !state) return;

	const dirty = isNotebookDirty(island);
	const statsEl = sourceEl.querySelector<HTMLElement>(
		".bk-marimo-source-stats",
	);
	if (statsEl) {
		if (!dirty && state.originalStatsText) {
			statsEl.textContent = state.originalStatsText;
		} else if (state.hasCellSplit) {
			const cards = sourceEl.querySelectorAll<HTMLElement>(
				".bk-marimo-cell-card",
			);
			const cellCount = cards.length;
			const lineCount = state.fullEditedDirectly
				? countLines(getFullPanelCode(island))
				: getCurrentCells(island).reduce(
						(sum, code) => sum + Math.max(1, countLines(code)),
						0,
					);
			const baseStats = `${cellCount} ${cellCount === 1 ? "cell" : "cells"} · ${lineCount} ${lineCount === 1 ? "line" : "lines"}`;
			statsEl.textContent = dirty ? `${baseStats} · Edited` : baseStats;
		} else {
			const lineCount = countLines(getFullPanelCode(island));
			const baseStats = `${lineCount} ${lineCount === 1 ? "line" : "lines"}`;
			statsEl.textContent = dirty ? `${baseStats} · Edited` : baseStats;
		}
	}

	const resetBtn = sourceEl.querySelector<HTMLButtonElement>(
		".bk-marimo-reset-btn",
	);
	if (resetBtn) {
		resetBtn.hidden = !dirty;
	}
	const runBtn =
		sourceEl.querySelector<HTMLButtonElement>(".bk-marimo-run-btn");
	if (runBtn) {
		runBtn.classList.toggle("is-dirty", dirty);
	}
}

function setNotebookRunningUi(
	island: HTMLElement,
	running: boolean,
	triggerCard?: HTMLElement | null,
): void {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	if (!sourceEl) return;
	const runBtn =
		sourceEl.querySelector<HTMLButtonElement>(".bk-marimo-run-btn");
	if (runBtn) {
		runBtn.classList.toggle("is-running", running);
		const label = runBtn.querySelector("span");
		if (label) {
			const isCells = Boolean(
				sourceEl.querySelector(".bk-marimo-code-panel--cells"),
			);
			label.textContent = running ? "Running…" : isCells ? "Run all" : "Run";
		}
	}
	sourceEl
		.querySelectorAll<HTMLButtonElement>(".bk-marimo-cell-run")
		.forEach((btn) => {
			const active = running && Boolean(triggerCard?.contains(btn));
			btn.classList.toggle("is-running", active);
		});
}

function updateCardLineDisplay(card: HTMLElement, code: string): void {
	const lines = Math.max(1, countLines(code));
	card.setAttribute("data-marimo-cell-lines", String(lines));
	const lineLabel = card.querySelector<HTMLElement>(".bk-marimo-cell-lines");
	if (lineLabel) {
		lineLabel.textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
	}
}

function mountCellCardEditor(
	island: HTMLElement,
	card: HTMLElement,
	initialCode?: string,
): EditorView | null {
	const state = notebookStates.get(island);
	if (!state) return null;
	const existing = state.cellEditors.get(card);
	if (existing) return existing;

	const body = card.querySelector<HTMLElement>(".bk-marimo-cell-body");
	const codeScroll = body?.querySelector<HTMLElement>(".bk-code-scroll");
	if (!body || !codeScroll) return null;

	const code = initialCode ?? getCardStaticCode(card);
	let editorHost = body.querySelector<HTMLElement>(".bk-marimo-cell-editor");
	if (!editorHost) {
		editorHost = document.createElement("div");
		editorHost.className = "bk-marimo-cell-editor";
		body.insertBefore(editorHost, codeScroll);
	}
	codeScroll.hidden = true;

	const view = createMarimoCellEditor({
		parent: editorHost,
		initialCode: code,
		onChange: (nextCode) => {
			setCellError(card, null);
			updateCardLineDisplay(card, nextCode);
			state.fullSyncedFromCells = false;
			state.fullEditedDirectly = false;
			syncNotebookStatsAndDirty(island);
		},
		onRun: (advance) => {
			void runMarimoNotebook(island, card, advance);
		},
		onFocus: () => {
			if (card.classList.contains("is-folded")) {
				setCellFoldedState(card, true);
			}
		},
	});
	state.cellEditors.set(card, view);
	return view;
}

function mountFullPanelEditor(
	island: HTMLElement,
	initialCode?: string,
): EditorView | null {
	const state = notebookStates.get(island);
	const fullPanel = island.querySelector<HTMLElement>(
		".bk-marimo-code-panel--full",
	);
	if (!state || !fullPanel) return null;
	if (state.fullEditor) return state.fullEditor;

	const codeScroll = fullPanel.querySelector<HTMLElement>(".bk-code-scroll");
	if (!codeScroll) return null;
	const code =
		initialCode ??
		trimTrailingNewlines(
			codeScroll.querySelector<HTMLElement>("pre > code")?.textContent ?? "",
		);

	let editorHost = fullPanel.querySelector<HTMLElement>(
		".bk-marimo-cell-editor",
	);
	if (!editorHost) {
		editorHost = document.createElement("div");
		editorHost.className = "bk-marimo-cell-editor";
		fullPanel.insertBefore(editorHost, codeScroll);
	}
	codeScroll.hidden = true;

	const view = createMarimoCellEditor({
		parent: editorHost,
		initialCode: code,
		onChange: () => {
			setCellError(fullPanel, null);
			if (state.hasCellSplit) {
				state.fullEditedDirectly = true;
			}
			syncNotebookStatsAndDirty(island);
		},
		onRun: () => {
			void runMarimoNotebook(island, null, false);
		},
	});
	state.fullEditor = view;
	return view;
}

function ensureVisibleEditorsMounted(island: HTMLElement): void {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	if (
		!sourceEl ||
		sourceEl.hidden ||
		sourceEl.getAttribute("data-marimo-editable") !== "true"
	) {
		return;
	}
	const state = initEditableNotebookForIsland(island);
	if (!state) return;
	const activeView = sourceEl.getAttribute("data-marimo-view") || "full";
	if (activeView === "cells" && state.hasCellSplit) {
		sourceEl
			.querySelectorAll<HTMLElement>(".bk-marimo-cell-card")
			.forEach((card) => {
				mountCellCardEditor(island, card);
			});
	} else {
		mountFullPanelEditor(island);
	}
}

function initEditableNotebookForIsland(
	island: HTMLElement,
): MarimoNotebookState | null {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	if (
		sourceEl?.getAttribute("data-marimo-editable") !== "true" ||
		island.querySelector(".bk-phone-sim-notice") ||
		document.documentElement.hasAttribute("data-phone-app")
	) {
		return null;
	}
	const sourceBody = sourceEl.querySelector<HTMLElement>(
		".bk-marimo-source-body",
	);
	if (!sourceBody) return null;

	const existing = notebookStates.get(island);
	if (existing && existing.sourceBodyRef === sourceBody) {
		return existing;
	}
	if (existing) {
		destroyNotebookEditors(island);
	}

	const cards = Array.from(
		sourceEl.querySelectorAll<HTMLElement>(".bk-marimo-cell-card"),
	);
	const hasCellSplit = Boolean(
		sourceEl.querySelector(".bk-marimo-code-panel--cells"),
	);
	const originalFullSource = trimTrailingNewlines(
		sourceEl.querySelector<HTMLElement>(
			".bk-marimo-code-panel--full pre > code",
		)?.textContent ?? "",
	);
	const originalCells = hasCellSplit
		? cards.map((card) => getCardStaticCode(card))
		: [originalFullSource];
	const originalCellInfos: MarimoCellInfo[] = hasCellSplit
		? extractMarimoCellInfos(originalFullSource)
		: [];
	const originalStatsText =
		sourceEl
			.querySelector<HTMLElement>(".bk-marimo-source-stats")
			?.textContent?.trim() || "";

	const state: MarimoNotebookState = {
		originalCells,
		originalCellInfos,
		originalFullSource,
		originalStatsText,
		hasCellSplit,
		cellEditors: new Map(),
		fullEditor: null,
		fullSyncedFromCells: true,
		fullEditedDirectly: false,
		lastExecutedHash: hashMarimoCells(
			originalCells.map((c) => (c.trim() ? c : "pass")),
		),
		sourceBodyRef: sourceBody,
	};
	notebookStates.set(island, state);
	return state;
}

function initAllEditableMarimoNotebooks(): void {
	document
		.querySelectorAll<HTMLElement>(".bk-marimo-island")
		.forEach((island) => {
			const state = initEditableNotebookForIsland(island);
			if (state) {
				ensureVisibleEditorsMounted(island);
			}
		});
}

function renumberCellCards(island: HTMLElement): void {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	if (!sourceEl) return;
	const cards = Array.from(
		sourceEl.querySelectorAll<HTMLElement>(".bk-marimo-cell-card"),
	);
	const total = cards.length;
	cards.forEach((card, idx) => {
		card.setAttribute("data-marimo-cell-index", String(idx));
		const idxEl = card.querySelector<HTMLElement>(".bk-marimo-cell-index");
		if (idxEl) {
			const existing = idxEl.textContent || "";
			const dotIdx = existing.indexOf(" · ");
			const suffix = dotIdx !== -1 ? existing.slice(dotIdx) : "";
			idxEl.textContent = `Cell ${idx + 1}${suffix}`;
		}
		card
			.querySelector<HTMLButtonElement>(".bk-marimo-cell-run")
			?.setAttribute("aria-label", `Run Cell ${idx + 1}`);
		card
			.querySelector<HTMLButtonElement>(".bk-marimo-cell-copy")
			?.setAttribute("aria-label", `Copy Cell ${idx + 1}`);
		const delBtn = card.querySelector<HTMLButtonElement>(
			".bk-marimo-cell-delete",
		);
		if (delBtn) {
			delBtn.setAttribute("aria-label", `Delete Cell ${idx + 1}`);
			delBtn.hidden = total <= 1;
		}
	});
}

function formatCellIoList(items: string[], prefix: string): string {
	const visible = items.slice(0, 3);
	const suffix = items.length > 3 ? ` +${items.length - 3}` : "";
	return `${prefix} ${visible.join(", ")}${suffix}`;
}

function createMarimoCellCardElement(
	idx: number,
	cell: Partial<MarimoCellInfo> & { code: string },
	total: number,
): HTMLElement {
	const code = cell.code;
	const lines = Math.max(1, countLines(code));
	const titleText = cell.name
		? `Cell ${idx + 1} · ${cell.name}`
		: `Cell ${idx + 1}`;
	const badges: string[] = [];
	if (cell.isAsync) {
		badges.push('<span class="bk-marimo-cell-tag">async</span>');
	}
	if (cell.hideCode) {
		badges.push('<span class="bk-marimo-cell-tag">hidden</span>');
	}
	if (cell.inputs && cell.inputs.length > 0) {
		badges.push(
			`<span class="bk-marimo-io bk-marimo-io--in" title="${escapeHtmlText(`Reads: ${cell.inputs.join(", ")}`)}">${escapeHtmlText(formatCellIoList(cell.inputs, "←"))}</span>`,
		);
	}
	if (cell.outputs && cell.outputs.length > 0) {
		badges.push(
			`<span class="bk-marimo-io bk-marimo-io--out" title="${escapeHtmlText(`Exports: ${cell.outputs.join(", ")}`)}">${escapeHtmlText(formatCellIoList(cell.outputs, "→"))}</span>`,
		);
	}
	const card = document.createElement("div");
	card.className = "bk-marimo-cell-card";
	card.setAttribute("data-marimo-cell-index", String(idx));
	card.setAttribute("data-marimo-cell-lines", String(lines));
	card.innerHTML = `<div class="bk-marimo-cell-header">
  <div class="bk-marimo-cell-header-left">
    <button type="button" class="bk-marimo-cell-toggle" aria-expanded="true" title="Collapse cell">
      <svg class="bk-marimo-cell-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
      <span class="bk-marimo-cell-index">${escapeHtmlText(titleText)}</span>
    </button>
    ${badges.join("\n    ")}
  </div>
  <div class="bk-marimo-cell-header-right">
    <span class="bk-marimo-cell-lines">${lines} ${lines === 1 ? "line" : "lines"}</span>
    <button type="button" class="bk-marimo-cell-run" aria-label="Run Cell ${idx + 1}" title="Run notebook (Cmd/Ctrl+Enter)">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
      <span>Run</span>
    </button>
    <button type="button" class="bk-marimo-cell-copy" aria-label="Copy Cell ${idx + 1}" title="Copy cell">
      ${MARIMO_CELL_COPY_ICON}
      <span>Copy</span>
    </button>
    <button type="button" class="bk-marimo-cell-delete" aria-label="Delete Cell ${idx + 1}" title="Delete cell"${total <= 1 ? " hidden" : ""}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
    </button>
  </div>
</div>
<div class="bk-marimo-cell-body">
  <div class="bk-code-scroll"><pre><code>${escapeHtmlText(code)}</code></pre></div>
  <div class="bk-marimo-cell-error" role="alert" hidden></div>
</div>`;
	return card;
}

function rebuildCellCardsFromCells(
	island: HTMLElement,
	cells: Array<Partial<MarimoCellInfo> & { code: string }>,
): void {
	const state = notebookStates.get(island);
	const cellsPanel = island.querySelector<HTMLElement>(
		".bk-marimo-code-panel--cells",
	);
	if (!state || !cellsPanel) return;

	for (const view of state.cellEditors.values()) {
		view.destroy();
	}
	state.cellEditors.clear();

	const footer = cellsPanel.querySelector<HTMLElement>(
		".bk-marimo-cells-footer",
	);
	for (const el of cellsPanel.querySelectorAll<HTMLElement>(
		".bk-marimo-cell-card",
	)) {
		el.remove();
	}

	const list = cells.length > 0 ? cells : [{ code: "", name: null }];
	list.forEach((cell, idx) => {
		const card = createMarimoCellCardElement(idx, cell, list.length);
		if (footer) {
			cellsPanel.insertBefore(card, footer);
		} else {
			cellsPanel.appendChild(card);
		}
		mountCellCardEditor(island, card, cell.code);
	});
	renumberCellCards(island);
}

function addMarimoCellCard(island: HTMLElement): void {
	const state = initEditableNotebookForIsland(island);
	const cellsPanel = island.querySelector<HTMLElement>(
		".bk-marimo-code-panel--cells",
	);
	if (!state || !cellsPanel) return;

	const existingCount = cellsPanel.querySelectorAll(
		".bk-marimo-cell-card",
	).length;
	const card = createMarimoCellCardElement(
		existingCount,
		{ code: "" },
		existingCount + 1,
	);
	const footer = cellsPanel.querySelector<HTMLElement>(
		".bk-marimo-cells-footer",
	);
	if (footer) {
		cellsPanel.insertBefore(card, footer);
	} else {
		cellsPanel.appendChild(card);
	}
	state.fullSyncedFromCells = false;
	state.fullEditedDirectly = false;
	renumberCellCards(island);
	const view = mountCellCardEditor(island, card, "");
	syncNotebookStatsAndDirty(island);
	view?.focus();
}

async function deleteMarimoCellCard(
	island: HTMLElement,
	card: HTMLElement,
): Promise<void> {
	const state = notebookStates.get(island);
	const cellsPanel = island.querySelector<HTMLElement>(
		".bk-marimo-code-panel--cells",
	);
	if (!state || !cellsPanel) return;
	const cards = Array.from(
		cellsPanel.querySelectorAll<HTMLElement>(".bk-marimo-cell-card"),
	);
	if (cards.length <= 1) return;

	const hadCode = getCellCode(island, card).trim().length > 0;
	const editor = state.cellEditors.get(card);
	if (editor) {
		editor.destroy();
		state.cellEditors.delete(card);
	}
	card.remove();
	state.fullSyncedFromCells = false;
	state.fullEditedDirectly = false;
	renumberCellCards(island);
	syncNotebookStatsAndDirty(island);
	if (hadCode) {
		await runMarimoNotebook(island, null, false);
	}
}

function syncFullEditorFromCells(island: HTMLElement): void {
	const state = notebookStates.get(island);
	if (!state?.hasCellSplit || state.fullSyncedFromCells) return;
	const cells = getCurrentCells(island);
	const nextFull = arraysEqual(cells, state.originalCells)
		? state.originalFullSource
		: serializeMarimoNotebook(cells);
	if (state.fullEditor) {
		const cur = state.fullEditor.state.doc.toString();
		if (cur !== nextFull) {
			state.fullEditor.dispatch({
				changes: { from: 0, to: cur.length, insert: nextFull },
			});
		}
	} else {
		const codeEl = island.querySelector<HTMLElement>(
			".bk-marimo-code-panel--full .bk-code-scroll pre > code",
		);
		if (codeEl) codeEl.textContent = nextFull;
	}
	state.fullSyncedFromCells = true;
	state.fullEditedDirectly = false;
}

function syncCellsFromFullEditor(island: HTMLElement): boolean {
	const state = notebookStates.get(island);
	if (!state?.hasCellSplit || !state.fullEditedDirectly) return true;
	const fullPanel = island.querySelector<HTMLElement>(
		".bk-marimo-code-panel--full",
	);
	const fullText = getFullPanelCode(island);
	const errors = validatePythonSyntax(fullText);
	if (errors.length > 0) {
		if (fullPanel) setCellError(fullPanel, errors.slice(0, 2).join(" · "));
		return false;
	}
	if (fullPanel) setCellError(fullPanel, null);
	const infos = extractMarimoCellInfos(fullText);
	rebuildCellCardsFromCells(island, infos);
	state.fullEditedDirectly = false;
	state.fullSyncedFromCells = true;
	syncNotebookStatsAndDirty(island);
	return true;
}

function getUnifiedBlockUnstrippedCells(block: HTMLElement): string[] {
	const state = notebookStates.get(block);
	if (state) {
		return getCurrentCells(block).map((c) => (c.trim() ? c : "pass"));
	}
	const captured = capturedRuntimeCells.get(block);
	if (captured && captured.length > 0) {
		return captured;
	}
	return readDomMarimoCells(block);
}

function showHostStageError(stage: Element, message: string): void {
	revealStageBuffer(stage as HTMLElement);
	const loadingEl = stage.querySelector<HTMLElement>(".bk-marimo-loading");
	if (loadingEl) {
		loadingEl.classList.add("bk-marimo-error");
		const spinner = loadingEl.querySelector<HTMLElement>(".bk-marimo-spinner");
		if (spinner) spinner.hidden = true;
		const skeleton = loadingEl.querySelector<HTMLElement>(
			".bk-marimo-skeleton",
		);
		if (skeleton) skeleton.hidden = true;
		const lbl = loadingEl.querySelector<HTMLElement>(
			".bk-marimo-loading-label",
		);
		if (lbl) {
			lbl.textContent = message;
		} else {
			loadingEl.textContent = message;
		}
		return;
	}
	const box = document.createElement("div");
	box.className = "bk-marimo-loading bk-marimo-error";
	box.innerHTML = `<div class="bk-marimo-loading-row"><span class="bk-marimo-loading-label">${escapeHtmlText(message)}</span></div>`;
	stage.prepend(box);
}

function getResolvedMarimoAssetBase(): string | undefined {
	const rawBase = document
		.querySelector<HTMLMetaElement>('meta[name="bk-marimo-cdn-base"]')
		?.getAttribute("content");
	if (!rawBase) return undefined;
	return trimTrailingSlashes(
		new URL(trimTrailingSlashes(rawBase), document.baseURI).href,
	);
}

function hasHostCollisionWithOtherBlocks(
	cells: string[],
	otherBlocks: HTMLElement[],
): boolean {
	const otherImports = new Set<string>();
	const otherDefined = new Set<string>();
	for (const block of otherBlocks) {
		for (const cell of getUnifiedBlockUnstrippedCells(block)) {
			const analysis = analyzePythonCell(cell);
			for (const imp of analysis.imports) {
				otherImports.add(imp.normalizedKey);
				for (const b of imp.boundNames) otherDefined.add(b);
			}
			for (const name of analysis.nonImportNames) {
				otherDefined.add(name);
			}
		}
	}
	for (const cell of cells) {
		const analysis = analyzePythonCell(cell);
		for (const name of analysis.nonImportNames) {
			if (otherDefined.has(name)) return true;
		}
		for (const imp of analysis.imports) {
			if (otherImports.has(imp.normalizedKey)) continue;
			if (imp.boundNames.some((b) => otherDefined.has(b))) return true;
		}
	}
	return false;
}

async function promoteUnifiedToIsolatedIframe(
	island: HTMLElement,
	cells: string[],
	triggerCard: HTMLElement | null,
): Promise<void> {
	const stage = island.querySelector<HTMLElement>(".bk-marimo-stage");
	if (!stage) {
		setNotebookRunningUi(island, false);
		return;
	}
	const frameId = `marimo-isolated-${Math.random().toString(36).slice(2, 9)}`;
	const srcdoc = buildMarimoIframeDoc(
		cells,
		frameId,
		getResolvedMarimoAssetBase(),
	);
	const prevHeight = Math.max(
		160,
		Math.round(stage.getBoundingClientRect().height || 240),
	);
	const iframe = document.createElement("iframe");
	iframe.className = "bk-marimo-frame";
	iframe.setAttribute("data-bk-marimo-frame", frameId);
	iframe.title =
		island.querySelector(".bk-marimo-title")?.textContent?.trim() ||
		"Marimo Python embed";
	iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
	iframe.style.width = "100%";
	iframe.style.height = `${prevHeight}px`;
	iframe.style.border = "none";
	iframe.style.display = "block";
	iframe.setAttribute("srcdoc", srcdoc);

	capturedRuntimeCells.delete(island);
	activeBlockRuns.delete(island);
	island.setAttribute("data-marimo-mode", "isolated");
	const nextHash = hashMarimoCells(cells);
	island.setAttribute("data-marimo-hash", nextHash);
	const dataScript = island.querySelector<HTMLScriptElement>(
		"script.bk-marimo-cells-data",
	);
	if (dataScript) {
		dataScript.textContent = JSON.stringify(cells);
	}

	setNotebookRunningUi(island, true, triggerCard);

	stage.replaceChildren(iframe);
	wireFrameLoad(iframe);
	iframe.addEventListener(
		"load",
		() => {
			setNotebookRunningUi(island, false);
		},
		{ once: true },
	);
	bkBroadcastTheme();

	// Re-sync the remaining host app so the moved cells are removed from main.
	await new Promise<void>((resolve) => {
		unifiedUpdateQueue = unifiedUpdateQueue.then(async () => {
			try {
				const mod = await loadMarimoModule();
				if (hasActiveApp && typeof mod.stopApp === "function") {
					await mod.stopApp().catch(() => {});
				}
				const remainingHost = document.querySelectorAll("marimo-island");
				if (remainingHost.length > 0 && typeof mod.initialize === "function") {
					hasActiveApp = true;
					await mod.initialize();
					syncMarimoTheme();
				} else {
					hasActiveApp = false;
				}
			} catch (err) {
				console.error(
					"Failed to re-sync host Marimo app after isolation:",
					err,
				);
			} finally {
				resolve();
			}
		});
	});
}

async function runMarimoNotebook(
	island: HTMLElement,
	triggerCard: HTMLElement | null = null,
	advanceFocus = false,
): Promise<void> {
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	const state = initEditableNotebookForIsland(island);
	if (!sourceEl || !state) return;

	if (advanceFocus && triggerCard) {
		const nextCard = triggerCard.nextElementSibling as HTMLElement | null;
		if (nextCard?.classList.contains("bk-marimo-cell-card")) {
			nextCard.classList.remove("is-collapsed");
			const nextBody = nextCard.querySelector<HTMLElement>(
				".bk-marimo-cell-body",
			);
			if (nextBody) nextBody.hidden = false;
			nextCard
				.querySelector<HTMLButtonElement>(".bk-marimo-cell-toggle")
				?.setAttribute("aria-expanded", "true");
			if (nextCard.classList.contains("is-folded")) {
				setCellFoldedState(nextCard, true);
			}
			mountCellCardEditor(island, nextCard)?.focus();
		}
	}

	const activeView = sourceEl.getAttribute("data-marimo-view") || "full";
	if (activeView === "full" && state.hasCellSplit && state.fullEditedDirectly) {
		if (!syncCellsFromFullEditor(island)) return;
	}

	clearAllNotebookErrors(sourceEl);

	const rawCells = getCurrentCells(island);
	if (state.hasCellSplit) {
		const cards = Array.from(
			sourceEl.querySelectorAll<HTMLElement>(".bk-marimo-cell-card"),
		);
		for (let i = 0; i < cards.length; i++) {
			const errors = validatePythonSyntax(rawCells[i] ?? "");
			if (errors.length > 0) {
				const card = cards[i];
				card.classList.remove("is-collapsed");
				const body = card.querySelector<HTMLElement>(".bk-marimo-cell-body");
				if (body) body.hidden = false;
				card
					.querySelector<HTMLButtonElement>(".bk-marimo-cell-toggle")
					?.setAttribute("aria-expanded", "true");
				if (card.classList.contains("is-folded")) {
					setCellFoldedState(card, true);
				}
				setCellError(card, errors.slice(0, 2).join(" · "));
				return;
			}
		}
	} else {
		const fullPanel = sourceEl.querySelector<HTMLElement>(
			".bk-marimo-code-panel--full",
		);
		const errors = validatePythonSyntax(rawCells[0] ?? "");
		if (errors.length > 0) {
			if (fullPanel) setCellError(fullPanel, errors.slice(0, 2).join(" · "));
			return;
		}
	}

	const executableCells = rawCells.map((c) => (c.trim() ? c : "pass"));
	const nextUnstrippedHash = hashMarimoCells(executableCells);
	const forceRerun = state.lastExecutedHash === nextUnstrippedHash;
	state.lastExecutedHash = nextUnstrippedHash;

	setNotebookRunningUi(island, true, triggerCard);
	const mode = island.getAttribute("data-marimo-mode");

	if (mode === "isolated") {
		island.setAttribute("data-marimo-hash", nextUnstrippedHash);
		const dataScript = island.querySelector<HTMLScriptElement>(
			"script.bk-marimo-cells-data",
		);
		if (dataScript) {
			dataScript.textContent = JSON.stringify(executableCells);
		}
		const iframe = island.querySelector<HTMLIFrameElement>(
			"iframe.bk-marimo-frame",
		);
		if (!iframe) {
			setNotebookRunningUi(island, false);
			return;
		}
		activeBlockRuns.set(island, {
			startedAt: performance.now(),
			wasBoot: false,
		});
		setStatusPillRunning(island, 0);
		ensureMarimoTicker();
		if (iframe.hasAttribute("data-bk-marimo-srcdoc")) {
			pendingCellsByFrame.set(iframe, { cells: executableCells, forceRerun });
			hydrateMarimoFrame(iframe);
		} else {
			bkPushCellsToMarimoFrame(iframe, executableCells, null, forceRerun);
		}
		return;
	}

	// Unified / host runtime: check for top-level name collisions on .py embeds first.
	const unifiedIslands = Array.from(
		document.querySelectorAll<HTMLElement>(
			'.bk-marimo-island:not([data-marimo-mode="isolated"])',
		),
	).filter((el) => !el.querySelector(".bk-phone-sim-notice"));
	const otherUnified = unifiedIslands.filter((el) => el !== island);
	if (
		island.hasAttribute("data-bk-src") &&
		otherUnified.length > 0 &&
		hasHostCollisionWithOtherBlocks(executableCells, otherUnified)
	) {
		await promoteUnifiedToIsolatedIframe(island, executableCells, triggerCard);
		return;
	}

	await new Promise<void>((resolve) => {
		unifiedUpdateQueue = unifiedUpdateQueue.then(async () => {
			try {
				const liveUnified = Array.from(
					document.querySelectorAll<HTMLElement>(
						'.bk-marimo-island:not([data-marimo-mode="isolated"])',
					),
				).filter((el) => !el.querySelector(".bk-phone-sim-notice"));

				const seenImports = new Set<string>();
				const stageUpdates: Array<{ el: HTMLElement; cells: string[] }> = [];

				for (const block of liveUnified) {
					const blockCells =
						block === island
							? executableCells
							: getUnifiedBlockUnstrippedCells(block);
					const strippedCells = blockCells.map((cell) => {
						const analysis = analyzePythonCell(cell);
						const stripped = stripDuplicateImportsFromCell(
							cell,
							analysis,
							seenImports,
						);
						return stripped || "pass";
					});
					const nextBlockHash = hashMarimoCells(strippedCells);
					if (block === island) {
						block.setAttribute("data-marimo-hash", nextBlockHash);
						const dataScript = block.querySelector<HTMLScriptElement>(
							"script.bk-marimo-cells-data",
						);
						if (dataScript) {
							dataScript.textContent = JSON.stringify(strippedCells);
						}
						stageUpdates.push({ el: block, cells: strippedCells });
					} else if (notebookStates.has(block)) {
						const prevCells = capturedRuntimeCells.get(block);
						if (!prevCells || !arraysEqual(prevCells, strippedCells)) {
							block.setAttribute("data-marimo-hash", nextBlockHash);
							const dataScript = block.querySelector<HTMLScriptElement>(
								"script.bk-marimo-cells-data",
							);
							if (dataScript) {
								dataScript.textContent = JSON.stringify(strippedCells);
							}
							stageUpdates.push({ el: block, cells: strippedCells });
						}
					}
				}

				for (const upd of stageUpdates) {
					const stage = upd.el.querySelector(".bk-marimo-stage");
					if (stage) {
						renderHostMarimoIslands(stage, upd.cells);
					}
				}

				const mod = await loadMarimoModule();
				const canReplace =
					!forceRerun &&
					typeof mod.canReplaceApp === "function" &&
					mod.canReplaceApp();
				if (hasActiveApp && !canReplace && typeof mod.stopApp === "function") {
					await mod.stopApp().catch(() => {});
				}
				hasActiveApp = true;
				if (typeof mod.initialize === "function") {
					await mod.initialize();
				}
				syncMarimoTheme();
				for (const upd of stageUpdates) {
					scheduleReleaseStageHeight(upd.el);
				}
			} catch (err) {
				console.error("Failed to run edited Marimo cells:", err);
				activeBlockRuns.delete(island);
				stopMarimoTicker();
				const stage = island.querySelector(".bk-marimo-stage");
				if (stage) {
					const msg =
						err instanceof Error ? err.message : "Failed to run Python cells.";
					showHostStageError(stage, msg);
					scheduleReleaseStageHeight(island);
				}
			} finally {
				setNotebookRunningUi(island, false);
				resolve();
			}
		});
	});
}

async function resetMarimoNotebook(island: HTMLElement): Promise<void> {
	const state = notebookStates.get(island);
	const sourceEl = island.querySelector<HTMLElement>(".bk-marimo-source");
	if (!state || !sourceEl) return;

	clearAllNotebookErrors(sourceEl);
	if (state.hasCellSplit) {
		const cellsToRestore =
			state.originalCellInfos.length === state.originalCells.length
				? state.originalCellInfos
				: state.originalCells.map((code) => ({ code }));
		rebuildCellCardsFromCells(island, cellsToRestore);
		state.fullSyncedFromCells = false;
		state.fullEditedDirectly = false;
		if (state.fullEditor) {
			const cur = state.fullEditor.state.doc.toString();
			if (cur !== state.originalFullSource) {
				state.fullEditor.dispatch({
					changes: {
						from: 0,
						to: cur.length,
						insert: state.originalFullSource,
					},
				});
			}
			state.fullSyncedFromCells = true;
		}
	} else if (state.fullEditor) {
		const cur = state.fullEditor.state.doc.toString();
		if (cur !== state.originalFullSource) {
			state.fullEditor.dispatch({
				changes: {
					from: 0,
					to: cur.length,
					insert: state.originalFullSource,
				},
			});
		}
	}
	syncNotebookStatsAndDirty(island);
	await runMarimoNotebook(island, null, false);
}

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
			const island = toggleBtn.closest<HTMLElement>(".bk-marimo-island");
			const sourceEl = island?.querySelector<HTMLElement>(".bk-marimo-source");
			if (!island || !sourceEl) return;
			const nextOpen = sourceEl.hidden;
			sourceEl.hidden = !nextOpen;
			toggleBtn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
			if (nextOpen) {
				ensureVisibleEditorsMounted(island);
			}
			return;
		}

		const viewBtn = target.closest?.(
			".bk-marimo-view-btn",
		) as HTMLButtonElement | null;
		if (viewBtn) {
			const island = viewBtn.closest<HTMLElement>(".bk-marimo-island");
			const sourceEl = viewBtn.closest<HTMLElement>(".bk-marimo-source");
			const nextView = viewBtn.getAttribute("data-marimo-view-target");
			if (!island || !sourceEl || !nextView) return;
			if (nextView === "full") {
				syncFullEditorFromCells(island);
			} else if (nextView === "cells") {
				syncCellsFromFullEditor(island);
			}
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
			ensureVisibleEditorsMounted(island);
			return;
		}

		const runBtn = target.closest?.(
			".bk-marimo-run-btn",
		) as HTMLButtonElement | null;
		if (runBtn) {
			const island = runBtn.closest<HTMLElement>(".bk-marimo-island");
			if (!island) return;
			void runMarimoNotebook(island, null, false);
			return;
		}

		const resetBtn = target.closest?.(
			".bk-marimo-reset-btn",
		) as HTMLButtonElement | null;
		if (resetBtn) {
			const island = resetBtn.closest<HTMLElement>(".bk-marimo-island");
			if (!island) return;
			void resetMarimoNotebook(island);
			return;
		}

		const cellRunBtn = target.closest?.(
			".bk-marimo-cell-run",
		) as HTMLButtonElement | null;
		if (cellRunBtn) {
			const island = cellRunBtn.closest<HTMLElement>(".bk-marimo-island");
			const card = cellRunBtn.closest<HTMLElement>(".bk-marimo-cell-card");
			if (!island || !card) return;
			void runMarimoNotebook(island, card, false);
			return;
		}

		const addCellBtn = target.closest?.(
			".bk-marimo-add-cell-btn",
		) as HTMLButtonElement | null;
		if (addCellBtn) {
			const island = addCellBtn.closest<HTMLElement>(".bk-marimo-island");
			if (!island) return;
			addMarimoCellCard(island);
			return;
		}

		const deleteCellBtn = target.closest?.(
			".bk-marimo-cell-delete",
		) as HTMLButtonElement | null;
		if (deleteCellBtn) {
			const island = deleteCellBtn.closest<HTMLElement>(".bk-marimo-island");
			const card = deleteCellBtn.closest<HTMLElement>(".bk-marimo-cell-card");
			if (!island || !card) return;
			void deleteMarimoCellCard(island, card);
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
			const island = cellCopy.closest<HTMLElement>(".bk-marimo-island");
			const card = cellCopy.closest<HTMLElement>(".bk-marimo-cell-card");
			if (!island || !card) return;
			const copied = await copyTextToClipboard(getCellCode(island, card));
			if (!copied) return;
			cellCopy.innerHTML = `${MARIMO_CHECK_ICON}<span>Copied</span>`;
			cellCopy.classList.add("copied");
			setTimeout(() => {
				cellCopy.innerHTML = `${MARIMO_CELL_COPY_ICON}<span>Copy</span>`;
				cellCopy.classList.remove("copied");
			}, 2000);
			return;
		}

		const retryBtn = target.closest?.(
			".bk-marimo-retry-btn",
		) as HTMLButtonElement | null;
		if (retryBtn) {
			const loadingEl = retryBtn.closest<HTMLElement>(".bk-marimo-loading");
			if (loadingEl) {
				loadingEl.classList.remove("bk-marimo-error");
				const lbl = loadingEl.querySelector<HTMLElement>(
					".bk-marimo-loading-label",
				);
				if (lbl) lbl.textContent = "Retrying Python runtime";
				const spinner =
					loadingEl.querySelector<HTMLElement>(".bk-marimo-spinner");
				if (spinner) spinner.hidden = false;
				const skeleton = loadingEl.querySelector<HTMLElement>(
					".bk-marimo-skeleton",
				);
				if (skeleton) skeleton.hidden = false;
				retryBtn.remove();
			}
			marimoModulePromise = null;
			loadedModule = null;
			const win = window as unknown as {
				__bkMarimoModulePromise?: Promise<MarimoIslandsModule>;
				__bkMarimoResetPreboot?: () => void;
			};
			win.__bkMarimoModulePromise = undefined;
			win.__bkMarimoResetPreboot?.();
			void bkInitMarimoIslands();
			return;
		}

		const copyBtn = target.closest?.(
			".bk-marimo-copy-btn",
		) as HTMLButtonElement | null;
		if (copyBtn) {
			const island = copyBtn.closest<HTMLElement>(".bk-marimo-island");
			const sourceEl = copyBtn.closest<HTMLElement>(".bk-marimo-source");
			if (!island || !sourceEl) return;
			const activeView = sourceEl.getAttribute("data-marimo-view") || "full";
			let text = "";
			if (activeView === "cells" && notebookStates.get(island)?.hasCellSplit) {
				text = getCurrentCells(island).join("\n\n");
			} else if (notebookStates.has(island)) {
				if (activeView === "full") syncFullEditorFromCells(island);
				text = getFullPanelCode(island);
			} else {
				const activePanel =
					sourceEl.querySelector<HTMLElement>(
						"[data-marimo-panel]:not([hidden])",
					) || sourceEl.querySelector<HTMLElement>(".bk-marimo-source-body");
				if (!activePanel) return;
				const codeBlocks = Array.from(
					activePanel.querySelectorAll("pre > code"),
				);
				text =
					codeBlocks.length > 0
						? codeBlocks.map((el) => el.textContent || "").join("\n\n")
						: activePanel.textContent || "";
			}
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
				const island = frame.closest(".bk-marimo-island");
				const nextH = Math.max(80, Math.min(6000, Math.ceil(h)));
				const curH = parseFloat(frame.style.height) || 0;
				if (island && activeBlockRuns.has(island) && nextH < curH) return;
				frame.style.height = `${nextH}px`;
			}
		} else if (data.type === "bk:request-theme" && event.source) {
			const frame = findMarimoFrame(event.source);
			if (frame) {
				readyFrames.add(frame);
				bkBroadcastTheme(event.source as Window);
				flushPendingCells(frame);
			}
		} else if (data.type === "bk:marimo-retry" && event.source) {
			const frame = findMarimoFrame(
				event.source,
				typeof data.frameId === "string" ? data.frameId : undefined,
			);
			if (frame) {
				const srcdoc = frame.getAttribute("srcdoc");
				if (srcdoc) {
					readyFrames.delete(frame);
					frame.setAttribute("srcdoc", srcdoc);
				}
			}
		} else if (data.type === "bk:marimo-status" && event.source) {
			const frame = findMarimoFrame(
				event.source,
				typeof data.frameId === "string" ? data.frameId : undefined,
			);
			const island = frame?.closest<HTMLElement>(".bk-marimo-island");
			if (island) {
				if (data.status === "running") {
					if (!activeBlockRuns.has(island)) {
						activeBlockRuns.set(island, {
							startedAt: performance.now(),
							wasBoot: false,
						});
						setStatusPillRunning(island, 0);
						ensureMarimoTicker();
					}
					setNotebookRunningUi(island, true);
				} else if (data.status === "idle" || data.status === "error") {
					const runState = activeBlockRuns.get(island);
					activeBlockRuns.delete(island);
					if (runState && data.status === "idle") {
						setStatusPillDone(island, performance.now() - runState.startedAt);
					}
					setNotebookRunningUi(island, false);
				}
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

let snapWarmStarted = false;

async function readIdbSnapshot(key: string): Promise<Uint8Array | null> {
	if (
		typeof window === "undefined" ||
		window.location.origin === "null" ||
		typeof indexedDB === "undefined"
	) {
		return null;
	}
	try {
		const db = await new Promise<IDBDatabase | null>((resolve) => {
			const req = indexedDB.open("bk-marimo-snap-v1", 1);
			req.onupgradeneeded = () => {
				try {
					req.result.createObjectStore("snaps");
				} catch {}
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(null);
			req.onblocked = () => resolve(null);
		});
		if (!db) return null;
		const val = await new Promise<Uint8Array | null>((resolve) => {
			try {
				const tx = db.transaction("snaps", "readonly");
				const getReq = tx.objectStore("snaps").get(key);
				getReq.onsuccess = () => {
					const v = getReq.result as Uint8Array | ArrayBuffer | undefined;
					if (v instanceof Uint8Array && v.byteLength > 1_000_000) {
						resolve(v);
					} else if (v instanceof ArrayBuffer && v.byteLength > 1_000_000) {
						resolve(new Uint8Array(v));
					} else {
						resolve(null);
					}
				};
				getReq.onerror = () => resolve(null);
			} catch {
				resolve(null);
			}
		});
		try {
			db.close();
		} catch {}
		return val;
	} catch {
		return null;
	}
}

function schedulePyodideSnapshotWarm(jsUrl: string, immediate = false): void {
	if (snapWarmStarted) return;
	if (
		typeof window === "undefined" ||
		window.location.origin === "null" ||
		typeof indexedDB === "undefined" ||
		typeof Worker === "undefined"
	) {
		return;
	}
	const conn = (
		navigator as Navigator & {
			connection?: { saveData?: boolean; effectiveType?: string };
		}
	).connection;
	if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || "")) return;
	snapWarmStarted = true;

	const runCapture = () => {
		const exec = async () => {
			try {
				const hasSnap = Boolean(await readIdbSnapshot("warm-v314.0.0"));
				if (hasSnap) return;

				const workerUrl = new URL(
					"./assets/worker-cHYZNFD4.js",
					new URL(jsUrl, document.baseURI),
				).href;
				const isDev = Boolean(
					document.querySelector(
						'meta[name="bk-marimo-cdn-base"][data-bk-dev="true"]',
					),
				);
				const pyodideBase = isDev
					? `${location.origin}/__bk_marimo/pyodide/v314.0.0/full/`
					: "https://cdn.jsdelivr.net/pyodide/v314.0.0/full/";
				const lockUrl = isDev
					? `${location.origin}/__bk_marimo/wasm/pyodide-lock.json?v=${MARIMO_ISLANDS_VERSION}&pyodide=v314.0.0`
					: `https://wasm.marimo.app/pyodide-lock.json?v=${MARIMO_ISLANDS_VERSION}&pyodide=v314.0.0`;
				const parsed = new URL(workerUrl);
				const spawnUrl =
					parsed.origin === window.location.origin
						? parsed.href
						: URL.createObjectURL(
								new Blob([`import ${JSON.stringify(parsed.href)};`], {
									type: "text/javascript",
								}),
							);
				await new Promise<void>((done) => {
					let finished = false;
					const w = new Worker(spawnUrl, { name: "__bkSnap", type: "module" });
					const cleanup = () => {
						if (finished) return;
						finished = true;
						try {
							w.terminate();
						} catch {}
						if (spawnUrl.startsWith("blob:")) {
							try {
								URL.revokeObjectURL(spawnUrl);
							} catch {}
						}
						done();
					};
					const timer = setTimeout(cleanup, 25_000);
					w.addEventListener("message", (ev) => {
						const d = ev.data as { __bkSnapDone?: boolean } | null;
						if (d?.__bkSnapDone) {
							clearTimeout(timer);
							cleanup();
						}
					});
					w.addEventListener("error", () => {
						clearTimeout(timer);
						cleanup();
					});
					w.postMessage({
						__bkCaptureSnap: {
							key: "warm-v314.0.0",
							indexUrl: pyodideBase,
							lockFileUrl: lockUrl,
						},
					});
				});
			} catch {}
		};
		const locks = (
			navigator as Navigator & {
				locks?: {
					request?: (
						name: string,
						opts: { ifAvailable?: boolean },
						cb: (lock: unknown) => Promise<void> | void,
					) => Promise<void>;
				};
			}
		).locks;
		if (locks?.request) {
			void locks.request("bk-marimo-snap-v1", { ifAvailable: true }, (lock) => {
				if (!lock) return;
				return exec();
			});
		} else {
			void exec();
		}
	};

	if (immediate) {
		setTimeout(runCapture, 50);
	} else {
		const startWhenCellsIdle = () => {
			const isBusy = () =>
				Boolean(document.querySelector(".bk-marimo-loading")) ||
				document.querySelectorAll('marimo-island:not([data-status="idle"])')
					.length > 0;
			let checks = 0;
			const poll = () => {
				if (!isBusy() || ++checks >= 35) {
					if (typeof requestIdleCallback === "function") {
						requestIdleCallback(runCapture, { timeout: 1000 });
					} else {
						setTimeout(runCapture, 250);
					}
					return;
				}
				setTimeout(poll, 350);
			};
			setTimeout(poll, 350);
		};
		startWhenCellsIdle();
	}
}

export async function bkInitMarimoIslands(): Promise<void> {
	marimoLazyObs?.disconnect();
	marimoLazyObs = null;

	// Capture <marimo-cell-code> before @marimo-team/islands consumes and removes it.
	snapshotAllMarimoBlockCells();
	initAllEditableMarimoNotebooks();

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
				const conn = (
					navigator as Navigator & {
						connection?: { saveData?: boolean; effectiveType?: string };
					}
				).connection;
				if (
					!conn?.saveData &&
					!/(^|-)2g$/.test(conn?.effectiveType || "")
				) {
					const workerUrl = new URL(
						"./assets/worker-cHYZNFD4.js",
						new URL(jsUrl, document.baseURI),
					).href;
					const isDev = Boolean(
						document.querySelector(
							'meta[name="bk-marimo-cdn-base"][data-bk-dev="true"]',
						),
					);
					const pyodideBase = isDev
						? `${location.origin}/__bk_marimo/pyodide/v314.0.0/full/`
						: "https://cdn.jsdelivr.net/pyodide/v314.0.0/full/";
					const lockUrl = isDev
						? `${location.origin}/__bk_marimo/wasm/pyodide-lock.json?v=${MARIMO_ISLANDS_VERSION}&pyodide=v314.0.0`
						: `https://wasm.marimo.app/pyodide-lock.json?v=${MARIMO_ISLANDS_VERSION}&pyodide=v314.0.0`;
					const warmUrls = [
						workerUrl,
						lockUrl,
						`${pyodideBase}pyodide.asm.mjs`,
						`${pyodideBase}python_stdlib.zip`,
						`${pyodideBase}pyodide.asm.wasm`,
					];
					void (async () => {
						for (const u of warmUrls) {
							try {
								await fetch(u, { mode: "cors" });
							} catch {}
						}
						schedulePyodideSnapshotWarm(jsUrl, true);
						loadMarimoModule().catch(() => {});
					})();
				}
			});
		}
		return;
	}

	const generation = ++initGeneration;
	const wasAlreadyLoaded = loadedModule !== null;
	const hadInFlightImport = marimoModulePromise !== null;
	await new Promise<void>((resolve) => {
		unifiedUpdateQueue = unifiedUpdateQueue.then(async () => {
			try {
				setBootLoaderStage(
					wasAlreadyLoaded
						? "Starting Python kernel"
						: "Loading Python runtime",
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
						await new Promise<void>((r) => requestAnimationFrame(() => r()));
						if (generation !== initGeneration) return;
					}
					await mod.initialize();
				}
				syncMarimoTheme();
				schedulePyodideSnapshotWarm(getMarimoAssetUrls().jsUrl, false);
			} catch (err) {
				console.error("Failed to initialize Marimo islands:", err);
				stopMarimoTicker();
				document
					.querySelectorAll<HTMLElement>(".bk-marimo-loading")
					.forEach((el) => {
						el.classList.add("bk-marimo-error");
						const spinner = el.querySelector<HTMLElement>(".bk-marimo-spinner");
						if (spinner) spinner.hidden = true;
						const skeleton = el.querySelector<HTMLElement>(
							".bk-marimo-skeleton",
						);
						if (skeleton) skeleton.hidden = true;
						const lbl = el.querySelector<HTMLElement>(
							".bk-marimo-loading-label",
						);
						if (lbl) {
							lbl.textContent = "Unable to load interactive lab.";
						} else {
							el.textContent = "Unable to load interactive lab.";
						}
						const row = el.querySelector(".bk-marimo-loading-row");
						if (row && !row.querySelector(".bk-marimo-retry-btn")) {
							const btn = document.createElement("button");
							btn.type = "button";
							btn.className = "bk-marimo-retry-btn";
							btn.textContent = "Retry";
							row.appendChild(btn);
						}
					});
			} finally {
				resolve();
			}
		});
	});
}
