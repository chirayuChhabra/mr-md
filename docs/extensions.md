# Extensions

`mr-md` exposes a versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`) from `mr-md/extensions`. Extensions can add custom blocks, transform Markdown before or during parsing, inject UI slots, add buttons to the native right-side extension bar, replace page layouts, emit build artifacts, and mount dev-server HTTP routes.

## Quick start

Create an extension module (for example `./extensions/my-ext/index.ts`) and export `defineExtension({ ... })`:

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

Register the extension and grant any privileged permissions in `mrmd.config.json`:

```json
{
  "extensions": ["./extensions/my-ext/index.ts"],
  "extensionSecurity": {
    "allow": {
      "my-ext": ["scripts"]
    }
  }
}
```

Use the block in any Markdown lesson with either HTML-style tags or directives:

```markdown
<my-widget title="Hello" />

:::my-widget title="Hello"
Nested content
:::
```

Build or serve the chapter with the CLI:

```sh
mr-md dev .
mr-md build .
```

## Loading and discovery

- `extensions` in `mrmd.config.json` accepts local file/directory paths, package specifiers, or `[specifier, settings]` tuples passed to a factory default export.
- Local directories resolve `package.json` (`exports`, `module`, or `main`) or `index.ts` / `index.mts` / `index.js` / `index.mjs` / `index.cjs`, confined inside the extension directory via `realpathSync`.
- Package auto-discovery is off by default. Set `"autoDiscoverExtensions": true` to load `dependencies` and `devDependencies` matching `mr-md-ext-*` or `@scope/mr-md-ext-*`, or packages with `"mr-md": { "extension": true }` in `package.json`.
- Built-in names starting with `@mr-md/` are reserved for framework extensions (`mr-md/stdlib`).

## Security policy (`extensionSecurity`)

`mr-md` runs extensions in-process (there is no VM/OS sandbox). Capabilities are enforced by `extensionSecurity` in `mrmd.config.json`:

| Mode | Behavior |
| :--- | :--- |
| `restricted` (default) | Extensions must declare standard permissions; privileged permissions require explicit approval in `extensionSecurity.allow[name]`. |
| `strict` | Deny by default. Every permission must be listed in `extensionSecurity.allow[name]`; self-declared `permissions` are ignored. |
| `trusted` | Grants all permissions and disables HTML sanitization (unless `allowRawHtml: false`). |

Standard permissions (self-declarable in `restricted` mode):

- `parse`: `beforeParse()` and `markdown()`
- `blocks`: `blocks` renderers (overriding built-in `@mr-md/*` blocks still requires `allow[name]`)
- `ast`: `transformLesson()` and `transformChapter()`
- `slots`: `slots` injection and `activityBar` items
- `assets`: `styles` emission

Privileged permissions (require `extensionSecurity.allow[name]` in `restricted` mode):

- `scripts`: `clientEntry` bundling and injection
- `server`: `configureServer()` HTTP routes
- `build`: `buildEnd()` artifact writes
- `html`: `transformHtml()` post-processing
- `layout`: `layout()` and `chapterLayout()` overrides
- `rawHtml`: bypasses DOMPurify sanitization on `blocks.render`, `block.head`, and `slots`

Without `rawHtml`, `mr-md` sanitizes HTML from blocks and slots with DOMPurify (allowing HTML, SVG, MathML, and `data-*` attributes). In `head` slots and `block.head`, `<style>` and `<link>` are also stripped without `rawHtml`. Set `"allowRawHtml": false` to force sanitization even in `trusted` mode.

## Hooks

| Hook | Purpose | Permission |
| :--- | :--- | :--- |
| `setup(ctx)` | Runs on load (including each dev rebuild) with `{ projectRoot, settings }` | none |
| `beforeParse(source, ctx)` | Transform raw Markdown before frontmatter and block parsing | `parse` |
| `markdown(ctx)` | Register native `marked` tokenizers, renderers, or hooks | `parse` |
| `blocks` | Render custom `<tag>` or `:::directive` blocks; `ctx.renderMarkdown()` renders nested Markdown | `blocks` |
| `transformLesson(lesson, ctx)` | Transform parsed lesson AST before rendering | `ast` |
| `transformChapter(chapter, ctx)` | Transform parsed chapter AST before rendering | `ast` |
| `activityBar` | Add opt-in button(s) (`{ id, label, icon, order }`) to the right-side extension bar | `slots` |
| `slots` | Inject HTML into `head`, `topBar`, `sidebarTop`, `sidebarBottom`, `lessonHeader`, `lessonFooter`, or `bodyEnd` | `slots` |
| `layout(ctx)` | Replace the lesson page HTML shell (call `ctx.defaultRender()` to wrap it) | `layout` |
| `chapterLayout(ctx)` | Replace the chapter index HTML shell | `layout` |
| `transformHtml(html, ctx)` | Post-process final rendered HTML (lesson, chapter, and phone reader pages) | `html` |
| `buildEnd(ctx)` | Emit additional files into `ctx.outDir` | `build` |
| `configureServer(server)` | Mount HTTP handlers on scoped prefixes (for example `/_ext/my-ext`) in `mr-md dev` | `server` |

Returning `false` from a `markdown()` renderer passes the token back to the next extension or default renderer (for example Shiki code highlighting).

## Right-side extension bar (`activityBar`)

Extensions that expose user-activated tools can opt into the native 44px right-side bar. Built-in `@mr-md/*` extensions, parser hooks, and theme extensions do not appear unless they declare `activityBar`. When no extension declares `activityBar`, the rail is not rendered.

```ts
export default defineExtension({
  name: "my-ext",
  permissions: ["slots", "assets", "scripts"],
  clientEntry: "./client.ts",
  activityBar: {
    id: "panel",
    label: "Open Panel",
    order: 10, // lower comes first; defaults to 100
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/></svg>`,
  },
});
```

- Icons accept plain text, emoji, or inline SVG sanitized with DOMPurify (`<script>`, `<style>`, `<a>`, `foreignObject`, and inline `style` attributes are stripped). Use `currentColor` so icons follow every theme and palette.
- Handle clicks with `onActivate` in `clientEntry`, and sync active state from keyboard shortcuts or close buttons with `window.MrMarkdown.setActivityActive(extensionName, id, active)`:

```ts
window.MrMarkdown?.registerExtension("my-ext", {
  onActivate({ id, active, setActive }) {
    if (id === "panel") togglePanel(active);
  },
});

// Sync when closed externally (for example, Escape key)
window.MrMarkdown?.setActivityActive("my-ext", "panel", false);
```

- Each click also dispatches a bubbling `mrmd:extension-activate` `CustomEvent` with `{ extension, id, active }`. If `onActivate` throws, the button reverts to its previous active state.
- Duplicate `id` values and invalid items missing `id` or `label` emit warnings via the CLI logger.
- Importing from `mr-md/extensions` declares `Window.MrMarkdown` globally (`MrMarkdownClientApi`).

## Client lifecycle and assets

- `styles` copies CSS files into `out/assets/ext/<id>/` (or inlines them in standalone single-file builds).
- `clientEntry` bundles `.ts`, `.tsx`, `.mts`, `.cts`, `.jsx`, or `.js` files with `Bun.build` into `out/assets/ext/<id>/`. Relative imports and loaded files are confined inside the extension directory, and `file:` URLs are rejected.
- In the browser, register hydration and teardown through `window.MrMarkdown`:

```ts
window.MrMarkdown?.registerExtension("my-widget", {
  mount(el, props) {
    const onClick = () => {};
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  },
});
```

- `data-mrmd-props` JSON is parsed with `__proto__`, `constructor`, and `prototype` stripped.
- Both a returned cleanup function and an optional `unmount(el)` method run on teardown.
- During SPA navigation, `topBar`, `lessonHeader`, and `lessonFooter` are replaced per lesson. `head`, `sidebarTop`, `sidebarBottom`, `bodyEnd`, and the right-side extension bar persist until a full page reload.

## Dev server routes

`configureServer(server)` mounts HTTP handlers during `mr-md dev`:

```ts
configureServer(server) {
  server.use("/_ext/my-ext", (req) => Response.json({ ok: true }));
  return () => {
    // Cleanup before rebuild or server shutdown
  };
}
```

- Prefixes cannot be `/`, contain `..`, `\`, `?`, `#`, or control characters.
- `mr-md dev` binds `127.0.0.1` by default (`--host` exposes LAN).
- Previous route cleanups run before rebuilt routes are configured.
- WebSocket upgrades are not routed through `configureServer`.

## Programmatic API

Use the async entrypoints (`compileProjectAsync`, `buildProjectAsync`, `buildFileAsync`, `parseChapterAsync`) to run the full extension lifecycle and emit assets. Sync functions (`compileProject`, `buildProject`, `parseChapter`, `parseLesson`) skip async hooks and asset emission.
