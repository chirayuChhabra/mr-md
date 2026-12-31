import { bkIsPhone } from "./device.js";
import { runBeforeSwapExtensions } from "./extensions.js";
import { applyLessonDocument } from "./lesson-document.js";
import { lessonHistory } from "./lesson-history.js";
import { bkInitPhoneApp } from "./phone-app.js";

interface RouterWindow extends Window {
	__bk_router_initialized?: boolean;
}

interface NetworkInfo {
	saveData?: boolean;
	effectiveType?: string;
}

export type NavigateHandler = (
	url: string,
	opts?: { replace?: boolean },
) => Promise<boolean>;

let activeNavigator: NavigateHandler | null = null;

export function registerNavigator(handler: NavigateHandler): void {
	activeNavigator = handler;
}

export async function navigateTo(
	url: string,
	opts?: { replace?: boolean },
): Promise<boolean> {
	let targetUrl: URL;
	try {
		targetUrl = new URL(url, document.baseURI);
	} catch {
		return false;
	}
	if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
		return false;
	}
	if (targetUrl.origin !== window.location.origin) {
		return false;
	}
	if (activeNavigator) {
		return activeNavigator(targetUrl.href, opts);
	}
	if (opts?.replace) {
		window.location.replace(targetUrl.href);
	} else {
		window.location.assign(targetUrl.href);
	}
	return true;
}

function decodeHashId(hash: string): string {
	const raw = hash.startsWith("#") ? hash.slice(1) : hash;
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

export function bkInitRouter(): void {
	const win = window as RouterWindow;
	if (document.querySelector('meta[name="bk-engine-navigation"]')) return;
	if (win.__bk_router_initialized) return;
	win.__bk_router_initialized = true;
	if (bkInitPhoneApp()) return;

	const lessonEntries = lessonHistory();
	let currentPathname = window.location.pathname;
	let navigationId = 0;
	const pages = new Map<string, Promise<Document>>();
	const scrollPositions = new Map<string, number>();
	const initialUrl = new URL(location.href);
	initialUrl.hash = "";
	pages.set(
		initialUrl.href,
		Promise.resolve(document.cloneNode(true) as Document),
	);
	let pressed: HTMLElement | null = null;
	function clearPress(): void {
		pressed?.classList.remove("bk-touch-pressed");
		pressed = null;
	}
	document.addEventListener(
		"pointerdown",
		(event) => {
			if (!bkIsPhone() || event.button !== 0) return;
			clearPress();
			pressed = (event.target as Element).closest<HTMLElement>(
				"a, button, summary",
			);
			pressed?.classList.add("bk-touch-pressed");
		},
		{ passive: true },
	);
	for (const event of ["pointerup", "pointercancel", "scroll"]) {
		document.addEventListener(event, clearPress, {
			passive: true,
			capture: true,
		});
	}
	function loadPage(href: string): Promise<Document> {
		const url = new URL(href);
		url.hash = "";
		const key = url.href;
		const cached = pages.get(key);
		if (cached) return cached;
		const request = fetch(key)
			.then((res) => {
				if (!res.ok) throw new Error(`Navigation failed: ${res.status}`);
				return res.text();
			})
			.then((html) => {
				return new DOMParser().parseFromString(html, "text/html");
			})
			.catch((error) => {
				pages.delete(key);
				throw error;
			});
		pages.set(key, request);
		if (pages.size > 8) {
			const oldest = pages.keys().next().value;
			if (oldest) pages.delete(oldest);
		}
		return request;
	}

	function handleSamePageHash(
		targetUrl: URL,
		replace = false,
	): Promise<boolean> {
		const updateHash = () => {
			const leavingTransient = lessonEntries.closeForNavigation();
			const shouldReplace = replace || leavingTransient;
			const hash = targetUrl.hash;
			if (hash && hash !== "#" && hash !== "#top") {
				const hashId = decodeHashId(hash);
				const targetEl = document.getElementById(hashId);
				if (targetEl) {
					targetEl.scrollIntoView({ behavior: "smooth" });
					if (shouldReplace) {
						window.history.replaceState({}, "", targetUrl.href);
					} else if (window.history.pushState) {
						window.history.pushState({}, "", targetUrl.href);
					}
					window.dispatchEvent(
						new CustomEvent("bk-hash-nav", { detail: hashId }),
					);
				}
			} else {
				if (shouldReplace) {
					window.history.replaceState({}, "", targetUrl.href);
				}
				const mainEl = document.querySelector(".bk-main");
				if (mainEl) mainEl.scrollTo({ top: 0, behavior: "smooth" });
				else window.scrollTo({ top: 0, behavior: "smooth" });
			}
		};
		const traversal = lessonEntries.waitForTraversal();
		const request = navigationId;
		if (traversal) {
			return traversal.then(() => {
				if (request !== navigationId) return false;
				updateHash();
				return true;
			});
		}
		updateHash();
		return Promise.resolve(true);
	}

	function handleNavigation(
		url: string,
		addToHistory = true,
		replace = false,
	): Promise<boolean> {
		const targetUrl = new URL(url, document.baseURI);
		if (targetUrl.origin !== window.location.origin) {
			return Promise.resolve(false);
		}

		if (
			targetUrl.pathname === window.location.pathname &&
			targetUrl.search === window.location.search &&
			addToHistory
		) {
			return handleSamePageHash(targetUrl, replace);
		}

		const pendingTraversal = lessonEntries.waitForTraversal();
		if (pendingTraversal) {
			const waitingId = ++navigationId;
			return pendingTraversal.then(() => {
				if (waitingId === navigationId) {
					return handleNavigation(targetUrl.href, addToHistory, replace);
				}
				return false;
			});
		}

		scrollPositions.set(
			currentPathname,
			document.querySelector(".bk-main")?.scrollTop || 0,
		);
		document.body.classList.add("bk-is-navigating");
		document.querySelector(".bk-main")?.setAttribute("aria-busy", "true");

		const requestId = ++navigationId;
		return loadPage(targetUrl.href)
			.then(async (doc) => {
				if (requestId !== navigationId) return false;
				await runBeforeSwapExtensions(doc, "navigation");
				if (requestId !== navigationId) return false;

				let appliedResult: "applied" | "full-document" = "applied";
				const updateDOM = () => {
					if (requestId !== navigationId) return;
					appliedResult = applyLessonDocument(doc, {
						reason: "navigation",
						prepared: true,
						commit(mainEl, replacedTransient) {
							currentPathname = targetUrl.pathname;
							if (addToHistory) {
								if (replace || replacedTransient)
									window.history.replaceState({}, "", targetUrl.href);
								else window.history.pushState({}, "", targetUrl.href);
							}
							const hash = targetUrl.hash;
							if (hash) {
								const hashId = decodeHashId(hash);
								setTimeout(() => {
									const targetEl = document.getElementById(hashId);
									if (targetEl) {
										targetEl.scrollIntoView();
										window.dispatchEvent(
											new CustomEvent("bk-hash-nav", { detail: hashId }),
										);
									} else {
										window.scrollTo(0, 0);
										if (mainEl) mainEl.scrollTop = 0;
										const sidebarEl = document.querySelector(".bk-sidebar");
										if (sidebarEl) sidebarEl.scrollTop = 0;
									}
								}, 0);
							} else {
								window.scrollTo(0, 0);
								if (mainEl) mainEl.scrollTop = 0;
								const sidebarEl = document.querySelector(".bk-sidebar");
								if (sidebarEl) sidebarEl.scrollTop = 0;
							}

							if (bkIsPhone()) {
								if (
									!targetUrl.hash &&
									(!addToHistory ||
										doc.querySelector(".bk-shell[data-is-chapter]"))
								) {
									if (mainEl)
										mainEl.scrollTop =
											scrollPositions.get(targetUrl.pathname) || 0;
								}
								if (
									!window.matchMedia("(prefers-reduced-motion: reduce)").matches
								) {
									const content = mainEl?.querySelector(
										".bk-phone-catalogue, .bk-content",
									);
									content?.animate(
										[
											{
												opacity: 0.65,
												transform: `translateX(${addToHistory && !doc.querySelector(".bk-shell[data-is-chapter]") ? 12 : -12}px)`,
											},
											{ opacity: 1, transform: "translateX(0)" },
										],
										{ duration: 140, easing: "ease-out" },
									);
								}
							}
						},
					});
					if (appliedResult === "full-document") {
						if (replace) window.location.replace(targetUrl.href);
						else window.location.href = targetUrl.href;
					}
				};

				const docWithTransition = document as Document & {
					startViewTransition?: (cb: () => void) => {
						updateCallbackDone?: Promise<void>;
					};
				};
				if (
					docWithTransition.startViewTransition &&
					!bkIsPhone() &&
					!window.matchMedia(
						"(pointer: coarse), (prefers-reduced-motion: reduce)",
					).matches
				) {
					const vt = docWithTransition.startViewTransition(updateDOM);
					await vt.updateCallbackDone?.catch(() => {});
					return appliedResult === "applied";
				}
				updateDOM();
				return appliedResult === "applied";
			})
			.catch((err) => {
				if (requestId !== navigationId) return false;
				console.warn(
					"PJAX navigation failed, falling back to full reload:",
					err,
				);
				if (replace) window.location.replace(targetUrl.href);
				else window.location.href = targetUrl.href;
				return false;
			})
			.finally(() => {
				if (requestId === navigationId) {
					clearPress();
					for (const link of document.querySelectorAll("[data-bk-pending]")) {
						link.removeAttribute("data-bk-pending");
						link.removeAttribute("aria-busy");
					}
					document.body.classList.remove("bk-is-navigating");
					document.querySelector(".bk-main")?.removeAttribute("aria-busy");
				}
			});
	}

	registerNavigator((href, opts) =>
		handleNavigation(href, true, Boolean(opts?.replace)),
	);

	const prefetchLink = (e: Event) => {
		const a = (e.target as Element | null)?.closest("a");
		if (!a?.href || a.hasAttribute("download") || a.target === "_blank") return;
		const rawHref = a.getAttribute("href") || "";
		const url = rawHref.startsWith("#")
			? new URL(rawHref, location.href)
			: new URL(a.href);
		const html =
			url.pathname.endsWith(".html") ||
			!url.pathname.split("/").pop()?.includes(".");
		if (
			url.origin !== location.origin ||
			!html ||
			(url.pathname === location.pathname && url.search === location.search)
		) {
			return;
		}
		loadPage(url.href).catch(() => {});
	};
	let nearbyLinks: IntersectionObserver | undefined;
	let prefetchGeneration = 0;
	function prepareNearbyPages(): void {
		nearbyLinks?.disconnect();
		const generation = ++prefetchGeneration;
		const conn = (navigator as Navigator & { connection?: NetworkInfo })
			.connection;
		if (
			!bkIsPhone() ||
			conn?.saveData ||
			/(^|-)2g$/.test(conn?.effectiveType || "")
		) {
			return;
		}
		const schedule =
			win.requestIdleCallback || ((task: () => void) => setTimeout(task, 200));
		schedule(() => {
			if (generation !== prefetchGeneration) return;
			const queue: string[] = [];
			let running = false;
			async function drain() {
				if (running) return;
				running = true;
				while (queue.length && generation === prefetchGeneration) {
					if (document.body.classList.contains("bk-is-navigating")) break;
					const next = queue.shift();
					if (next) await loadPage(next).catch(() => {});
				}
				running = false;
			}
			nearbyLinks = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (!entry.isIntersecting) continue;
						nearbyLinks?.unobserve(entry.target);
						const url = new URL((entry.target as HTMLAnchorElement).href);
						if (url.origin === location.origin) queue.push(url.href);
					}
					void drain();
				},
				{ root: document.querySelector(".bk-main") },
			);
			for (const link of document.querySelectorAll(
				".bk-phone-catalogue li a, .bk-end-link[href]",
			)) {
				nearbyLinks.observe(link);
			}
		});
	}
	prepareNearbyPages();
	window.addEventListener("bk-page-loaded", prepareNearbyPages);
	document.addEventListener("mouseover", prefetchLink, { passive: true });
	document.addEventListener("touchstart", prefetchLink, { passive: true });

	document.addEventListener("click", (e) => {
		const a = (e.target as Element | null)?.closest("a");
		if (
			!a?.href ||
			a.hasAttribute("download") ||
			a.href.startsWith("blob:") ||
			a.href.startsWith("data:")
		) {
			return;
		}
		if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
		if (a.target === "_blank") return;

		const rawHref = a.getAttribute("href") || "";
		const targetUrl = rawHref.startsWith("#")
			? new URL(rawHref, location.href)
			: new URL(a.href);
		const pathname = targetUrl.pathname;
		const isHtmlOrNoExt =
			pathname.endsWith(".html") || !pathname.split("/").pop()?.includes(".");

		if (targetUrl.origin === window.location.origin && isHtmlOrNoExt) {
			if (
				targetUrl.pathname === window.location.pathname &&
				targetUrl.search === window.location.search
			) {
				e.preventDefault();
				void handleSamePageHash(targetUrl);
				return;
			}
			e.preventDefault();
			if (bkIsPhone()) {
				for (const pending of document.querySelectorAll("[data-bk-pending]")) {
					pending.removeAttribute("data-bk-pending");
					pending.removeAttribute("aria-busy");
				}
				a.setAttribute("data-bk-pending", "true");
				a.setAttribute("aria-busy", "true");
			}
			void handleNavigation(targetUrl.href);
		}
	});

	lessonEntries.onRoutePop(() => {
		const targetUrl = new URL(window.location.href);
		if (targetUrl.pathname === currentPathname) {
			const hash = targetUrl.hash;
			if (hash) {
				const hashId = decodeHashId(hash);
				const targetEl = document.getElementById(hashId);
				if (targetEl) {
					targetEl.scrollIntoView({ behavior: "smooth" });
					window.dispatchEvent(
						new CustomEvent("bk-hash-nav", { detail: hashId }),
					);
					return;
				}
			} else {
				const mainEl = document.querySelector(".bk-main");
				if (mainEl) mainEl.scrollTo({ top: 0, behavior: "smooth" });
				window.dispatchEvent(new CustomEvent("bk-hash-nav", { detail: "" }));
				return;
			}
		}
		void handleNavigation(window.location.href, false);
	});

	if (window.location.hash) {
		setTimeout(() => {
			const initialEl = document.getElementById(
				decodeHashId(window.location.hash),
			);
			if (initialEl) {
				initialEl.scrollIntoView();
			}
		}, 60);
	}
}
