import type { BuildOptions, Chapter } from "../types.js";
import { escAttr, escHtml } from "./blocks.js";
import { renderPhoneChapter } from "./components/phone-chapter.js";
import {
	getLessonStats,
	renderChapterTimeline,
} from "./components/timeline.js";
import { renderLayout } from "./html.js";

interface AggregatedBadgeSummary {
	key: string;
	count: number;
	label: string;
	summaryLabel?: string;
	pluralLabel?: string;
	icon?: string;
}

export function renderChapterContent(
	chapter: Chapter,
	options?: BuildOptions,
): {
	navHtml: string;
	contentHtml: string;
	breadcrumbsHtml: string;
} {
	const lessons = chapter.lessons || [];
	const navHtml = lessons
		.map(
			(l) =>
				`<a href="${escAttr(l.meta.slug)}.html" class="bk-nav-item bk-nav-chapter">${escHtml(l.meta.title)}</a>`,
		)
		.join("\n");

	let totalMinutes = 0;
	const summaryByKey = new Map<string, AggregatedBadgeSummary>();

	for (const lesson of lessons) {
		const s = getLessonStats(lesson, options);
		totalMinutes += s.estimatedMinutes;
		for (const badge of s.badges) {
			const key = badge.id ?? badge.summaryLabel ?? badge.label;
			const increment =
				typeof badge.count === "number" && Number.isFinite(badge.count)
					? badge.count
					: 1;
			const existing = summaryByKey.get(key);
			if (existing) {
				existing.count += increment;
				if (!existing.icon && badge.icon) existing.icon = badge.icon;
				if (!existing.summaryLabel && badge.summaryLabel) {
					existing.summaryLabel = badge.summaryLabel;
				}
				if (!existing.pluralLabel && badge.pluralLabel) {
					existing.pluralLabel = badge.pluralLabel;
				}
			} else {
				summaryByKey.set(key, {
					key,
					count: increment,
					label: badge.label,
					summaryLabel: badge.summaryLabel,
					pluralLabel: badge.pluralLabel,
					icon: badge.icon,
				});
			}
		}
	}

	const badgeStatsHtml = Array.from(summaryByKey.values())
		.filter((entry) => entry.count > 0)
		.map((entry) => {
			const singularText = entry.summaryLabel ?? entry.label;
			const pluralText = entry.pluralLabel ?? entry.summaryLabel ?? entry.label;
			const displayLabel = entry.count === 1 ? singularText : pluralText;
			return `<div class="bk-chapter-stat" data-badge-id="${escAttr(entry.key)}">
            ${entry.icon ?? ""}
            <span><strong>${entry.count}</strong> ${escHtml(displayLabel)}</span>
          </div>`;
		})
		.join("\n          ");

	const totalLessons = lessons.length;
	const firstLessonSlug = lessons[0]?.meta?.slug;
	const timelineHtml = renderChapterTimeline(chapter, options);

	const breadcrumbsHtml = `
		<span class="bk-topbar-crumb-item bk-topbar-crumb-current">${escHtml(chapter.meta.title)}</span>
	`;

	const eyebrowText = chapter.meta.eyebrow
		? String(chapter.meta.eyebrow).trim()
		: "";

	const contentHtml = `
    ${renderPhoneChapter(chapter, options)}
    <article class="bk-content bk-chapter-dashboard" style="max-width: 1024px; margin: 0 auto;">
      <header class="bk-hero bk-chapter-hero">
        <div class="bk-chapter-eyebrow-row">
          ${eyebrowText ? `<p class="bk-eyebrow">${escHtml(eyebrowText)}</p>` : `<span class="bk-eyebrow-spacer"></span>`}
          <span class="bk-chapter-lesson-counter">${totalLessons} ${totalLessons === 1 ? "Lesson" : "Lessons"}</span>
        </div>
        <h1>${escHtml(chapter.meta.title)}</h1>
        ${chapter.meta.description ? `<p class="bk-deck">${escHtml(chapter.meta.description)}</p>` : ""}

        <div class="bk-chapter-stats-bar">
          <div class="bk-chapter-stat">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg>
            <span><strong>${totalLessons}</strong> ${totalLessons === 1 ? "Lesson" : "Lessons"}</span>
          </div>
          ${badgeStatsHtml}
          <div class="bk-chapter-stat">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
            <span><strong>~${totalMinutes}</strong> min total</span>
          </div>
        </div>

        ${
					firstLessonSlug
						? `<div class="bk-chapter-hero-actions">
          <a href="${escAttr(firstLessonSlug)}.html" class="bk-hero-start-btn" id="bk-hero-continue-btn">
            <span>Start Learning</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
          </a>
        </div>`
						: ""
				}
      </header>
      ${timelineHtml}
    </article>
	`;

	return { navHtml, contentHtml, breadcrumbsHtml };
}

export function renderChapter(
	chapter: Chapter,
	opts: BuildOptions = {},
): string {
	const { navHtml, contentHtml, breadcrumbsHtml } = renderChapterContent(
		chapter,
		opts,
	);
	const defaultRender = () =>
		renderLayout(
			chapter.meta.title,
			chapter.meta.description,
			navHtml,
			contentHtml,
			opts,
			"",
			"",
			breadcrumbsHtml,
			true,
			undefined,
			{ chapter },
		);
	if (opts.extensionRegistry) {
		return opts.extensionRegistry.renderChapterLayout(
			chapter,
			opts,
			defaultRender,
		);
	}
	return defaultRender();
}
