import type { ResolvedExtensionLessonBadge } from "../../extensions/registry.js";
import type { BuildOptions, Chapter, Lesson } from "../../types.js";
import { escAttr, escHtml } from "../blocks.js";

export interface LessonStats {
	mediaCount: number;
	estimatedMinutes: number;
	badges: ResolvedExtensionLessonBadge[];
}

export function getLessonStats(
	lesson: Lesson,
	options?: BuildOptions,
): LessonStats {
	const blocks = lesson.blocks || [];
	let words = 0;
	let mediaCount = 0;

	for (const block of blocks) {
		if (block.type === "youtube" || block.type === "media") {
			mediaCount++;
		} else if (
			block.type === "markdown" ||
			block.type === "heading" ||
			block.type === "section"
		) {
			const textBlock = block as {
				src?: string;
				title?: string;
				label?: string;
			};
			const text = textBlock.src || textBlock.title || textBlock.label || "";
			words += text.trim().split(/\s+/).filter(Boolean).length;
		}
	}

	const badges = options?.extensionRegistry
		? options.extensionRegistry.collectLessonBadges(lesson, options)
		: [];
	const badgeMinutes = badges.reduce(
		(sum, badge) =>
			sum +
			(typeof badge.minutes === "number" && badge.minutes > 0
				? badge.minutes
				: 0),
		0,
	);

	const estimatedMinutes = Math.max(
		1,
		Math.round(words / 180 + badgeMinutes) + mediaCount * 2,
	);

	return { mediaCount, estimatedMinutes, badges };
}

export function renderChapterTimeline(
	chapter: Chapter,
	options?: BuildOptions,
): string {
	const timelineHtml = `
<div class="bk-chapter-timeline-wrapper">
  <div class="bk-chapter-timeline">
    ${chapter.lessons
			.map((lesson, idx) => {
				const stats = getLessonStats(lesson, options);
				const isRead = lesson.meta.status === "read";
				const indexFormatted = String(idx + 1).padStart(2, "0");
				const badgesHtml = stats.badges
					.map((badge) => {
						const badgeIdAttr = badge.id
							? ` data-badge-id="${escAttr(badge.id)}"`
							: "";
						const titleAttr = badge.title
							? ` title="${escAttr(badge.title)}"`
							: "";
						const iconHtml = badge.icon ?? "";
						return `<span class="bk-card-badge bk-badge-ext"${badgeIdAttr}${titleAttr}>${iconHtml}<span>${escHtml(badge.label)}</span></span>`;
					})
					.join("");

				return `
      <a href="${escAttr(lesson.meta.slug)}.html" class="bk-timeline-card bk-status-${lesson.meta.status ?? "unread"}" data-lesson-slug="${escAttr(lesson.meta.slug)}">
        <div class="bk-timeline-node">
          <span class="bk-timeline-node-index">${indexFormatted}</span>
        </div>
        <div class="bk-timeline-content">
          <div class="bk-timeline-card-meta">
            <div class="bk-card-badges">
              <span class="bk-card-badge bk-badge-lesson">Lesson ${idx + 1}</span>
              ${badgesHtml}
              <span class="bk-card-badge bk-badge-time">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                <span>~${stats.estimatedMinutes}m</span>
              </span>
            </div>
            <span class="bk-card-status-label">${isRead ? "Completed" : "Start"}</span>
          </div>
          <h3 class="bk-timeline-title" style="view-transition-name: title-${escAttr(lesson.meta.slug)}">${escHtml(lesson.meta.title)}</h3>
          ${lesson.meta.description ? `<p class="bk-timeline-desc">${escHtml(lesson.meta.description)}</p>` : ""}
          <div class="bk-timeline-footer">
            <span class="bk-timeline-action">
              ${isRead ? "Review Lesson" : "Start Lesson"} 
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-7-7 7 7-7 7"/></svg>
            </span>
          </div>
        </div>
      </a>
    `;
			})
			.join("")}
  </div>
</div>
<script>
  if (!CSS.supports('(animation-timeline: view()) and (animation-range: entry)')) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('js-visible');
            entry.target.classList.remove('js-hidden');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.1 }
    );
    document.querySelectorAll('.bk-timeline-card').forEach((el) => {
      el.classList.add('js-hidden');
      observer.observe(el);
    });
  }
</script>`;
	return timelineHtml;
}
