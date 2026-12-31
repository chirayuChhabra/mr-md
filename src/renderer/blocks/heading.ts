import type { BuildOptions, HeadingBlock, Lesson } from "../../types.js";
import { mdToHtml } from "../markdown/index.js";
import { type NavItem, resolveContent } from "../utils.js";

export function renderHeading(
	block: HeadingBlock,
	idx: number,
	options: BuildOptions,
	lesson?: Lesson,
): { html: string; navItems?: NavItem[] } {
	let md = resolveContent(block.src, options, "md");
	if (!md.includes("\n") && !md.startsWith("#")) {
		md = `## ${md}`;
	}
	const { html, title } = mdToHtml(
		md,
		options,
		undefined,
		options.extensionRegistry?.getHeadingCounter(options, lesson),
	);
	const label =
		block.title ||
		title ||
		(typeof block.src === "string" && !block.src.includes(".md")
			? block.src
			: "Heading");
	const id = `heading-${idx}`;
	return {
		html: `<section id="${id}" class="bk-section bk-heading">${html}</section>`,
		navItems: [{ id, label, kind: "heading" }],
	};
}
