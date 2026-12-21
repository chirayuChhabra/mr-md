import type { BuildOptions, Lesson, SectionBlock } from "../../types.js";
import { mdToHtml } from "../markdown/index.js";
import { type NavItem, resolveContent } from "../utils.js";

export function renderSection(
	block: SectionBlock,
	idx: number,
	options: BuildOptions,
	lesson?: Lesson,
): { html: string; navItems?: NavItem[] } {
	let md = resolveContent(block.src, options, "md");
	if (!md.includes("\n") && !md.startsWith("#")) {
		md = `### ${md}`;
	}
	const { html, title } = mdToHtml(
		md,
		options,
		undefined,
		options.extensionRegistry?.getHeadingCounter(options, lesson),
	);
	const label =
		block.label ||
		title ||
		(typeof block.src === "string" && !block.src.includes(".md")
			? block.src
			: "Section");
	const id = `section-${idx}`;
	return {
		html: `<section id="${id}" class="bk-section bk-subsection">${html}</section>`,
		navItems: [{ id, label, kind: "section" }],
	};
}
