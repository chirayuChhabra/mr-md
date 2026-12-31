import {
	type PhoneAppData,
	type PhoneRouteData,
	readPhoneAppData,
} from "../../phone-app-data.js";
import { bkIsPhone } from "../device.js";
import { unmountClientExtensions } from "../extensions.js";
import { registerNavigator } from "../router.js";
import { bkWireSidebarToggle } from "../ui.js";
import {
	attachSheetDismissGesture,
	createLessonActionDecorator,
} from "./gestures.js";
import { createPhoneSearch } from "./search.js";
import {
	type NavigationMode,
	type OverlayAction,
	type PhoneOverlay,
	preparePassages,
	type RouteAction,
	readPhoneEntry,
	requiredElement,
	type Screen,
} from "./types.js";

function applyPhoneViews(root: ParentNode): void {
	const templates = Array.from(
		root.querySelectorAll<HTMLTemplateElement>(
			'template[data-mrmd-phone-view="true"]',
		),
	);
	for (const template of templates) {
		const parent = template.parentElement;
		if (
			!parent ||
			parent === root ||
			parent.classList.contains("bk-main") ||
			parent.classList.contains("bk-content")
		) {
			continue;
		}
		const searchText = parent.getAttribute("data-mrmd-search-text");
		const frag = document.importNode(template.content, true);
		for (const bad of Array.from(
			frag.querySelectorAll(
				'script:not([type="application/json"]), iframe[srcdoc], iframe[data-bk-iframe-srcdoc], [data-bk-phone-prune="true"], template',
			),
		)) {
			bad.remove();
		}
		if (searchText) {
			const firstEl = frag.firstElementChild;
			if (firstEl && !firstEl.hasAttribute("data-mrmd-search-text")) {
				firstEl.setAttribute("data-mrmd-search-text", searchText);
			}
		}
		parent.replaceWith(frag);
	}
}

export function bkInitPhoneApp(): boolean {
	const source = document.querySelector<HTMLMetaElement>(
		'meta[name="bk-phone-app"]',
	);
	if (!source || !bkIsPhone()) return false;
	const main = requiredElement<HTMLElement>(document, ".bk-main");
	const shell = requiredElement<HTMLElement>(document, ".bk-shell");
	const sourceUrl = new URL(source.content, location.href);
	const base = new URL("../", sourceUrl);
	const screens = new Map<string, Screen>();
	let data: PhoneAppData | undefined;
	let routeUrl = new URL(location.href);
	let current = routeKey(routeUrl) ?? "index.html";
	let entry = readPhoneEntry(history.state);
	let visibleOverlay: PhoneOverlay | null = null;
	let requestId = 0;
	type PendingDismissal = {
		index: number;
		action?: RouteAction;
		timer?: ReturnType<typeof setTimeout>;
	};
	let pendingDismissal: PendingDismissal | undefined;
	let transition: Animation | undefined;

	function routeKey(url: URL) {
		if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
			return;
		try {
			return (
				decodeURIComponent(url.pathname.slice(base.pathname.length)) ||
				"index.html"
			);
		} catch {
			return;
		}
	}

	const reducedMotion = () =>
		matchMedia("(prefers-reduced-motion: reduce)").matches;
	const appbar = requiredElement<HTMLElement>(document, ".bk-phone-appbar");
	const contents = requiredElement(document, "#bk-phone-contents");
	document.querySelector(".bk-phone-nav")?.prepend(contents);

	let scrollAnchor = main.scrollTop;
	function revealToolbar() {
		shell.removeAttribute("data-toolbar-hidden");
		scrollAnchor = main.scrollTop;
	}
	main.addEventListener(
		"scroll",
		() => {
			const top = main.scrollTop;
			if (
				top < 80 ||
				visibleOverlay ||
				document.activeElement?.closest(".cm-editor, textarea, input") ||
				(document.activeElement?.matches(":focus-visible") &&
					document.activeElement.closest(".bk-phone-appbar"))
			) {
				revealToolbar();
				return;
			}
			if (Math.abs(top - scrollAnchor) < 16) return;
			shell.toggleAttribute("data-toolbar-hidden", top > scrollAnchor);
			scrollAnchor = top;
		},
		{ passive: true },
	);
	appbar.addEventListener("focusin", revealToolbar);
	main.addEventListener("focusin", (event) => {
		if (
			(event.target as Element).closest(".cm-editor, input, textarea, select")
		)
			revealToolbar();
	});

	function jumpToHash(hash: string, smooth = false) {
		let id: string;
		try {
			id = decodeURIComponent(hash.slice(1));
		} catch {
			return;
		}
		const target = document.getElementById(id);
		if (!target) return;
		target.scrollIntoView({
			behavior: smooth && !reducedMotion() ? "smooth" : "instant",
			block: "start",
		});
		target.setAttribute("tabindex", "-1");
		target.focus({ preventScroll: true });
		revealToolbar();
	}

	applyPhoneViews(main);
	preparePassages(main);

	function updateContents() {
		const nav = requiredElement<HTMLElement>(document, ".bk-nav");
		const headings = Array.from(
			main.querySelectorAll<HTMLElement>(
				".bk-content h2, .bk-content h3, .bk-content h4",
			),
		).filter(
			(heading) =>
				heading.id && !heading.closest("[data-mrmd-no-toc], .bk-object"),
		);
		nav.replaceChildren();
		for (const heading of headings) {
			const link = document.createElement("a");
			link.href = `#${encodeURIComponent(heading.id)}`;
			link.className = `bk-nav-item ${heading.tagName === "H2" ? "bk-nav-heading" : "bk-nav-sub"}`;
			link.dataset.id = heading.id;
			link.textContent = heading.textContent;
			nav.append(link);
		}
		if (!headings.length) {
			const empty = document.createElement("p");
			empty.className = "bk-phone-contents-empty";
			empty.textContent = "No sections in this lesson.";
			nav.append(empty);
		}
	}
	updateContents();

	document.documentElement.dataset.phoneApp = "true";
	history.replaceState({ ...history.state, bkPhone: entry }, "");
	history.scrollRestoration = "manual";

	const initial = document.createElement("section");
	initial.className = "bk-phone-screen";
	initial.append(...Array.from(main.childNodes));
	main.append(initial);
	screens.set(current, { element: initial, scroll: main.scrollTop });

	function updateChrome(route: PhoneRouteData) {
		const back = requiredElement(document, "#bk-phone-back");
		back.hidden = route.isChapter;
		contents.hidden = route.isChapter;
		document
			.getElementById("bk-phone-search")
			?.setAttribute(
				"aria-label",
				route.isChapter ? "Search course" : "Search this lesson",
			);
		revealToolbar();
		back.setAttribute(
			"aria-label",
			route.isChapter ? "Back to top" : "Back to course",
		);
		back
			.querySelector("path")
			?.setAttribute(
				"d",
				route.isChapter
					? "m3 10 9-7 9 7v11h-7v-7h-4v7H3Z"
					: "M19 12H5m6-6-6 6 6 6",
			);
		shell.toggleAttribute("data-is-chapter", route.isChapter);
		const home = requiredElement<HTMLAnchorElement>(document, ".bk-phone-home");
		home.href = new URL(data?.home ?? "index.html", base).href;
		if (route.isChapter) home.setAttribute("aria-current", "page");
		else home.removeAttribute("aria-current");
		document.title = route.title;
	}

	function setBusy(busy: boolean) {
		shell.toggleAttribute("data-phone-loading", busy);
		if (busy) main.setAttribute("aria-busy", "true");
		else main.removeAttribute("aria-busy");
	}

	function showError() {
		let notice = document.querySelector<HTMLElement>(".bk-phone-route-error");
		if (!notice) {
			notice = document.createElement("div");
			notice.className = "bk-phone-route-error";
			notice.setAttribute("role", "alert");
			notice.textContent =
				"Could not load the course. Tap a lesson to try again.";
			shell.append(notice);
		}
	}

	let loading: Promise<PhoneAppData> | undefined;
	function load(): Promise<PhoneAppData> {
		if (loading) return loading;
		loading = fetch(sourceUrl, { cache: "no-cache" })
			.then((response) => {
				if (!response.ok)
					throw new Error(`Course load failed: ${response.status}`);
				return response.json();
			})
			.then(readPhoneAppData)
			.then((bundle) => {
				data = bundle;
				document.documentElement.dataset.phoneAppReady = "true";
				const route = bundle.routes[current];
				if (route?.isChapter && current !== bundle.home) {
					const screen = screens.get(current);
					if (!screen) throw new Error("Missing current phone screen");
					screens.delete(current);
					current = bundle.home;
					screens.set(current, screen);
				}
				if (route) updateChrome(route);
				return bundle;
			})
			.catch((error) => {
				loading = undefined;
				throw error;
			});
		return loading;
	}

	function writeEntry(mode: "push" | "replace", next: typeof entry, url?: URL) {
		const state = { ...history.state, bkPhone: next };
		if (mode === "push") history.pushState(state, "", url);
		else history.replaceState(state, "", url);
		entry = next;
	}

	function show(url: URL, mode: NavigationMode) {
		const key = routeKey(url);
		if (!key || !data || !Object.hasOwn(data.routes, key)) return false;
		const route = data.routes[key];
		const screenKey = route.isChapter ? data.home : key;
		const previousHash = routeUrl.hash;
		routeUrl = url;
		if (mode === "pop" && screenKey === current) {
			if (url.hash !== previousHash) showSection(url, false);
			setBusy(false);
			return true;
		}
		const old = screens.get(current);
		if (!old) return false;
		old.scroll = main.scrollTop;
		let screen = screens.get(screenKey);
		if (!screen) {
			const element = document.createElement("section");
			element.className = "bk-phone-screen";
			element.innerHTML = route.main;
			preparePassages(element);
			screen = { element, scroll: 0 };
			screens.set(screenKey, screen);
		}
		transition?.cancel();
		if (screen.element !== old.element) {
			unmountClientExtensions(old.element);
		}
		current = screenKey;
		main.replaceChildren(screen.element);
		updateContents();
		if (mode !== "pop") {
			writeEntry(
				mode,
				{ index: entry.index + (mode === "push" ? 1 : 0), overlay: null },
				url,
			);
		}
		updateChrome(route);
		window.dispatchEvent(new Event("bk-page-loaded"));
		main.scrollTop = screen.scroll;
		if (url.hash && url.hash !== "#top") jumpToHash(url.hash);
		if (
			!matchMedia("(prefers-reduced-motion: reduce)").matches &&
			screen.element !== old.element
		) {
			const back = mode === "pop" || route.isChapter;
			transition = screen.element.animate(
				[
					{ transform: `translateX(${back ? -24 : 32}px)`, opacity: 0.4 },
					{ transform: "translateX(0)", opacity: 1 },
				],
				{ duration: 180, easing: "cubic-bezier(.2,0,0,1)" },
			);
		}
		const heading = screen.element.querySelector<HTMLElement>("h1");
		if (!url.hash && heading) {
			heading.tabIndex = -1;
			heading.focus({ preventScroll: true });
		}
		revealToolbar();
		setBusy(false);
		document.querySelector(".bk-phone-route-error")?.remove();
		return true;
	}

	function navigate(
		url: URL,
		mode: NavigationMode,
		overlay: PhoneOverlay | null = null,
	) {
		const id = ++requestId;
		const showRoute = () => {
			if (id !== requestId) return;
			if (show(url, mode)) renderOverlay(overlay);
			else setBusy(false);
		};
		if (data) {
			showRoute();
			return;
		}
		setBusy(true);
		void load()
			.then(showRoute)
			.catch(() => {
				if (id === requestId) {
					setBusy(false);
					showError();
				}
			});
	}

	function showSection(url: URL, smooth = true) {
		if (url.hash && url.hash !== "#top") jumpToHash(url.hash, smooth);
		else
			main.scrollTo({
				top: 0,
				behavior: smooth && !reducedMotion() ? "smooth" : "instant",
			});
	}

	function performRouteAction(action: RouteAction) {
		switch (action.type) {
			case "section":
				if (action.url.hash && action.url.hash !== "#top") {
					writeEntry("replace", entry, action.url);
					routeUrl = action.url;
				}
				showSection(action.url);
				break;
			case "navigate":
				navigate(action.url, action.mode);
				break;
			case "course":
				if (entry.index > 0) {
					history.go(-entry.index);
				} else if (data) {
					navigate(new URL(data.home, base), "replace");
				} else {
					const homeHref =
						document.querySelector<HTMLAnchorElement>(".bk-phone-home")?.href;
					if (homeHref) window.location.assign(homeHref);
				}
				break;
		}
	}

	function dismissOverlay(action?: RouteAction) {
		if (pendingDismissal || !entry.overlay) return;
		const currentDismissal: PendingDismissal = {
			index: entry.index,
			action,
		};
		currentDismissal.timer = setTimeout(() => {
			if (pendingDismissal !== currentDismissal) return;
			pendingDismissal = undefined;
			writeEntry("replace", { ...entry, overlay: null });
			if (action) performRouteAction(action);
		}, 350);
		pendingDismissal = currentDismissal;
		renderOverlay(null, !action);
		history.back();
	}

	function dispatchOverlay(action: OverlayAction) {
		if (action.type === "dismiss") {
			dismissOverlay();
			return;
		}
		if (pendingDismissal || entry.overlay === action.overlay) return;
		writeEntry(entry.overlay ? "replace" : "push", {
			...entry,
			overlay: action.overlay,
		});
		renderOverlay(action.overlay);
	}

	function dispatchRoute(action: RouteAction) {
		if (pendingDismissal) return;
		if (entry.overlay) dismissOverlay(action);
		else performRouteAction(action);
	}

	function followLink(url: URL): boolean {
		const key = routeKey(url);
		if (
			!key ||
			(data
				? !Object.hasOwn(data.routes, key)
				: !url.pathname.endsWith(".html"))
		)
			return false;
		const fromLesson = data && !data.routes[current]?.isChapter;
		const toLesson = data && !data.routes[key]?.isChapter;
		if (key === current) dispatchRoute({ type: "section", url });
		else if (data?.routes[key]?.isChapter && fromLesson)
			dispatchRoute({ type: "course" });
		else
			dispatchRoute({
				type: "navigate",
				url,
				mode: fromLesson && toLesson ? "replace" : "push",
			});
		return true;
	}

	document.addEventListener("click", (event) => {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.altKey ||
			event.shiftKey
		)
			return;
		const link = (event.target as Element).closest<HTMLAnchorElement>(
			"a[href]",
		);
		if (!link || link.hasAttribute("download") || link.target === "_blank")
			return;
		const rawHref = link.getAttribute("href") || "";
		const url = rawHref.startsWith("#")
			? new URL(rawHref, location.href)
			: new URL(link.href);
		if (followLink(url)) event.preventDefault();
	});

	const labelLessonActions = createLessonActionDecorator(main);
	labelLessonActions();
	window.addEventListener("bk-page-loaded", labelLessonActions);

	const sheet = requiredElement<HTMLElement>(document, ".bk-sidebar");
	const resetSheet = attachSheetDismissGesture(
		sheet,
		() => visibleOverlay,
		() => dispatchOverlay({ type: "dismiss" }),
	);

	window.addEventListener("popstate", (event) => {
		entry = readPhoneEntry(event.state);
		const url = new URL(location.href);
		const pending = pendingDismissal;
		pendingDismissal = undefined;
		if (pending?.timer) clearTimeout(pending.timer);
		if (pending?.action && pending.index === entry.index && !entry.overlay) {
			performRouteAction(pending.action);
			return;
		}
		const staysOnRoute = url.href === routeUrl.href;
		renderOverlay(null, staysOnRoute && !entry.overlay);
		navigate(url, "pop", entry.overlay);
	});

	document.getElementById("bk-phone-back")?.addEventListener("click", () => {
		dispatchRoute({ type: "course" });
	});

	const search = createPhoneSearch({
		shell,
		base,
		screens,
		getCurrent: () => current,
		getData: () => data,
		loadData: load,
		onFollowLink: (url) => {
			followLink(url);
		},
		onDismiss: () => dispatchOverlay({ type: "dismiss" }),
	});

	const renderDrawer = bkWireSidebarToggle((action) => {
		if (action.type === "dismiss" || entry.overlay === action.panel)
			dispatchOverlay({ type: "dismiss" });
		else dispatchOverlay({ type: "open", overlay: action.panel });
	});

	function renderOverlay(overlay: PhoneOverlay | null, restoreFocus = true) {
		const previous = visibleOverlay;
		if (previous === overlay) return;
		visibleOverlay = overlay;
		revealToolbar();
		if (previous === "search") {
			search.close();
			if (!overlay && restoreFocus)
				document
					.getElementById("bk-phone-search")
					?.focus({ preventScroll: true });
		} else if (previous) {
			resetSheet();
			renderDrawer(null, !overlay && restoreFocus);
		}
		if (overlay === "search") search.open();
		else if (overlay) renderDrawer(overlay);
	}

	document
		.getElementById("bk-phone-search")
		?.addEventListener("click", () =>
			dispatchOverlay({ type: "open", overlay: "search" }),
		);
	registerNavigator(async (href, opts) => {
		const url = new URL(href, document.baseURI);
		const key = routeKey(url);
		if (!key) return false;
		if (!data) {
			try {
				await load();
			} catch {
				return false;
			}
		}
		if (!data || !Object.hasOwn(data.routes, key)) return false;
		if (key === current) {
			dispatchRoute({ type: "section", url });
			return true;
		}
		dispatchRoute({
			type: "navigate",
			url,
			mode: opts?.replace ? "replace" : "push",
		});
		return true;
	});

	renderOverlay(entry.overlay);
	void load()
		.then(() => {
			if (location.hash && location.hash !== "#top" && !visibleOverlay)
				jumpToHash(location.hash);
		})
		.catch(showError);
	return true;
}
