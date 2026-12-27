export function escHtml(str: string): string {
	return str
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

export function escAttr(str: string): string {
	return escHtml(str);
}

export function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

export function mdInline(
	text: string,
	renderMarkdown?: (markdown: string) => string,
): string {
	if (!renderMarkdown) return escHtml(text);
	let rendered = renderMarkdown(text).trim();
	// Core's ctx.renderMarkdown() wraps output in <div class="bk-markdown">...</div>.
	const wrapper = rendered.match(
		/^<div class="bk-markdown">([\s\S]*)<\/div>$/i,
	);
	if (wrapper) {
		rendered = wrapper[1].trim();
	}
	const singleParagraph = rendered.match(/^<p>([\s\S]*)<\/p>$/i);
	if (singleParagraph && !/<\/p>\s*<p/i.test(singleParagraph[1])) {
		return singleParagraph[1].trim();
	}
	return rendered;
}

export function blockChrome(
	kind: string,
	label: string | undefined,
	caption: string | undefined,
	body: string,
	accent = "neutral",
	allowMaximize = true,
	id?: string,
	headerActions?: string,
	renderMarkdown?: (markdown: string) => string,
): string {
	const isLab = body.includes('class="bk-sim-workspace"');
	const actions = [
		headerActions || "",
		allowMaximize
			? `<button type="button" class="bk-object-maximize" ${isLab ? 'data-bk-lab-entry aria-label="Open lab" title="Open lab"' : 'aria-label="Expand Lab" title="Expand Lab"'}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
        ${isLab ? "<span>Open lab</span>" : ""}
      </button>`
			: "",
	]
		.filter(Boolean)
		.join("\n");

	return `<figure ${id ? `id="${escAttr(id)}" ` : ""}class="bk-object bk-object--${escAttr(accent)}">
    <div class="bk-object-header">
      <span class="bk-object-kicker">${escHtml(kind)}</span>
      ${label ? `<span class="bk-object-title">${escHtml(label)}</span>` : ""}
      <div class="bk-expanded-sim-picker" hidden></div>
      ${actions ? `<div class="bk-object-actions">${actions}</div>` : ""}
    </div>
    ${body}
    ${caption ? `<figcaption class="bk-caption">${mdInline(caption, renderMarkdown)}</figcaption>` : ""}
  </figure>`;
}
