import { lessonHistory } from "./lesson-history.js";
import { bkPrepareMarimoForSwap, bkPushCellsToMarimoFrame } from "./marimo.js";
import { bkCollapseLab } from "./workspace.js";
import { bkExitWorld } from "./world.js";

const engineNavigation = 'meta[name="bk-engine-navigation"]';
const shellParts = [".bk-main", ".bk-nav", ".bk-sidebar-header", ".bk-topbar"];

interface LessonUpdate {
	reason: "navigation" | "reload";
	commit: (main: HTMLElement | null, replacedTransient: boolean) => void;
	marimoPrepared?: boolean;
}

const ISOLATED_MARIMO_SELECTOR =
	'.bk-marimo-island[data-marimo-mode="isolated"]';

function indexIsolatedMarimoNodes(root: Element): {
	byKey: Map<string, HTMLElement>;
	keyByNode: Map<HTMLElement, string>;
} {
	const counts = new Map<string, number>();
	const byKey = new Map<string, HTMLElement>();
	const keyByNode = new Map<HTMLElement, string>();

	root.querySelectorAll<HTMLElement>(ISOLATED_MARIMO_SELECTOR).forEach((el) => {
		const frame = el.querySelector<HTMLIFrameElement>("iframe.bk-marimo-frame");
		const base =
			el.getAttribute("data-bk-src") ||
			frame?.getAttribute("data-bk-marimo-frame") ||
			"marimo";
		const index = counts.get(base) ?? 0;
		counts.set(base, index + 1);
		const key = `${base}#${index}`;
		byKey.set(key, el);
		keyByNode.set(el, key);
	});

	return { byKey, keyByNode };
}

function syncElementAttributes(target: Element, source: Element): void {
	for (const attr of Array.from(target.attributes)) {
		if (!source.hasAttribute(attr.name)) {
			target.removeAttribute(attr.name);
		}
	}
	for (const attr of Array.from(source.attributes)) {
		if (target.getAttribute(attr.name) !== attr.value) {
			target.setAttribute(attr.name, attr.value);
		}
	}
}

function parseCellsScript(island: Element): string[] | null {
	const raw = island.querySelector("script.bk-marimo-cells-data")?.textContent;
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

function updatePreservedMarimoIsland(
	targetIsland: HTMLElement,
	sourceIsland: HTMLElement,
): void {
	const oldHash = targetIsland.getAttribute("data-marimo-hash");
	const newHash = sourceIsland.getAttribute("data-marimo-hash");
	syncElementAttributes(targetIsland, sourceIsland);

	const targetStage = targetIsland.querySelector(".bk-marimo-stage");
	if (!targetStage) return;

	// Header
	const targetHeader = targetIsland.querySelector(".bk-marimo-header");
	const sourceHeader = sourceIsland.querySelector(".bk-marimo-header");
	if (sourceHeader) {
		if (targetHeader) {
			targetHeader.innerHTML = sourceHeader.innerHTML;
		} else {
			targetIsland.insertBefore(
				document.importNode(sourceHeader, true),
				targetStage,
			);
		}
	} else {
		targetHeader?.remove();
	}

	// Collapsible source block
	const targetSource =
		targetIsland.querySelector<HTMLElement>(".bk-marimo-source");
	const sourceSource =
		sourceIsland.querySelector<HTMLElement>(".bk-marimo-source");
	if (sourceSource) {
		if (targetSource) {
			const wasOpen = !targetSource.hidden;
			const activeView = targetSource.getAttribute("data-marimo-view");
			const wasExpanded =
				targetSource.getAttribute("data-marimo-expanded") === "true";
			targetSource.innerHTML = sourceSource.innerHTML;
			targetSource.hidden = !wasOpen;
			const toggleBtn = targetIsland.querySelector<HTMLButtonElement>(
				".bk-marimo-code-toggle",
			);
			if (toggleBtn) {
				toggleBtn.setAttribute("aria-expanded", wasOpen ? "true" : "false");
			}
			const panels = targetSource.querySelectorAll<HTMLElement>(
				"[data-marimo-panel]",
			);
			const hasTargetView =
				activeView &&
				Array.from(panels).some(
					(p) => p.getAttribute("data-marimo-panel") === activeView,
				);
			const resolvedView = hasTargetView
				? activeView
				: sourceSource.getAttribute("data-marimo-view") || "full";
			targetSource.setAttribute("data-marimo-view", resolvedView);
			panels.forEach((panel) => {
				panel.hidden = panel.getAttribute("data-marimo-panel") !== resolvedView;
			});
			targetSource
				.querySelectorAll<HTMLButtonElement>(".bk-marimo-view-btn")
				.forEach((btn) => {
					const active =
						btn.getAttribute("data-marimo-view-target") === resolvedView;
					btn.classList.toggle("is-active", active);
					btn.setAttribute("aria-pressed", active ? "true" : "false");
				});
			const expandBtn = targetSource.querySelector<HTMLButtonElement>(
				".bk-marimo-expand-btn",
			);
			if (wasExpanded && expandBtn) {
				targetSource.setAttribute("data-marimo-expanded", "true");
				expandBtn.setAttribute("aria-pressed", "true");
				const labelEl = expandBtn.querySelector("span");
				if (labelEl) {
					labelEl.textContent =
						resolvedView === "cells" ? "Collapse all" : "Collapse";
				}
				targetSource
					.querySelectorAll<HTMLElement>(".bk-marimo-cell-card")
					.forEach((card) => {
						const lineCount = Number(
							card.getAttribute("data-marimo-cell-lines") || "0",
						);
						const moreBtn = card.querySelector<HTMLButtonElement>(
							".bk-marimo-cell-more",
						);
						if (moreBtn && Number.isFinite(lineCount) && lineCount > 18) {
							card.classList.remove("is-folded");
							moreBtn.setAttribute("aria-expanded", "true");
							moreBtn.textContent = "Show less";
						}
					});
			} else {
				targetSource.removeAttribute("data-marimo-expanded");
			}
		} else {
			targetIsland.appendChild(document.importNode(sourceSource, true));
		}
	} else {
		targetSource?.remove();
	}

	// Cells JSON metadata
	const targetCellsEl = targetIsland.querySelector(
		"script.bk-marimo-cells-data",
	);
	const sourceCellsEl = sourceIsland.querySelector(
		"script.bk-marimo-cells-data",
	);
	if (targetCellsEl && sourceCellsEl) {
		targetCellsEl.textContent = sourceCellsEl.textContent;
	}

	if (oldHash !== newHash) {
		const targetIframe = targetStage.querySelector<HTMLIFrameElement>(
			"iframe.bk-marimo-frame",
		);
		const sourceIframe = sourceIsland.querySelector<HTMLIFrameElement>(
			"iframe.bk-marimo-frame",
		);
		const cells = parseCellsScript(sourceIsland);
		if (targetIframe && cells) {
			bkPushCellsToMarimoFrame(targetIframe, cells, sourceIframe);
		}
	}
}

interface AnchorChild {
	node: Element;
	signature: string;
}

function collectAnchorChildren(
	parent: Element,
	keyByNode: Map<HTMLElement, string>,
	matchedKeys: Set<string>,
): AnchorChild[] {
	const anchors: AnchorChild[] = [];
	for (const child of Array.from(parent.children)) {
		if (child instanceof HTMLElement) {
			const key = keyByNode.get(child);
			if (key !== undefined) {
				if (matchedKeys.has(key)) {
					anchors.push({ node: child, signature: key });
				}
				continue;
			}
		}
		const nested: string[] = [];
		child
			.querySelectorAll<HTMLElement>(ISOLATED_MARIMO_SELECTOR)
			.forEach((el) => {
				const key = keyByNode.get(el);
				if (key && matchedKeys.has(key)) nested.push(key);
			});
		if (nested.length > 0) {
			anchors.push({
				node: child,
				signature: `${child.tagName}:${nested.join(",")}`,
			});
		}
	}
	return anchors;
}

function canReconcileElement(
	targetEl: Element,
	sourceEl: Element,
	targetKeys: Map<HTMLElement, string>,
	sourceKeys: Map<HTMLElement, string>,
	matchedKeys: Set<string>,
): boolean {
	const targetAnchors = collectAnchorChildren(
		targetEl,
		targetKeys,
		matchedKeys,
	);
	const sourceAnchors = collectAnchorChildren(
		sourceEl,
		sourceKeys,
		matchedKeys,
	);
	if (targetAnchors.length !== sourceAnchors.length) return false;
	for (let i = 0; i < targetAnchors.length; i++) {
		if (targetAnchors[i].signature !== sourceAnchors[i].signature) {
			return false;
		}
		const tNode = targetAnchors[i].node;
		const sNode = sourceAnchors[i].node;
		const isDirectIsland =
			tNode instanceof HTMLElement && targetKeys.has(tNode);
		if (
			!isDirectIsland &&
			!canReconcileElement(tNode, sNode, targetKeys, sourceKeys, matchedKeys)
		) {
			return false;
		}
	}
	return true;
}

function reconcileElementWithAnchors(
	targetEl: Element,
	sourceEl: Element,
	targetKeys: Map<HTMLElement, string>,
	sourceKeys: Map<HTMLElement, string>,
	matchedKeys: Set<string>,
): void {
	syncElementAttributes(targetEl, sourceEl);

	const targetAnchors = collectAnchorChildren(
		targetEl,
		targetKeys,
		matchedKeys,
	);
	const sourceAnchors = collectAnchorChildren(
		sourceEl,
		sourceKeys,
		matchedKeys,
	);

	const targetAnchorSet = new Set<Node>(targetAnchors.map((a) => a.node));
	const sourceAnchorSet = new Set<Node>(sourceAnchors.map((a) => a.node));

	// Remove non-anchor children before replacing segments around preserved anchors.
	for (const child of Array.from(targetEl.childNodes)) {
		if (!targetAnchorSet.has(child)) {
			child.remove();
		}
	}

	let anchorIdx = 0;
	for (const sourceChild of Array.from(sourceEl.childNodes)) {
		if (sourceAnchorSet.has(sourceChild)) {
			const targetAnchor = targetAnchors[anchorIdx].node;
			if (
				targetAnchor instanceof HTMLElement &&
				sourceChild instanceof HTMLElement &&
				targetKeys.has(targetAnchor)
			) {
				updatePreservedMarimoIsland(targetAnchor, sourceChild);
			} else if (sourceChild instanceof Element) {
				reconcileElementWithAnchors(
					targetAnchor,
					sourceChild,
					targetKeys,
					sourceKeys,
					matchedKeys,
				);
			}
			anchorIdx++;
			continue;
		}

		const imported = document.importNode(sourceChild, true);
		const refNode = targetAnchors[anchorIdx]?.node ?? null;
		targetEl.insertBefore(imported, refNode);
	}
}

function patchMainPreservingMarimoFrames(
	targetMain: Element,
	sourceMain: Element,
): boolean {
	if (!targetMain.querySelector("iframe.bk-marimo-frame[srcdoc]")) {
		return false;
	}
	const targetIndexed = indexIsolatedMarimoNodes(targetMain);
	const sourceIndexed = indexIsolatedMarimoNodes(sourceMain);
	if (targetIndexed.byKey.size === 0 || sourceIndexed.byKey.size === 0) {
		return false;
	}

	const matchedKeys = new Set<string>();
	for (const key of targetIndexed.byKey.keys()) {
		if (sourceIndexed.byKey.has(key)) {
			const iframe = targetIndexed.byKey
				.get(key)
				?.querySelector("iframe.bk-marimo-frame[srcdoc]");
			if (iframe) matchedKeys.add(key);
		}
	}
	if (matchedKeys.size === 0) return false;

	if (
		!canReconcileElement(
			targetMain,
			sourceMain,
			targetIndexed.keyByNode,
			sourceIndexed.keyByNode,
			matchedKeys,
		)
	) {
		return false;
	}

	reconcileElementWithAnchors(
		targetMain,
		sourceMain,
		targetIndexed.keyByNode,
		sourceIndexed.keyByNode,
		matchedKeys,
	);
	return true;
}

export function applyLessonDocument(
	next: Document,
	{ reason, commit, marimoPrepared }: LessonUpdate,
): "applied" | "full-document" {
	if (
		document.querySelector(engineNavigation) ||
		next.querySelector(engineNavigation) ||
		(reason === "reload" &&
			document.documentElement.hasAttribute("data-phone-app"))
	)
		return "full-document";

	const incoming = shellParts.map((selector) => next.querySelector(selector));
	if (!incoming[0] || !incoming[1] || !incoming[2]) return "full-document";

	// Only stop the host Marimo session when leaving Marimo pages; lesson-to-lesson
	// swaps reuse the active worker session via Marimo's replaceSession path.
	if (!marimoPrepared && !next.querySelector("marimo-island")) {
		void bkPrepareMarimoForSwap();
	}

	const replacedTransient = lessonHistory().closeForNavigation();
	bkCollapseLab(true);
	bkExitWorld(undefined, { fromPopstate: true, immediate: true });

	// An expanded lab moves the top bar. Resolve the live shell after cleanup.
	for (const [index, selector] of shellParts.entries()) {
		const source = incoming[index];
		const target = document.querySelector(selector);
		if (!source || !target) continue;
		if (
			index === 0 &&
			reason === "reload" &&
			patchMainPreservingMarimoFrames(target, source)
		) {
			continue;
		}
		target.innerHTML = source.innerHTML;
	}
	const shell = document.querySelector(".bk-shell");
	shell?.removeAttribute("data-mobile-open");
	if (next.querySelector(".bk-shell[data-is-chapter]")) {
		shell?.setAttribute("data-is-chapter", "true");
	} else {
		shell?.removeAttribute("data-is-chapter");
	}
	document.title = next.title;
	const nextMarimoBase = next.head?.querySelector(
		'meta[name="bk-marimo-cdn-base"]',
	);
	if (
		nextMarimoBase &&
		!document.head.querySelector('meta[name="bk-marimo-cdn-base"]')
	) {
		document.head.append(document.importNode(nextMarimoBase, true));
	}
	commit(document.querySelector(".bk-main"), replacedTransient);
	window.dispatchEvent(new Event("bk-page-loaded"));
	return "applied";
}

let liveStyles: Element[] | undefined;

export async function reloadLessonDocument(next: Document): Promise<boolean> {
	await lessonHistory().closeForReload();
	await bkPrepareMarimoForSwap();
	const scroll = {
		main: document.querySelector(".bk-main")?.scrollTop ?? 0,
		nav: document.querySelector(".bk-nav")?.scrollTop ?? 0,
		x: window.scrollX,
		y: window.scrollY,
	};
	return (
		applyLessonDocument(next, {
			reason: "reload",
			marimoPrepared: true,
			commit(main) {
				if (main) main.scrollTop = scroll.main;
				const nav = document.querySelector(".bk-nav");
				if (nav) nav.scrollTop = scroll.nav;
				window.scrollTo(scroll.x, scroll.y);

				const previous = liveStyles;
				liveStyles = Array.from(
					next.head.querySelectorAll('link[rel="stylesheet"], style'),
				);
				for (const style of liveStyles) {
					if (style instanceof HTMLLinkElement) {
						const href = new URL(
							style.getAttribute("href") ?? "",
							document.baseURI,
						);
						if (href.origin === location.origin)
							href.searchParams.set("t", String(Date.now()));
						style.href = href.href;
					}
					document.head.append(style);
				}
				if (previous) {
					setTimeout(() => {
						for (const style of previous) style.remove();
					}, 50);
				}
				document.getElementById("bk-dev-error")?.remove();
			},
		}) === "applied"
	);
}
