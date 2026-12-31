---
title: Extensions
slug: extensions
description: "Extend mr-md with custom blocks, parser hooks, UI slots, the right-side extension bar, layout overrides, and dev-server routes."
author: Mr-Md Team
tags: [extensions, plugins, security, activity-bar, api]
---

# Extensions

`mr-md` exposes a versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`) from `mr-md/extensions`. Extensions can add custom blocks, transform Markdown, inject UI slots, add buttons to the native right-side extension bar, replace page layouts, emit build artifacts, and mount dev-server routes.

## Quick Start

Create an extension module (for example `./extensions/my-ext/index.ts`) using `defineExtension()`:

```ts
import { defineExtension } from "mr-md/extensions";

export default defineExtension({
  name: "my-ext",
  permissions: ["blocks", "assets", "scripts"],
  styles: ["./style.css"],
  clientEntry: "./client.ts",

  blocks: {
    "my-widget": {
      render(block) {
        const props = block.type === "extension" ? block.props : {};
        const encoded = JSON.stringify(props).replace(/'/g, "&#39;");
        return {
          html: `<div class="my-widget" data-mrmd-ext="my-widget" data-mrmd-props='${encoded}'></div>`,
        };
      },
    },
  },
});
```

Register it in `mrmd.config.json`. Under the default `trusted` security mode, declared hooks run automatically; add `extensionSecurity.allow` when using `restricted` or `strict` mode (or to grant `rawHtml`):

```json
{
  "extensions": ["./extensions/my-ext/index.ts"]
}
```

Use custom blocks in Markdown as HTML-style tags or directives:

```markdown
<my-widget title="Hello" />

:::my-widget title="Hello"
Nested content
:::
```

## Security Policy

Extensions run in-process. Capabilities are gated by `extensionSecurity` in `mrmd.config.json`:

| Mode | Behavior |
| --- | --- |
| `trusted` (default) | Declared hooks run automatically. HTML stays sanitized unless `"rawHtml"` is declared in `permissions` or listed in `extensionSecurity.allow[name]`. Setting `allowRawHtml: false` disables `rawHtml`, `html`, and `layout`. |
| `restricted` | Standard permissions (`setup`, `parse`, `blocks`, `ast`, `slots`, `assets`) run automatically. Privileged permissions require explicit approval in `extensionSecurity.allow[name]`. |
| `strict` | Deny by default. Every permission must be listed in `extensionSecurity.allow[name]`. |

Privileged permissions are `scripts`, `server`, `build`, `html`, `layout`, and `rawHtml`. Without `rawHtml`, HTML from `blocks.render`, `block.head`, and `slots` is sanitized with DOMPurify.

## Right-Side Extension Bar (`activityBar`)

Opt into the native 44px right-side bar by declaring `activityBar` on your extension (requires `slots` permission). Built-in `@mr-md/stdlib` and extensions without `activityBar` do not appear, and the bar stays hidden when empty.

```ts
export default defineExtension({
  name: "my-ext",
  permissions: ["slots", "assets", "scripts"],
  clientEntry: "./client.ts",
  activityBar: {
    id: "panel",
    label: "Open Panel",
    order: 10,
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/></svg>`,
  },
});
```

Handle clicks with `onActivate` in `clientEntry`, and sync state from keyboard shortcuts or close buttons with `window.MrMarkdown.setActivityActive()`:

```ts
window.MrMarkdown?.registerExtension("my-ext", {
  onActivate({ id, active }) {
    if (id === "panel") togglePanel(active);
  },
});

window.MrMarkdown?.setActivityActive("my-ext", "panel", false);
```

Each click also dispatches a bubbling `mrmd:extension-activate` `CustomEvent` with `{ extension, id, active }`.

## Hooks Overview

- `setup(ctx)`: runs on load (and each dev rebuild) with `{ projectRoot, settings }`
- `beforeParse(source, ctx)` / `markdown(ctx)`: transform raw Markdown or register `marked` extensions (`parse`)
- `blocks`: render custom `<tag>` or `:::directive` blocks (`blocks`)
- `transformLesson(lesson, ctx)` / `transformChapter(chapter, ctx)`: modify parsed AST (`ast`)
- `slots` / `activityBar`: inject UI slots or extension bar buttons (`slots`)
- `layout(ctx)` / `chapterLayout(ctx)`: replace page or index shells (`layout`)
- `transformHtml(html, ctx)`: post-process final rendered HTML (`html`)
- `buildEnd(ctx)`: write build artifacts to `ctx.outDir` (`build`)
- `configureServer(server)`: mount scoped HTTP routes in `mr-md dev` (`server`)

For full hook contracts, client lifecycle details, and dev-server route rules, see `docs/extensions.md` in the repository.
