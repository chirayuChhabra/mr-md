import { bkIsPhone } from "../device.js";

let activeScrollSpyCleanup: (() => void) | null = null;
let activeScrollProgressCleanup: (() => void) | null = null;

export function bkWireScrollSpy(): void {
	if (activeScrollSpyCleanup) {
		activeScrollSpyCleanup();
		activeScrollSpyCleanup = null;
	}

	const navLinks = document.querySelectorAll<HTMLElement>(".bk-nav-item");
	if (!navLinks.length) return;

	const nav = document.querySelector<HTMLElement>(".bk-nav");
	let pill = document.querySelector<HTMLElement>(".bk-nav-active-pill");
	if (nav && !pill) {
		pill = document.createElement("div");
		pill.className = "bk-nav-active-pill";
		nav.prepend(pill);
	}

	const sections: {
		id: string;
		el: HTMLElement;
		link: HTMLElement;
	}[] = [];
	navLinks.forEach((l) => {
		const id = l.dataset.id;
		if (id) {
			const el = document.getElementById(id);
			if (el) sections.push({ id, el, link: l });
		}
	});

	if (!sections.length) return;

	let currentActiveIdx = -1;
	let isClickScrolling = false;
	let scrollLockTimer: ReturnType<typeof setTimeout> | null = null;

	function setActive(idx: number, smoothSidebar = true) {
		if (idx < 0 || idx >= sections.length) return;
		if (idx === currentActiveIdx) return;
		currentActiveIdx = idx;

		const target = sections[idx];
		sections.forEach((s, i) => {
			if (i === idx) {
				s.link.classList.add("active");
			} else {
				s.link.classList.remove("active");
			}
		});

		if (pill && target) {
			pill.style.top = `${target.link.offsetTop}px`;
			pill.style.height = `${target.link.offsetHeight}px`;
			pill.style.opacity = "1";

			const sidebar = document.querySelector<HTMLElement>(".bk-sidebar");
			if (sidebar) {
				const linkRect = target.link.getBoundingClientRect();
				const sidebarRect = sidebar.getBoundingClientRect();
				const buffer = 32;

				if (linkRect.bottom > sidebarRect.bottom) {
					sidebar.scrollTo({
						top:
							sidebar.scrollTop +
							(linkRect.bottom - sidebarRect.bottom + buffer),
						behavior: smoothSidebar ? "smooth" : "auto",
					});
				} else if (linkRect.top < sidebarRect.top) {
					sidebar.scrollTo({
						top: sidebar.scrollTop - (sidebarRect.top - linkRect.top + buffer),
						behavior: smoothSidebar ? "smooth" : "auto",
					});
				}
			}
		}

		const topbarSection = document.querySelector<HTMLElement>(
			".bk-topbar-active-section",
		);
		const topbarSep = document.querySelector<HTMLElement>(
			".bk-topbar-active-sep",
		);
		if (topbarSection && topbarSep) {
			const label = target?.link?.textContent?.trim() || "";
			if (label && idx > 0) {
				topbarSection.textContent = label;
				topbarSection.setAttribute("href", `#${target.id}`);
				topbarSection.style.display = "";
				topbarSep.style.display = "";
			} else {
				topbarSection.style.display = "none";
				topbarSep.style.display = "none";
			}
		}
	}

	const mainScrollContainer = document.querySelector<HTMLElement>(".bk-main");
	const scrollTarget: EventTarget = mainScrollContainer || window;

	function getScrollActiveIndex(): number {
		if (!sections.length) return 0;

		const container = mainScrollContainer || document.documentElement;
		const scrollTop = mainScrollContainer
			? mainScrollContainer.scrollTop
			: window.scrollY;
		const scrollHeight = container.scrollHeight;
		const clientHeight = mainScrollContainer
			? mainScrollContainer.clientHeight
			: window.innerHeight;

		if (scrollHeight - scrollTop <= clientHeight + 40) {
			return sections.length - 1;
		}
		if (scrollTop < 40) {
			return 0;
		}

		const containerTop = mainScrollContainer
			? mainScrollContainer.getBoundingClientRect().top
			: 0;
		const threshold = 140;

		let bestIdx = 0;
		for (let i = 0; i < sections.length; i++) {
			const rect = sections[i].el.getBoundingClientRect();
			const relativeTop = rect.top - containerTop;
			if (relativeTop <= threshold) {
				bestIdx = i;
			} else {
				break;
			}
		}

		return bestIdx;
	}

	let ticking = false;
	let rafId = 0;
	const onScroll = () => {
		if (isClickScrolling) return;
		if (!ticking) {
			ticking = true;
			rafId = requestAnimationFrame(() => {
				rafId = 0;
				if (!isClickScrolling) {
					setActive(getScrollActiveIndex());
				}
				ticking = false;
			});
		}
	};

	const cancelClickLock = () => {
		if (isClickScrolling) {
			isClickScrolling = false;
			if (scrollLockTimer) clearTimeout(scrollLockTimer);
		}
	};

	const onNavClick = (e: MouseEvent) => {
		const target = (e.target as HTMLElement | null)?.closest(
			".bk-nav-item",
		) as HTMLElement | null;
		if (!target) return;
		const idx = sections.findIndex((s) => s.link === target);
		if (idx !== -1) {
			setActive(idx);
			isClickScrolling = true;
			if (scrollLockTimer) clearTimeout(scrollLockTimer);
			scrollLockTimer = setTimeout(() => {
				isClickScrolling = false;
			}, 800);
		}
	};

	const onHashNav = (e: Event) => {
		const id = (e as CustomEvent<string>).detail;
		if (!id) return;
		const idx = sections.findIndex((s) => s.id === id);
		if (idx !== -1) {
			setActive(idx);
			isClickScrolling = true;
			if (scrollLockTimer) clearTimeout(scrollLockTimer);
			scrollLockTimer = setTimeout(() => {
				isClickScrolling = false;
			}, 800);
		}
	};

	scrollTarget.addEventListener("scroll", onScroll, { passive: true });
	scrollTarget.addEventListener("wheel", cancelClickLock, { passive: true });
	scrollTarget.addEventListener("touchstart", cancelClickLock, {
		passive: true,
	});
	if (nav) nav.addEventListener("click", onNavClick as EventListener);
	window.addEventListener("bk-hash-nav", onHashNav);

	activeScrollSpyCleanup = () => {
		scrollTarget.removeEventListener("scroll", onScroll);
		scrollTarget.removeEventListener("wheel", cancelClickLock);
		scrollTarget.removeEventListener("touchstart", cancelClickLock);
		if (nav) nav.removeEventListener("click", onNavClick as EventListener);
		window.removeEventListener("bk-hash-nav", onHashNav);
		if (scrollLockTimer) clearTimeout(scrollLockTimer);
		if (rafId) cancelAnimationFrame(rafId);
	};

	const initialHash = window.location.hash.slice(1);
	const initialIdx = initialHash
		? sections.findIndex((s) => s.id === initialHash)
		: -1;
	setActive(initialIdx !== -1 ? initialIdx : getScrollActiveIndex(), false);
}

function readLocalStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeLocalStorage(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {}
}

export function bkWireLastLessonTracking(): void {
	const path = window.location.pathname;
	const isChapterPage =
		document.querySelector(".bk-chapter-timeline, .bk-phone-catalogue") !==
		null;

	if (!isChapterPage) {
		const lessonPath = path.replace(/\/$/, "").split("/").pop();
		if (lessonPath) {
			const slug = lessonPath.replace(".html", "");
			writeLocalStorage("mr-md-last-lesson", slug);
		}
		return;
	}

	const lastLesson = readLocalStorage("mr-md-last-lesson");
	for (const link of document.querySelectorAll<HTMLAnchorElement>(
		"[data-phone-lesson]",
	)) {
		const slug = link.dataset.phoneLesson;
		const status = link.querySelector(".bk-phone-lesson-status");
		if (status && readLocalStorage(`mr-md-completed:${slug}`) === "true") {
			status.textContent = " · Completed";
		}
		const active = slug === lastLesson;
		link.classList.toggle("is-active", active);
		if (active) link.setAttribute("aria-current", "location");
		else link.removeAttribute("aria-current");
		if (!active) continue;
		if (status) status.textContent = " · In progress";
		const start = document.querySelector<HTMLAnchorElement>(".bk-phone-start");
		const startLabel = start?.querySelector("span");
		if (start && startLabel) {
			start.href = link.href;
			startLabel.textContent = "Continue learning";
		}
	}

	const cards = document.querySelectorAll(".bk-timeline-card");
	const continueBtn = document.getElementById("bk-hero-continue-btn");
	let lastCardTitle = "";
	let lastCardHref = "";

	for (const card of cards) {
		const href = (card as HTMLAnchorElement).href;
		if (!href) continue;

		const cardUrl = new URL(href, window.location.href);
		const cardPath = cardUrl.pathname
			.replace(/\/$/, "")
			.split("/")
			.pop()
			?.replace(".html", "");

		if (
			cardPath &&
			readLocalStorage(`mr-md-completed:${cardPath}`) === "true"
		) {
			card.classList.remove("bk-status-unread");
			card.classList.add("bk-status-read", "bk-status-completed");
			const label = card.querySelector(".bk-card-status-label");
			if (label) label.textContent = "Completed";
		}

		if (cardPath === lastLesson) {
			if (!bkIsPhone())
				card.scrollIntoView({ behavior: "auto", block: "center" });
			card.classList.add("bk-last-opened");
			const titleEl = card.querySelector(".bk-timeline-title");
			if (titleEl) lastCardTitle = titleEl.textContent?.trim() || "";
			lastCardHref = card.getAttribute("href") || "";
		}
	}

	if (continueBtn && lastCardTitle && lastCardHref) {
		continueBtn.setAttribute("href", lastCardHref);
		const span = continueBtn.querySelector("span");
		if (span) span.textContent = `Continue: ${lastCardTitle}`;
	}
}

export function bkWireScrollProgress(): void {
	if (activeScrollProgressCleanup) {
		activeScrollProgressCleanup();
		activeScrollProgressCleanup = null;
	}

	const main = document.querySelector<HTMLElement>(".bk-main");
	const progressBar = document.getElementById("bk-scroll-progress-bar");
	const percentText = document.getElementById("bk-reading-percent");
	if (!progressBar && !percentText) return;

	const target: EventTarget = main || window;

	const updateProgress = () => {
		const container = main || document.documentElement;
		const scrollTop = main ? main.scrollTop : window.scrollY;
		const scrollHeight = container.scrollHeight;
		const clientHeight = main ? main.clientHeight : window.innerHeight;
		const maxScroll = scrollHeight - clientHeight;

		let percent = 0;
		if (maxScroll > 0) {
			percent = Math.min(
				100,
				Math.max(0, Math.round((scrollTop / maxScroll) * 100)),
			);
		}

		if (progressBar) {
			progressBar.style.width = `${percent}%`;
		}
		if (percentText) {
			percentText.textContent = `${percent}%`;
		}

		if (percent >= 85) {
			const path = window.location.pathname;
			const isChapterPage =
				document.querySelector(".bk-chapter-timeline, .bk-phone-catalogue") !==
				null;
			if (!isChapterPage) {
				const lessonSlug = path
					.replace(/\/$/, "")
					.split("/")
					.pop()
					?.replace(".html", "");
				if (lessonSlug) {
					writeLocalStorage(`mr-md-completed:${lessonSlug}`, "true");
				}
			}
		}
	};

	let ticking = false;
	let rafId = 0;
	const onScroll = () => {
		if (!ticking) {
			ticking = true;
			rafId = requestAnimationFrame(() => {
				rafId = 0;
				updateProgress();
				ticking = false;
			});
		}
	};

	target.addEventListener("scroll", onScroll, { passive: true });
	activeScrollProgressCleanup = () => {
		target.removeEventListener("scroll", onScroll);
		if (rafId) cancelAnimationFrame(rafId);
	};

	updateProgress();
}
