# Architecture

`mr-md` compiles `.md` / `.mdx` lesson files into static HTML chapters with interactive simulations, code runners, quizzes, and a phone reader view.

## Compilation Pipeline

```
markdown / mdx + sibling configs (src/parser/ + @mr-md/simulations)
  -> normalized Lesson & Block AST (src/types.ts, packages/simulations/src/simulation-config.ts)
  -> syntax preloading & HTML rendering (src/renderer/ + extensions)
  -> static chapter pages + shared assets (src/compiler.ts, src/builder/, src/cli/)
  -> browser runtime (src/client/ + extension client bundles)
```

1. **Parsing & Configs** (`src/parser/`, `src/config.ts`)
   Parses markdown/mdx lessons and quiz blocks into strongly typed blocks. Sibling `.config.json` simulation descriptors are loaded and validated by `@mr-md/simulations` (`packages/simulations/src/simulation-config.ts`).
2. **Rendering** (`src/renderer/`)
   - `renderer/markdown/`: Shiki code highlighting (`highlighter.ts`, preloads core languages on startup and extras on demand), math rendering (`math.ts`), and HTML sanitization (`sanitize.ts`).
   - `renderer/blocks/`: Core block renderers (`heading.ts`, `markdown.ts`, `section.ts`, `callout.ts`, `image.ts`, `media.ts`, `youtube.ts`, `columns.ts`, `quiz.ts`). Simulation, steps, world, and animation renderers plus sandboxed iframe builders live in `packages/simulations/src/renderer/`.
   - `renderer/templates/`: Page chrome, sidebar/topbar layout (`layout.ts`, `page.ts`), and mtime-cached CSS/JS asset loading (`assets.ts`). Core `theme.css` loads before extension stylesheets.
   - `renderer/chapter.ts` & `renderer/phone-app.ts`: Chapter index dashboard and mobile reader shell.
3. **Build & CLI** (`build.ts`, `src/compiler.ts`, `src/cli/`, `src/builder/`)
   `build.ts` emits TypeScript server declarations via `tsconfig.build.json`, bundles `dist/client/app.bundle.js`, and writes minified `dist/styles/theme.css`. Chapter builds emit shared runtime assets (`theme.css`, `app.bundle.js`) and extension assets (`assets/ext/<id>/`). `@mr-md/simulations` emits `assets/pixel-portal-frame.png` in `buildEnd` (or inlines it in standalone builds).

## Client Runtime (`src/client/`)

`src/client/app.ts` wires navigation (`router.ts`, `lesson-document.ts`, `lesson-history.ts`), theming (`theme.ts`), media, quizzes, interactive frames, and the modular feature subsystems:

- `shared/` — Shared DOM interfaces (`contracts.ts`), DOMPurify browser sanitizer (`sanitize-html.ts`), and fallback syntax tokenizer (`fallback-highlight.ts`).
- `ui/` — Sidebar drawer state, code block copy/variant toggles, scroll progress/spy (`src/client/ui.ts` barrel).
- `runner/` & `editor/` — Interactive code runner execution (`runner.ts` barrel), caret/language completion engine (`autocomplete.ts` barrel), and split-bundle CodeMirror 6 factory (`cm-editor-entry.ts` / `cm-editor.ts` barrel).
- `phone/` — Mobile catalogue, search, and touch gestures (`src/client/phone-app.ts` barrel).

Simulation client subsystems (`workspace/`, `telemetry/`, `measurement/`, `steps/`, `world/`) live in `packages/simulations/src/client/` and ship via `@mr-md/simulations`.

## Styles (`src/styles/`)

- `styles/theme/01-tokens.css` through `11-phone-and-measurements.css` hold cascade-ordered theme tokens, shell layout, responsive rules, UI variants (`neo`, `playful`), chapter dashboard, and phone styles.
- Simulation, steps, world, measurement, and timeline CSS live in `packages/simulations/src/styles/` and emit as `dist/styles/simulations.css`.

## Extensions (`src/extensions/`, `src/stdlib/`, `src/client/extensions.ts`)

`mr-md` exposes a versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`) exported from `mr-md/extensions`, with built-in blocks (`stdlibExtension`) exported from `mr-md/stdlib`. First-party workspace extensions (`@mr-md/code-runner`, `@mr-md/marimo`, `@mr-md/quiz`, `@mr-md/simulations`) live in `packages/`.

- `extensions/types.ts` defines `MrmdExtension` hooks (`setup`, `beforeParse`, `markdown`, `blocks`, `transformLesson`, `transformChapter`, `slots`, `layout`, `chapterLayout`, `transformHtml`, `buildEnd`, `configureServer`) and `defineExtension()`.
- `extensions/loader.ts` loads built-ins, `mrmd.config.json` `extensions`, programmatic `extra` entries (overriding matching config specifiers), and opt-in auto-discovered `mr-md-ext-*` packages (`autoDiscoverExtensions` defaults to `false`). Local paths accept files or directories (`package.json` `exports`/`module`/`main` or `index.*`, confined via `realpathSync`).
- `extensions/registry.ts` rejects empty/duplicate extension names, validates `apiVersion`, separates user/third-party syntax blocks (`hasSyntaxBlock`) from built-in `@mr-md/*` AST renderers, caches `Marked` parsers per `BuildOptions` (per lesson in chapter builds, cleared on `register()`), merges nested `renderMarkdown` `navItems` with unique per-block heading IDs, and wraps thrown hook errors with the extension name and hook.
- `extensions/assets.ts` confines `styles`, `clientEntry`, and bundled local `Bun.build` imports inside `realpathSync(baseDir)` (via `onResolve` and `onLoad`, rejecting `file:` URLs), disambiguates colliding extension IDs and style filenames case-insensitively, transforms `.ts`/`.tsx`/`.mts`/`.cts`/`.jsx` to `.js`, emits hashed CSS/chunk assets in multi-page mode, and copies or inlines JS and CSS outputs into `assets/ext/<id>/`. `styles` require `assets`; `clientEntry` requires the privileged `scripts` permission.
- `client/extensions.ts` exposes `window.MrMarkdown` (`registerExtension`, `mountExtensions`, `unmountExtensions`). It strips prototype-polluting keys (`__proto__`, `constructor`, `prototype`) from `data-mrmd-props`, runs both returned cleanup functions and `lifecycle.unmount` on unmount, and wires click/toggle activation (`onActivate`) for `mr-md`'s native right-side extension bar (`.bk-ext-bar`, rendered inside `.bk-body` only when non-builtin extensions declare `activityBar`, sanitized via `sanitizeExtensionIcon`, gated by `slots` permission, hidden in `html[data-phone-app]`). On SPA navigation, `lesson-document.ts` unmounts only the replaced shell containers so `head`, `sidebarTop`, `sidebarBottom`, `bodyEnd`, and `.bk-ext-bar` persist until a full reload, while `topBar`, `lessonHeader`, and `lessonFooter` are replaced per lesson.
- `parser/extension-syntax.ts` isolates custom tag/directive scanning, escaped-quote attribute parsing, and `buildExtensionBlock`.
- `extensions/security.ts` implements the `extensionSecurity` capability policy (`trusted` default, `restricted`, `strict`), explicit `allow` lists (looked up with `Object.hasOwn`), privileged permission gating (`rawHtml`, `scripts`, `server`, `build`, `html`, `layout` cannot be self-granted in `restricted` mode), DOMPurify sanitization for `blocks.render`/`block.head`/`slots` when `rawHtml` is not granted (also stripping `<style>` and `<link>` from `block.head` and the `head` slot), and dev route prefix validation.
- Trust boundary: v1 runs extensions in-process with full Node/Bun privileges (no OS/VM sandbox). By default (`extensionSecurity.mode: "trusted"`), extensions explicitly listed in `mrmd.config.json` run their declared hooks automatically while HTML output stays sanitized with DOMPurify unless `"rawHtml"` is declared in `permissions` or allow-listed (and `allowRawHtml: false` disables `rawHtml`, `html`, and `layout`). Use `restricted` to require explicit `extensionSecurity.allow[name]` approval for privileged capabilities (`rawHtml`, `scripts`, `server`, `build`, `html`, `layout`) and built-in block overrides, or `strict` for full deny-by-default allow-listing. `autoDiscoverExtensions` defaults to `false`; when opted in, both `dependencies` and `devDependencies` are scanned. `setup()` runs on every `loadExtensionRegistry` call (including each dev rebuild). `markdown()` extensions run per markdown chunk after `parseLesson` uses global `marked.lexer`. Async entrypoints (`compileProjectAsync`, `buildProjectAsync`, `buildFileAsync`, `buildChapterAsync`, `buildLessonAsync`) execute the full lifecycle; sync APIs (`compileProject`, `buildProject`, `parseChapter`, `parseLesson`) skip async hooks and asset emission. `mr-md dev` binds `127.0.0.1` by default (`--host` exposes LAN), rejects decoded traversal segments (`..`, `\`, `\0`) with `400`, runs previous route cleanups before configuring rebuilt routes, watches a single-file local extension's parent directory, hot-reloads entry modules (`?t=<ms>-<seq>`, not nested sibling ESM helper imports), and handles HTTP (not WebSocket upgrade) extension routes.

## Commands

- `bun run build` — Compile framework JS/declarations, client bundles, and minified CSS into `dist/`.
- `bun run build:docs` — Build documentation chapters into `mr-markdown-documentation/out/`.
- `bun run typecheck` — Strict TypeScript check (`tsc --noEmit`) across `src/`.
- `bunx biome check src/` — Formatting and lint verification across `src/`.
- `bun test --timeout 60000` — Run the full test suite.
