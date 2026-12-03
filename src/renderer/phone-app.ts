import { createRequire } from "node:module";
import type { DefaultTreeAdapterMap } from "parse5";
import type { PhoneRouteData } from "../phone-app-data.js";

// Use the same synchronous loader as jsdom for the shared parse5 dependency.
const { parse, parseFragment, serialize } = createRequire(import.meta.url)(
	"parse5",
) as typeof import("parse5");

const MARIMO_PHONE_NOTICE_HTML = `<div class="bk-phone-sim-notice">
  <svg class="bk-phone-device" aria-hidden="true" width="32" height="24" viewBox="0 0 32 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1" y="1" width="25" height="18" rx="2"/><path d="M8 23h12m-6-4v4"/><rect x="23" y="9" width="8" height="14" rx="1.5"/></svg>
  <div class="bk-phone-sim-notice-title">Open on desktop</div>
  <div class="bk-phone-sim-notice-body">This interactive notebook needs a larger screen. You can keep reading here.</div>
</div>`;

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
function hasClass(node: Node, name: string): node is Element {
	return (
		"attrs" in node &&
		node.attrs.some(
			(attr) => attr.name === "class" && attr.value.split(/\s+/).includes(name),
		)
	);
}
function find(node: Node, check: (node: Node) => boolean): Element | undefined {
	if (check(node) && "tagName" in node) return node;
	if ("childNodes" in node)
		for (const child of node.childNodes) {
			const result = find(child, check);
			if (result) return result;
		}
}
function prune(node: Node) {
	if (!("childNodes" in node)) return;
	node.childNodes = node.childNodes.filter((child) => {
		if (!("tagName" in child)) return true;
		if (child.tagName === "template") return false;
		if (
			child.tagName === "iframe" &&
			(hasClass(node, "bk-embed-interactive") ||
				child.attrs.some(
					(attr) =>
						attr.name === "srcdoc" || attr.name === "data-bk-marimo-srcdoc",
				))
		)
			return false;
		if (
			child.tagName === "script" &&
			!child.attrs.some(
				(attr) => attr.name === "type" && attr.value === "application/json",
			)
		)
			return false;
		if (
			[
				"bk-chapter-dashboard",
				"bk-phone-reading-header",
				"bk-sidebar-expand",
			].some((name) => hasClass(child, name))
		)
			return false;
		if (hasClass(child, "bk-object")) {
			const notice = find(child, (el) => hasClass(el, "bk-phone-sim-notice"));
			if (notice) {
				const header = find(child, (el) => hasClass(el, "bk-object-header"));
				child.childNodes = header ? [header, notice] : [notice];
			}
		}
		if (hasClass(child, "bk-marimo-stage")) {
			const hasIsolatedFrame = find(
				child,
				(el) =>
					"tagName" in el &&
					el.tagName === "iframe" &&
					el.attrs.some(
						(attr) =>
							attr.name === "srcdoc" || attr.name === "data-bk-marimo-srcdoc",
					),
			);
			if (hasIsolatedFrame) {
				child.childNodes = parseFragment(MARIMO_PHONE_NOTICE_HTML).childNodes;
				return true;
			}
		}
		prune(child);
		return true;
	});
}

/** The phone receives reading views, without desktop simulation runtimes or page chrome. */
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
