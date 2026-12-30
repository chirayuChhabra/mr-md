import { createRequire } from "node:module";
import type { DefaultTreeAdapterMap } from "parse5";
import type { PhoneRouteData } from "../phone-app-data.js";

// Use the same synchronous loader as jsdom for the shared parse5 dependency.
const { parse, serialize } = createRequire(import.meta.url)(
	"parse5",
) as typeof import("parse5");

type Node = DefaultTreeAdapterMap["node"];
type ChildNode = DefaultTreeAdapterMap["childNode"];
type Element = DefaultTreeAdapterMap["element"];

function hasClass(node: Node, name: string): node is Element {
	return (
		"attrs" in node &&
		node.attrs.some(
			(attr) => attr.name === "class" && attr.value.split(/\s+/).includes(name),
		)
	);
}

function hasAttr(node: Element, name: string, value?: string): boolean {
	return node.attrs.some(
		(attr) =>
			attr.name === name && (value === undefined || attr.value === value),
	);
}

function getAttr(node: Element, name: string): string | undefined {
	return node.attrs.find((attr) => attr.name === name)?.value;
}

function find(node: Node, check: (node: Node) => boolean): Element | undefined {
	if (check(node) && "tagName" in node) return node;
	if ("childNodes" in node)
		for (const child of node.childNodes) {
			const result = find(child, check);
			if (result) return result;
		}
}

function findDirectPhoneTemplate(node: Element): Element | undefined {
	for (const child of node.childNodes) {
		if (
			"tagName" in child &&
			child.tagName === "template" &&
			hasAttr(child, "data-mrmd-phone-view", "true")
		) {
			return child;
		}
	}
	return undefined;
}

function extractTemplateChildren(template: Element): ChildNode[] {
	const content = (
		template as Element & { content?: { childNodes?: ChildNode[] } }
	).content;
	if (content && Array.isArray(content.childNodes)) {
		return content.childNodes;
	}
	return template.childNodes ?? [];
}

function prune(node: Node) {
	if (!("childNodes" in node)) return;
	const nextChildren: ChildNode[] = [];
	for (const child of node.childNodes) {
		if (!("tagName" in child)) {
			nextChildren.push(child);
			continue;
		}
		// If an extension block supplied an explicit `phone` view via template,
		// replace the desktop block element with its mobile-targeted nodes and prune
		// those replacement nodes through a temporary container so top-level scripts/iframes
		// cannot bypass pruning.
		const phoneTemplate = findDirectPhoneTemplate(child);
		if (phoneTemplate) {
			const searchText = getAttr(child, "data-mrmd-search-text");
			const tempContainer = {
				childNodes: [...extractTemplateChildren(phoneTemplate)],
			} as unknown as Node;
			prune(tempContainer);
			const safeReplacements = (tempContainer as { childNodes: ChildNode[] })
				.childNodes;
			if (searchText) {
				const firstEl = safeReplacements.find(
					(n): n is Element => "tagName" in n,
				);
				if (firstEl && !hasAttr(firstEl, "data-mrmd-search-text")) {
					firstEl.attrs.push({
						name: "data-mrmd-search-text",
						value: searchText,
					});
				}
			}
			for (const rep of safeReplacements) {
				nextChildren.push(rep);
			}
			continue;
		}
		if (child.tagName === "template") continue;
		if (hasAttr(child, "data-bk-phone-prune", "true")) continue;
		if (
			child.tagName === "iframe" &&
			(hasClass(node, "bk-embed-interactive") ||
				child.attrs.some(
					(attr) =>
						attr.name === "srcdoc" || attr.name === "data-bk-iframe-srcdoc",
				))
		) {
			continue;
		}
		if (
			child.tagName === "script" &&
			!hasAttr(child, "type", "application/json")
		) {
			continue;
		}
		if (
			[
				"bk-chapter-dashboard",
				"bk-phone-reading-header",
				"bk-sidebar-expand",
			].some((name) => hasClass(child, name))
		) {
			continue;
		}
		if (hasClass(child, "bk-object")) {
			const notice = find(child, (el) => hasClass(el, "bk-phone-sim-notice"));
			if (notice) {
				const header = find(child, (el) => hasClass(el, "bk-object-header"));
				child.childNodes = header ? [header, notice] : [notice];
			}
		}
		prune(child);
		nextChildren.push(child);
	}
	node.childNodes = nextChildren;
}

/** The phone receives reading views, honoring explicit extension `phone` targets when provided. */
export function phoneRouteFromHtml(
	html: string,
	title: string,
	isChapter: boolean,
): PhoneRouteData {
	const doc = parse(html);
	const main = find(doc, (node) => hasClass(node, "bk-main"));
	const nav = find(doc, (node) => hasClass(node, "bk-nav"));
	if (!main || !nav) throw new Error(`Missing phone view: ${title}`);
	prune(main);
	return { title, isChapter, main: serialize(main), nav: serialize(nav) };
}
