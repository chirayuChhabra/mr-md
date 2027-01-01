# Extensions

`mr-md` exposes a versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`). Extensions can add custom blocks, embed handlers, parser hooks, lesson badges, custom themes, UI slots, right-side activity bar buttons, layout overrides, CLI subcommands, build artifacts, and dev-server routes with live HMR events.

## Package entrypoints

| Entrypoint | Purpose |
| :--- | :--- |
| `mr-md/kit` | Canonical authoring SDK: `defineExtension`, `defineBlock`, `escHtml`, `escAttr`, `escapeScriptJson`, and extension types (zero runtime validation dependencies). |
| `mr-md/kit/client` | Browser SDK helpers: `setupExtension`, `useMrmd`, `registerExtension`, and `MrmdClientSdk` types. |
| `mr-md/kit/testing` | In-memory test harness: `renderLesson()` for unit and snapshot testing. |
| `mr-md/extensions` | Host / advanced entrypoint: `ExtensionRegistry`, `loadExtensionRegistry`, `emitExtensionAssets`, `orderExtensions`, `ExtensionBuildCache`, schema helpers (`validateSchema`, `formatSchemaIssues`), and security helpers (`assertPermission`, `sanitizeExtensionHtml`, etc.). |

## Quick start

Scaffold a new extension with the CLI:

```sh
mr-md ext create my-ext
```

This creates a project with dual Node/Bun build output, a typed `defineBlock` island, a client entrypoint, a `renderLesson()` test suite, and a playground.

Or author one manually using `mr-md/kit` (`src/index.ts`):

```ts
import { defineBlock, defineExtension, escAttr, escHtml } from "mr-md/kit";
import { z } from "zod"; // or any Standard Schema v1 library (Valibot, ArkType, Zod Mini)

const widgetProps = z.object({
  title: z.string().default("Widget"),
});

export default defineExtension({
  name: "my-ext",
  styles: ["./style.css"],
  clientEntry: "./dist/client.js",

  blocks: {
    "my-widget": defineBlock({
      props: widgetProps,
      island: { hydrate: "visible" },
      render(block, ctx) {
        const title = ctx.props.title;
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

Add a browser entrypoint using `mr-md/kit/client` (`src/client.ts`):

```ts
import { setupExtension, useMrmd } from "mr-md/kit/client";

setupExtension("my-ext", {
  lifecycle: {
    mount(el, props) {
      const mrmd = useMrmd();
      el.dataset.mountedOn = mrmd.page.slug;
      if (typeof props.title === "string") {
        el.dataset.hydratedTitle = props.title;
      }
      return () => {
        delete el.dataset.mountedOn;
      };
    },
  },
});
```

Register the extension in `mrmd.config.json`:

```json
{
  "extensions": ["./extensions/my-ext"]
}
```

Use the block in any Markdown lesson with either HTML-style tags or directives:

```markdown
<my-widget title="Hello" />

:::my-widget title="Hello"
Nested content
:::
```

Develop, verify, and build with the CLI:

```sh
mr-md dev .
mr-md doctor .
mr-md build .
```

## Settings

Extensions accept configuration from `mrmd.config.json` via tuple entries:

```json
{
  "extensions": [
    ["./extensions/my-ext", { "accent": "#0066ff" }]
  ]
}
```

There are two supported patterns:

1. **Schema-validated `settings` + `ctx.settings`** — declare a Zod or Standard Schema v1 `settings` schema on `defineExtension()`. `mr-md` validates the tuple options and passes the typed result as `ctx.settings` in `setup(ctx)` (and as `ctx.settings` in `blocks`, `embeds`, `lessonBadges`, and `commands`).

```ts
import { defineExtension } from "mr-md/kit";
import { z } from "zod";

export default defineExtension({
  name: "my-ext",
  settings: z.object({
    accent: z.string().default("#0066ff"),
  }),
  setup(ctx) {
    // ctx.settings.accent is typed as string
  },
});
```

2. **Factory default export** — export a function that receives the raw settings and returns `defineExtension(...)`:

```ts
import { defineExtension } from "mr-md/kit";

export default (settings: { accent?: string } = {}) =>
  defineExtension({
    name: "my-ext",
    setup() {
      const accent = settings.accent ?? "#0066ff";
    },
  });
```

## Loading, ordering, and discovery

- `extensions` in `mrmd.config.json` accepts local file/directory paths, package specifiers, or `[specifier, settings]` tuples.
- Local directories resolve `package.json` (`exports`, `module`, or `main`) or `index.ts` / `index.mts` / `index.js` / `index.mjs` / `index.cjs`, confined inside the extension directory via `realpathSync`.
- Package auto-discovery is off by default. Set `"autoDiscoverExtensions": true` to load `dependencies` and `devDependencies` matching `mr-md-ext-*` or `@scope/mr-md-ext-*`, or packages with `"mr-md": { "extension": true }` in `package.json`.
- The built-in name `@mr-md/stdlib` is reserved for framework extensions (`mr-md/stdlib`), and the `@mr-md/` scope is reserved for first-party extensions in `mr-md ext create`.
- Control execution order with:
  - `enforce?: "pre" | "post"` — places an extension before or after normal extensions.
  - `dependsOn?: readonly string[]` — ensures named extensions load and run before this extension.

## Security policy (`extensionSecurity`)

`mr-md` runs extensions in-process (there is no VM/OS sandbox). Capabilities are enforced by `extensionSecurity` in `mrmd.config.json`:

| Mode | Behavior |
| :--- | :--- |
| `trusted` (default) | Extensions listed in `mrmd.config.json` run their declared hooks automatically. HTML output stays sanitized unless `"rawHtml"` is declared in `permissions` or listed in `extensionSecurity.allow[name]`. Setting `allowRawHtml: false` disables `rawHtml`, `html`, and `layout`. |
| `restricted` | Standard permissions (`setup`, `parse`, `blocks`, `ast`, `slots`, `assets`) run automatically. Privileged permissions require explicit approval in `extensionSecurity.allow[name]`. |
| `strict` | Deny by default. Every permission must be listed in `extensionSecurity.allow[name]`; self-declared `permissions` are ignored. |

Standard permissions:

- `setup`: `setup()`
- `parse`: `beforeParse()`, `markdown()`, and `embeds`
- `blocks`: `blocks` renderers (overriding built-in `@mr-md/*` blocks requires explicit approval in `restricted`/`strict` mode; allowed in default `trusted` mode)
- `ast`: `transformLesson()`, `transformChapter()`, and `lessonBadges()`
- `slots`: `slots` injection and `activityBar` items
- `assets`: `styles`, `themes`, and `ctx.emitAsset()` emission

Privileged permissions (gated in `restricted` and `strict` modes):

- `scripts`: `clientEntry`, per-block `island.entry`, and `ctx.emitAsset()` for executable file extensions (such as `.js`, `.mjs`, `.html`, `.svg`)
- `server`: `configureServer()` HTTP routes and HMR broadcasts
- `build`: `buildEnd()` artifact writes and `commands` CLI subcommands
- `html`: `transformHtml()` post-processing
- `layout`: `layout()` and `chapterLayout()` overrides
- `rawHtml`: bypasses DOMPurify sanitization on `blocks.render`, `block.head`, `slots`, and `markdown().trustHtml()`

Standard permissions are derived automatically from the hooks an extension defines. Declare `permissions: ["rawHtml"]` only when your extension intentionally emits trusted custom HTML markup.

Without `rawHtml`, `mr-md` sanitizes HTML from blocks and slots with DOMPurify (allowing HTML, SVG, MathML, and `data-*` attributes while stripping `<script>`, `<style>`, `<link>`, `<template>`, `<iframe>`, and forbidden internal `data-mrmd-*` attributes). Set `"allowRawHtml": false` to force sanitization and disable `rawHtml`, `html`, and `layout` even in `trusted` mode.

## Hooks and fields

| Hook / Field | Purpose | Permission |
| :--- | :--- | :--- |
| `enforce` | Execution bucket: `"pre"` or `"post"` relative to normal extensions | — |
| `dependsOn` | Extension names that must load and run before this extension | — |
| `settings` | Zod or Standard Schema v1 validating settings from `mrmd.config.json` | — |
| `setup(ctx)` | Async initialization called on load (including each dev rebuild) with `{ projectRoot, settings }` | `setup` |
| `beforeParse(source, ctx)` | Transform raw Markdown source before frontmatter and block parsing | `parse` |
| `markdown(ctx)` | Register native `marked` extensions; `ctx` provides `marked`, `options`, `trustHtml(html)`, and `renderInlineMarkdown(md)` | `parse` |
| `embeds` | File-suffix embed handlers (e.g. `".ts"`, `".quiz.md"`, `".cards.json"`). Longest matching suffix wins | `parse` |
| `blocks` | Custom `<tag>` or `:::directive` block handlers (`defineBlock` or function shorthand) | `blocks` (and `scripts` if `island.entry` is set) |
| `transformLesson(lesson, ctx)` | Transform parsed lesson AST before rendering | `ast` |
| `transformChapter(chapter, ctx)` | Transform parsed chapter AST before rendering | `ast` |
| `lessonBadges(lesson, ctx)` | Return metadata chips (`{ id?, label, pluralLabel?, count?, title?, icon?, minutes?, summaryLabel? }`) for chapter indices and lesson headers | `ast` |
| `activityBar` | Add opt-in button(s) (`{ id, label, icon, order? }`) to the right-side extension bar | `slots` |
| `slots` | Inject HTML into `head`, `topBar`, `sidebarTop`, `sidebarBottom`, `lessonHeader`, `lessonFooter`, or `bodyEnd` | `slots` |
| `layout(ctx)` | Replace the lesson page HTML shell (call `ctx.defaultRender()` to wrap it) | `layout` |
| `chapterLayout(ctx)` | Replace the chapter index HTML shell | `layout` |
| `spaLayout` | Boolean; set `true` to opt custom `layout` / `chapterLayout` hooks into SPA navigation | — |
| `transformHtml(html, ctx)` | Post-process final rendered HTML for lesson and chapter pages | `html` |
| `styles` | CSS file path(s) resolved relative to the extension directory | `assets` |
| `themes` | Custom themes/palettes keyed by lowercase ID (`/^[a-z0-9][a-z0-9-]*$/`) with `{ label?, css?, tokens?, darkTokens? }` | `assets` |
| `clientEntry` | Browser JS/TS entry file bundled into `out/assets/ext/<id>/` | `scripts` |
| `buildEnd(ctx)` | Emit extra files into `ctx.outDir` after build completes (`ctx.emitAsset` available) | `build` |
| `commands` | Register CLI subcommands (`{ name, description, usage?, run(args, ctx) }`) | `build` |
| `configureServer(server)` | Mount dev-server HTTP routes (`server.use(prefix, handler)`), cleanup (`server.onClose`), and HMR broadcasts (`server.hot.send(event, payload?)`) | `server` |

### `markdown(ctx)`

Register native `marked` tokenizers, renderers, or hooks for every Markdown render (including nested content inside callouts, columns, and lists). Returning `false` from a `marked` renderer passes the token back to the next extension or default renderer (for example Shiki code highlighting).

- `ctx.trustHtml(html)` marks an HTML fragment produced by a `markdown()` renderer so DOMPurify preserves it verbatim (requires `rawHtml` permission).
- `ctx.renderInlineMarkdown(md)` renders inline Markdown (bold, code, links, KaTeX) without block wrappers or TOC heading entries.

### `embeds`

Map lowercase file suffixes to async handlers returning a `Block`, `ExtensionBlock`, `null`, or `undefined`. When multiple suffixes match an embed path, the **longest matching suffix wins** (for example `".quiz.md"` beats `".md"`).

```ts
embeds: {
  ".quiz.md": (embed, ctx) => ({
    type: "extension",
    name: "quiz",
    props: { src: embed.src, title: embed.title },
    body: "",
  }),
},
```

### `blocks`

Each entry is a render function shorthand or a `defineBlock({ props?, island?, render })` handler:

- `props`: optional Zod (v3/v4) or Standard Schema v1 schema (Valibot, ArkType, Zod Mini) to validate and coerce block props before `render`.
- `island`: optional lazy hydration config:
  - `entry?: string` — optional per-block browser entry resolved relative to the extension directory.
  - `hydrate?: "load" | "idle" | "visible" | "interaction"` — when core mounts the island (default: `"load"`).
- `render(block, ctx)` may be sync or async and returns either an HTML string or:
  - `html`: primary desktop HTML output
  - `phone?`: optional mobile-optimized HTML for phone-app builds
  - `text?`: optional plain searchable text extracted for course search indexing
  - `navItems?`: optional TOC navigation items
  - `head?`: optional extra `<head>` markup
  - `clientProps?`: optional JSON-serializable props passed to browser `mount(el, props)` instead of `ctx.props`
- `ctx` provides `block`, `props`, `settings`, `projectRoot`, `index`, `options`, `lesson`, `location`, `renderMarkdown()`, `renderInlineMarkdown()`, `emitAsset(name, content)`, `cache(key, compute)`, and `warn(message, location?)`.

## Right-side extension bar (`activityBar`)

Extensions that expose user-activated tools can opt into the native 44px right-side bar. Built-in `@mr-md/*` extensions, parser hooks, and theme extensions do not appear unless they declare `activityBar`. When no extension declares `activityBar`, the rail is not rendered.

```ts
import { defineExtension } from "mr-md/kit";

export default defineExtension({
  name: "my-ext",
  clientEntry: "./dist/client.js",
  activityBar: {
    id: "panel",
    label: "Open Panel",
    order: 10, // lower comes first; defaults to 100
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/></svg>`,
  },
});
```

- Icons accept plain text, emoji, or inline SVG sanitized with DOMPurify (`<script>`, `<style>`, `<a>`, `foreignObject`, and inline `style` attributes are stripped). Use `currentColor` so icons follow every theme and palette.
- Handle clicks with `onActivate` in your client lifecycle, and sync active state from keyboard shortcuts or close buttons with `mrmd.setActivityActive(extensionName, id, active)`.
- Each click also dispatches a bubbling `mrmd:extension-activate` `CustomEvent` with `{ extension, id, active }`. If `onActivate` throws, the button reverts to its previous active state.

## Client SDK (`mr-md/kit/client`)

The browser runtime exposes `MrmdClientSdk` on `window.MrMarkdown`. Prefer the helpers from `mr-md/kit/client` instead of touching `window.MrMarkdown` directly:

- `setupExtension(name, { lifecycle?, boot?, init?, onDevice? })` — boots once DOM is ready with idempotent global wiring, optional lifecycle registration, and automatic SPA navigation/device hooks.
- `useMrmd()` — returns the typed `MrmdClientSdk` (with a safe fallback outside the browser).
- `registerExtension(name, lifecycle)` — registers lifecycle hooks directly, queueing safely if called before `window.MrMarkdown` finishes initializing.

### `MrmdClientSdk` surface

| Property / Method | Description |
| :--- | :--- |
| `mrmd.page` | Readonly `MrmdPageInfo`: `{ kind, title, slug, path, theme, palette, ui, device }`. |
| `mrmd.navigate(url, options?)` | Navigate via the SPA router without losing client state (`options?: { replace?: boolean }`). |
| `mrmd.on(event, listener)` | Subscribe to `"navigate"`, `"theme"`, `"device"`, or `"hot"` events. Returns an unsubscribe function. |
| `mrmd.ui.panel(options)` | Create a core-managed side drawer/sheet with focus trap, Escape close, and mobile layout. Supports `activityId` sync and returns a `MrmdPanelHandle` (`open`, `close`, `toggle`, `isOpen`, `destroy`). |
| `mrmd.ui.command(options)` | Register an entry in the built-in Command Palette (`Cmd/Ctrl+K`). Returns an unregister callback. |
| `mrmd.ui.openCommandPalette()` | Open the Command Palette programmatically. |
| `mrmd.ui.toast(message, options?)` | Show a brief accessible toast (`tone?: "info" \| "success" \| "warning" \| "error"`, `duration?`). |
| `mrmd.state.block(idOrElement)` | Persisted state handle scoped to the current lesson and block ID (`get`, `set`, `patch`, `clear`, `subscribe`). |
| `mrmd.state.course(key)` | Persisted state handle shared across all lessons in the course. |
| `mrmd.state.setStorage(adapter)` | Swap the storage backend (defaults to `localStorage` with memory fallback). |
| `mrmd.services.provide(key, value)` | Register a shared runtime service (e.g. `"editor"`, `"pyodide"`). Returns a disposer. |
| `mrmd.services.inject(key)` | Read a shared service synchronously, or `undefined`. |
| `mrmd.services.has(key)` | Check whether a service key is registered. |
| `mrmd.services.when(key, listener)` | Run immediately if registered, or once provided later. Returns a disposer. |
| `mrmd.history.openTransient(view)` | Register a transient overlay/view with browser back/navigation dismissal. |
| `mrmd.history.dismissTransient(kind)` | Dismiss an active transient view. |
| `mrmd.history.forgetTransient(kind)` | Clear a transient view entry without triggering dismissal. |
| `mrmd.setActivityActive(ext, id, active)` | Sync active visual state on an `activityBar` button. |
| `mrmd.mountExtensions(root?)` / `unmountExtensions(root?)` | Manually mount or unmount extension islands within a DOM subtree. |

### Client lifecycle hooks

`ClientExtensionLifecycle` supports:

- `mount(el, props)` — hydrate a block island; return an optional cleanup callback.
- `unmount(el)` — run additional teardown when an island is removed.
- `onActivate(ctx)` — handle `activityBar` button clicks (`{ id, button, active, setActive }`).
- `beforeSwap(nextDocument, reason)` — called before SPA navigation or dev hot-reload swaps `.bk-main` (`reason: "navigation" | "reload"`).
- `patchDocument(targetMain, sourceMain, nextDocument)` — optional live-node patcher called during dev hot-reload before replacing `.bk-main`. Return `true` to handle the patch in place.

## Assets and bundling

- `styles` copies CSS files into `out/assets/ext/<id>/` (or inlines them in standalone single-file builds).
- `clientEntry` and per-block `island.entry` bundle `.ts`, `.tsx`, `.mts`, `.cts`, `.jsx`, or `.js` files with `Bun.build` into `out/assets/ext/<id>/`. Relative imports are confined inside the extension directory, and `file:` URLs are rejected.
- `data-mrmd-props` JSON is parsed with `__proto__`, `constructor`, and `prototype` stripped.
- During SPA navigation, `topBar`, `lessonHeader`, and `lessonFooter` are replaced per lesson. `head`, `sidebarTop`, `sidebarBottom`, `bodyEnd`, and the right-side extension bar persist until a full page reload.

## Testing (`mr-md/kit/testing`)

Use `renderLesson()` to compile and render a Markdown lesson string in memory for unit and snapshot tests:

```ts
import { describe, expect, test } from "bun:test";
import { renderLesson } from "mr-md/kit/testing";
import extension from "../src/index.js";

describe("my-ext", () => {
  test("renders block for desktop, phone, and search", async () => {
    const result = await renderLesson(
      `# Demo\n\n:::my-widget title="Hello"\nInside body.\n:::\n`,
      { extensions: [extension] },
    );

    expect(result.html).toContain('data-mrmd-island="my-widget"');
    expect(result.phone).toContain("my-widget-phone");
    expect(result.text).toContain("Hello");
    expect(result.diagnostics).toEqual([]);
  });
});
```

`renderLesson()` returns `{ html, phone, text, diagnostics, assets, lesson }` and accepts `extensions`, `security`, `projectRoot`, `filePath`, `strict`, `isDev`, `standalone`, and `buildOptions`.

## Dev server routes and HMR

`configureServer(server)` mounts HTTP handlers and pushes live updates during `mr-md dev`:

```ts
configureServer(server) {
  server.use("/_ext/my-ext", (req) => Response.json({ ok: true }));
  server.hot.send("my-ext:updated", { timestamp: Date.now() });

  return () => {
    // Cleanup before rebuild or server shutdown
  };
}
```

In the browser, subscribe to those events with `mrmd.on("hot", ({ event, payload }) => { ... })`.

- Prefixes cannot be `/`, contain `..`, `\`, `?`, `#`, or control characters.
- `mr-md dev` binds `127.0.0.1` by default (`--host` exposes LAN).
- Previous route cleanups (`server.onClose` and returned functions) run before rebuilt routes are configured.
- WebSocket upgrades are not routed through `configureServer`.

## Programmatic API

Use the async entrypoints (`compileProjectAsync`, `buildProjectAsync`, `buildFileAsync`, `buildChapterAsync`, `buildLessonAsync`) to run the full extension lifecycle and emit assets. Sync functions (`compileProject`, `buildProject`, `parseChapter`, `parseLesson`) skip async hooks and asset emission.
