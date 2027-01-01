---
title: Extensions
slug: extensions
description: "Extend mr-md with custom blocks, embeds, parser hooks, themes, UI slots, the right-side extension bar, layout overrides, CLI commands, and dev-server routes."
author: Mr-Md Team
tags: [extensions, plugins, security, activity-bar, api]
---

# Extensions

`mr-md` exposes a versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`). Author extensions with `mr-md/kit`, `mr-md/kit/client`, and `mr-md/kit/testing` (use `mr-md/extensions` for host/advanced registry and security helpers).

## Quick Start

Scaffold a new extension with the CLI:

```sh
mr-md ext create my-ext
```

Or create an extension module manually using `defineExtension` and `defineBlock` from `mr-md/kit`:

```ts
import { defineBlock, defineExtension, escAttr, escHtml } from "mr-md/kit";

export default defineExtension({
  name: "my-ext",
  styles: ["./style.css"],
  clientEntry: "./dist/client.js",

  blocks: {
    "my-widget": defineBlock({
      island: { hydrate: "visible" },
      render(block, ctx) {
        const title = ctx.props.title ?? "my-widget";
        const body = ctx.renderMarkdown(block.body);
        return {
          html: `<section class="my-widget" data-title="${escAttr(title)}"><h3>${escHtml(title)}</h3>${body}</section>`,
          phone: `<section class="my-widget-phone"><h3>${escHtml(title)}</h3>${body}</section>`,
          text: title,
        };
      },
    }),
  },
});
```

Add browser interactivity with `setupExtension` and `useMrmd` from `mr-md/kit/client`:

```ts
import { setupExtension, useMrmd } from "mr-md/kit/client";

setupExtension("my-ext", {
  lifecycle: {
    mount(el, props) {
      const mrmd = useMrmd();
      el.dataset.mountedOn = mrmd.page.slug;
      return () => {
        delete el.dataset.mountedOn;
      };
    },
  },
});
```

Register it in `mrmd.config.json` and verify with `mr-md doctor`:

```json
{
  "extensions": ["./extensions/my-ext"]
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

Opt into the native 44px right-side bar by declaring `activityBar` on your extension. Built-in `@mr-md/*` extensions and extensions without `activityBar` do not appear, and the bar stays hidden when empty.

```ts
import { defineExtension } from "mr-md/kit";

export default defineExtension({
  name: "my-ext",
  clientEntry: "./dist/client.js",
  activityBar: {
    id: "panel",
    label: "Open Panel",
    order: 10,
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/></svg>`,
  },
});
```

Handle clicks with `onActivate` inside `setupExtension`, and sync state from keyboard shortcuts or close buttons with `mrmd.setActivityActive()`:

```ts
import { setupExtension, useMrmd } from "mr-md/kit/client";

setupExtension("my-ext", {
  lifecycle: {
    onActivate({ id, active }) {
      if (id === "panel") togglePanel(active);
    },
  },
});

useMrmd().setActivityActive("my-ext", "panel", false);
```

Each click also dispatches a bubbling `mrmd:extension-activate` `CustomEvent` with `{ extension, id, active }`.

## Hooks Overview

- `setup(ctx)`: async initialization on load (and each dev rebuild) with `{ projectRoot, settings }` (`setup`)
- `beforeParse(source, ctx)`: transform raw Markdown before frontmatter and block parsing (`parse`)
- `markdown(ctx)`: register `marked` extensions with `trustHtml()` and `renderInlineMarkdown()` (`parse`)
- `embeds`: file-suffix embed handlers; longest matching suffix wins (`parse`)
- `blocks`: render custom `<tag>` or `:::directive` blocks with optional `props` schema and `island` hydration (`blocks`)
- `transformLesson(lesson, ctx)` / `transformChapter(chapter, ctx)`: modify parsed AST (`ast`)
- `lessonBadges(lesson, ctx)`: contribute lesson badges/metadata chips (`ast`)
- `slots` / `activityBar`: inject UI slots or extension bar buttons (`slots`)
- `layout(ctx)` / `chapterLayout(ctx)` (plus `spaLayout`): replace page or index shells (`layout`)
- `transformHtml(html, ctx)`: post-process final rendered HTML (`html`)
- `styles` / `themes`: emit CSS files or register custom themes and palettes (`assets`)
- `clientEntry`: bundle browser JS/TS using `mr-md/kit/client` (`scripts`)
- `buildEnd(ctx)` / `commands`: emit build artifacts or register CLI subcommands (`build`)
- `configureServer(server)`: mount scoped HTTP routes and push HMR events via `server.hot.send()` (`server`)

For full hook contracts, `MrmdClientSdk` APIs, `renderLesson()` testing, and dev-server route rules, see `docs/extensions.md` in the repository.
