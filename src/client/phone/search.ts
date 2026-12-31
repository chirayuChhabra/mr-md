import type { PhoneAppData, PhoneRouteData } from "../../phone-app-data.js";
import {
	arrowIcon,
	preparePassages,
	requiredElement,
	type Screen,
	type SearchPassage,
} from "./types.js";

export interface PhoneSearchOptions {
	shell: HTMLElement;
	base: URL;
	screens: Map<string, Screen>;
	getCurrent: () => string;
	getData: () => PhoneAppData | undefined;
	loadData: () => Promise<PhoneAppData>;
	onFollowLink: (url: URL) => void;
	onDismiss: () => void;
}

function appendExcerpt(
	target: HTMLElement,
	passage: SearchPassage,
	words: string[],
): void {
	const { text: value, searchBody: lower } = passage;
	const positions = words
		.map((word) => lower.indexOf(word))
		.filter((at) => at >= 0);
	const from = positions.length ? Math.max(0, Math.min(...positions) - 36) : 0;
	const text = value.slice(from, from + 150);
	const excerpt = text.toLocaleLowerCase();
	if (from) target.append("…");
	let cursor = 0;
	while (cursor < text.length) {
		const hits = words
			.map((word) => ({
				at: excerpt.indexOf(word, cursor),
				length: word.length,
			}))
			.filter((hit) => hit.at >= cursor)
			.sort((a, b) => a.at - b.at || b.length - a.length);
		const hit = hits[0];
		if (!hit) {
			target.append(text.slice(cursor));
			break;
		}
		target.append(text.slice(cursor, hit.at));
		const mark = document.createElement("mark");
		mark.textContent = text.slice(hit.at, hit.at + hit.length);
		target.append(mark);
		cursor = hit.at + hit.length;
	}
	if (value.length > from + 150) target.append("…");
}

export function createPhoneSearch(opts: PhoneSearchOptions): {
	open: () => void;
	close: () => void;
} {
	const {
		shell,
		base,
		screens,
		getCurrent,
		getData,
		loadData,
		onFollowLink,
		onDismiss,
	} = opts;

	const searchDialog = document.createElement("dialog");
	searchDialog.className = "bk-phone-search-dialog";
	searchDialog.setAttribute("aria-labelledby", "bk-phone-search-title");
	searchDialog.innerHTML = `<header><div class="bk-phone-search-heading"><h2 id="bk-phone-search-title">Search this lesson</h2><p class="bk-phone-search-context"></p></div><button type="button" class="bk-phone-search-close" aria-label="Close search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button></header><div class="bk-phone-search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input id="bk-phone-search-input" aria-label="Search this lesson" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Search words or phrases"><button type="button" class="bk-phone-search-clear" aria-label="Clear search" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button></div><p role="status" aria-live="polite"></p><ul aria-label="Search results"></ul>`;
	shell.append(searchDialog);

	const searchInput = requiredElement<HTMLInputElement>(searchDialog, "input");
	const searchResults = requiredElement(searchDialog, "ul");
	const searchStatus = requiredElement(searchDialog, "[role=status]");
	const clearSearch = requiredElement<HTMLButtonElement>(
		searchDialog,
		".bk-phone-search-clear",
	);

	let searchIndex: SearchPassage[] = [];
	const authoredPassages = new Map<string, SearchPassage[]>();
	let searchRequest = 0;
	let searchTop = 80;

	function readSearchPassages(
		key: string,
		route: PhoneRouteData,
	): SearchPassage[] {
		const screen = screens.get(key);
		const cached = authoredPassages.get(key);
		if (!screen && cached) return cached;

		const root =
			screen?.element ??
			new DOMParser().parseFromString(route.main, "text/html");
		const matches: SearchPassage[] = [];
		let section = route.title;
		for (const el of preparePassages(root)) {
			if (/^H[1-4]$/.test(el.tagName))
				section = el.textContent?.trim() || section;
			const text = (
				el.getAttribute("data-mrmd-search-text") ??
				el.querySelector<HTMLTextAreaElement | HTMLInputElement>(
					"[data-mrmd-search-value]",
				)?.value ??
				el.textContent ??
				""
			)
				.replace(/\s+/g, " ")
				.trim();
			if (!text) continue;
			matches.push({
				key,
				id: el.id,
				title: route.title,
				section,
				text,
				searchText: `${section} ${text}`.toLocaleLowerCase(),
				searchSection: section.toLocaleLowerCase(),
				searchBody: text.toLocaleLowerCase(),
			});
		}
		if (screen) authoredPassages.delete(key);
		else authoredPassages.set(key, matches);
		return matches;
	}

	function filterLessons() {
		const query = searchInput.value.trim().toLocaleLowerCase();
		const words = [...new Set(query.split(/\s+/).filter(Boolean))];
		clearSearch.hidden = !searchInput.value;
		searchResults.replaceChildren();
		searchResults.hidden = !query;
		if (!query) {
			searchStatus.textContent =
				"Find a heading, explanation, or code example.";
			return;
		}
		const matches = searchIndex
			.map((item) => {
				if (!words.every((word) => item.searchText.includes(word)))
					return { item, score: -1 };
				return {
					item,
					score:
						Number(item.searchText.includes(query)) * 4 +
						Number(item.searchSection.includes(query)) * 8 +
						Number(item.searchBody.startsWith(query)) * 2,
				};
			})
			.filter((match) => match.score >= 0)
			.sort((a, b) => b.score - a.score);
		const groups = new Map<string, SearchPassage[]>();
		for (const { item } of matches.slice(0, 30)) {
			const group = groups.get(item.key) ?? [];
			group.push(item);
			groups.set(item.key, group);
		}
		for (const items of groups.values()) {
			if (shell.hasAttribute("data-is-chapter")) {
				const group = document.createElement("li");
				group.className = "bk-phone-search-group";
				group.textContent = items[0]?.title ?? "";
				searchResults.append(group);
			}
			for (const item of items) {
				const row = document.createElement("li");
				const link = document.createElement("a");
				const url = new URL(item.key, base);
				url.hash = item.id;
				link.href = url.href;
				const copy = document.createElement("span");
				copy.className = "bk-phone-search-result-copy";
				const title = document.createElement("strong");
				title.textContent = item.section || item.title;
				const excerpt = document.createElement("span");
				appendExcerpt(excerpt, item, words);
				copy.append(title, excerpt);
				const icon = document.createElement("span");
				icon.className = "bk-phone-search-result-arrow";
				icon.setAttribute("aria-hidden", "true");
				icon.innerHTML = arrowIcon();
				link.append(copy, icon);
				row.append(link);
				searchResults.append(row);
			}
		}
		searchStatus.textContent = matches.length
			? `${matches.length} ${matches.length === 1 ? "result" : "results"}${matches.length > 30 ? " · First 30 shown" : ""}`
			: `No results for “${searchInput.value.trim()}”. Try a different word.`;
	}

	clearSearch.addEventListener("click", () => {
		searchInput.value = "";
		filterLessons();
		searchInput.focus();
	});
	searchInput.addEventListener("keydown", (event) => {
		const first = searchResults.querySelector<HTMLAnchorElement>("a");
		if (event.key === "ArrowDown" && first) {
			event.preventDefault();
			first.focus();
		}
		if (event.key === "Enter" && first && !event.isComposing) {
			event.preventDefault();
			onFollowLink(new URL(first.href));
		}
	});
	searchResults.addEventListener("keydown", (event) => {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		const links = Array.from(
			searchResults.querySelectorAll<HTMLAnchorElement>("a"),
		);
		const at = links.indexOf(document.activeElement as HTMLAnchorElement);
		if (at < 0) return;
		event.preventDefault();
		if (event.key === "ArrowUp" && !at) searchInput.focus();
		else
			links[
				Math.min(
					links.length - 1,
					Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)),
				)
			]?.focus();
	});
	searchInput.addEventListener("input", filterLessons);
	searchDialog
		.querySelector(".bk-phone-search-close")
		?.addEventListener("click", onDismiss);
	searchDialog.addEventListener("click", (event) => {
		const bounds = searchDialog.getBoundingClientRect();
		if (
			event.target === searchDialog &&
			(event.clientX < bounds.left ||
				event.clientX > bounds.right ||
				event.clientY < bounds.top ||
				event.clientY > bounds.bottom)
		) {
			onDismiss();
		}
	});
	searchDialog.addEventListener("cancel", (event) => {
		event.preventDefault();
		onDismiss();
	});

	const fitSearch = () => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		searchDialog.style.setProperty(
			"--search-top",
			`${viewport.offsetTop + searchTop}px`,
		);
		searchDialog.style.setProperty(
			"--search-available",
			`${Math.max(120, viewport.height - searchTop - 16)}px`,
		);
		shell.toggleAttribute(
			"data-phone-keyboard",
			viewport.height < window.innerHeight * 0.75,
		);
	};
	window.visualViewport?.addEventListener("resize", fitSearch);
	window.visualViewport?.addEventListener("scroll", fitSearch);

	return {
		open() {
			const current = getCurrent();
			const inCourse = shell.hasAttribute("data-is-chapter");
			const label = inCourse ? "Search course" : "Search this lesson";
			searchInput.placeholder = inCourse
				? "Search all lessons…"
				: "Search this lesson…";
			requiredElement(searchDialog, ".bk-phone-search-context").textContent =
				inCourse
					? "All lessons in this course"
					: (getData()?.routes[current]?.title ?? document.title);
			searchInput.setAttribute("aria-label", label);
			requiredElement(searchDialog, "h2").textContent = label;
			searchIndex = [];
			searchResults.replaceChildren();
			searchInput.value = "";
			clearSearch.hidden = true;
			searchResults.hidden = true;
			const viewport = window.visualViewport;
			searchTop = Math.min(80, (viewport?.height ?? window.innerHeight) * 0.1);
			searchDialog.style.setProperty(
				"--search-top",
				`${(viewport?.offsetTop ?? 0) + searchTop}px`,
			);
			searchDialog.showModal();
			fitSearch();
			searchInput.focus();
			searchStatus.textContent = "Loading search…";
			const request = ++searchRequest;
			void loadData()
				.then((bundle) => {
					if (request !== searchRequest || !searchDialog.open) return;
					const activeKey = getCurrent();
					const activeRoute = bundle.routes[activeKey];
					if (!activeRoute) throw new Error("Missing lesson for search");
					const routes = inCourse
						? Object.entries(bundle.routes).filter(
								([, route]) => !route.isChapter,
							)
						: [[activeKey, activeRoute] as const];
					searchIndex = routes.flatMap(([key, route]) =>
						readSearchPassages(key, route),
					);
					filterLessons();
				})
				.catch(() => {
					if (request !== searchRequest || !searchDialog.open) return;
					searchStatus.textContent =
						"Could not load search. Close and try again.";
				});
		},
		close() {
			searchRequest++;
			searchDialog.close();
		},
	};
}
