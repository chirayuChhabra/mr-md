# Architecture

`mr-md` compiles `.md` / `.mdx` lesson files into static HTML chapters with interactive simulations, code runners, quizzes, and a phone reader view.

## Compilation Pipeline

```
markdown / mdx + sibling configs (src/parser/)
  -> normalized Lesson & Block AST (src/types.ts, src/simulation-config.ts)
  -> syntax preloading & HTML rendering (src/renderer/)
  -> static chapter pages + shared assets (src/compiler.ts, src/builder/, src/cli/)
  -> browser runtime (src/client/)
```

1. **Parsing & Configs** (`src/parser/`, `src/config.ts`, `src/simulation-config.ts`)
   Parses markdown/mdx lessons, quiz blocks, and sibling `.config.json` simulation descriptors into strongly typed blocks.
2. **Rendering** (`src/renderer/`)
   - `renderer/markdown/`: Shiki code highlighting (`highlighter.ts`, preloads core languages on startup and extras on demand), math rendering (`math.ts`), HTML sanitization (`sanitize.ts`), simulation controls, and telemetry markup.
   - `renderer/blocks/`: Block renderers (`simulation.ts`, `steps.ts`, `world.ts`, `media.ts`, `quiz.ts`, etc.) and sandboxed iframe document builders (`iframe.ts`, `steps-iframe.ts`, `iframe-shared.ts`, `snapshot-runtime.ts`, `simulation-runtime.ts`).
   - `renderer/templates/`: Page chrome, sidebar/topbar layout (`layout.ts`, `page.ts`), and mtime-cached CSS/JS asset loading (`assets.ts`).
   - `renderer/chapter.ts` & `renderer/phone-app.ts`: Chapter index dashboard and mobile reader shell.
3. **Build & CLI** (`build.ts`, `src/compiler.ts`, `src/cli/`, `src/builder/`)
   `build.ts` emits TypeScript server declarations via `tsconfig.build.json`, bundles `dist/client/app.bundle.js` + lazy-loaded `dist/client/cm-editor.bundle.js`, and writes minified `dist/styles/theme.css`. Chapter builds copy only the runtime assets (`theme.css`, `app.bundle.js`, `cm-editor.bundle.js`, `pixel-portal-frame.png`).

## Client Runtime (`src/client/`)

`src/client/app.ts` wires navigation (`router.ts`, `lesson-document.ts`, `lesson-history.ts`), theming (`theme.ts`), media, quizzes, interactive frames, and the modular feature subsystems:

- `shared/` — Shared DOM interfaces (`contracts.ts`), DOMPurify browser sanitizer (`sanitize-html.ts`), and fallback syntax tokenizer (`fallback-highlight.ts`).
- `ui/` — Sidebar drawer state, code block copy/variant toggles, scroll progress/spy (`src/client/ui.ts` barrel).
- `workspace/` — Full-window expanded lab isolation, focus management, transport playback, inspector tabs, and keyboard shortcuts (`src/client/workspace.ts` barrel).
- `telemetry/` — Simulation measurement registry, pending snapshot/restore request coordination, graph/timeline views, and event wiring (`src/client/telemetry.ts` barrel).
- `measurement/` — Custom axes, SVG chart rendering, CSV/PNG export, rule evaluators, IndexedDB experiment storage, and snapshot timeline UI (re-exported via legacy flat barrels `measurement-*.ts` and `saved-experiments-store.ts`).
- `steps/` — Step-by-step guided simulation state machine, Web Speech narration, and controls (`src/client/steps.ts` barrel).
- `world/` — Immersive world portals (`minimal`, `wormhole`, `pixel` transitions), lifecycle, and registry (`src/client/world.ts` barrel).
- `runner/` & `editor/` — Interactive code runner execution (`runner.ts` barrel), caret/language completion engine (`autocomplete.ts` barrel), and split-bundle CodeMirror 6 factory (`cm-editor-entry.ts` / `cm-editor.ts` barrel).
- `phone/` — Mobile catalogue, search, and touch gestures (`src/client/phone-app.ts` barrel).

## Styles (`src/styles/`)

- `styles/theme/01-tokens.css` through `11-phone-and-measurements.css` hold cascade-ordered theme tokens, shell layout, code runner, simulation workspace, responsive rules, UI variants (`neo`, `playful`), chapter dashboard, steps, worlds, and phone styles.
- `styles/measurement-timeline.css` contains timeline and saved-moment inspector styles merged into `dist/styles/theme.css` at build time.

## Extensions (`src/extensions/`, `src/stdlib/`, `src/client/extensions.ts`)

`mr-md` exposes a versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`) exported from `mr-md/extensions`, with built-in blocks (`stdlibExtension`, `simulationExtension`) exported from `mr-md/stdlib`. Interactive quizzes ship as the official `@mr-md/quiz` extension under `packages/quiz`.

- `extensions/types.ts` defines `MrmdExtension` hooks (`setup`, `beforeParse`, `markdown`, `blocks`, `transformLesson`, `transformChapter`, `slots`, `layout`, `chapterLayout`, `transformHtml`, `buildEnd`, `configureServer`) and `defineExtension()`.
- `extensions/loader.ts` loads built-ins, `mrmd.config.json` `extensions`, programmatic `extra` entries (overriding matching config specifiers), and opt-in auto-discovered `mr-md-ext-*` packages (`autoDiscoverExtensions` defaults to `false`). Local paths accept files or directories (`package.json` `exports`/`module`/`main` or `index.*`, confined via `realpathSync`).
- `extensions/registry.ts` rejects empty/duplicate extension names, validates `apiVersion`, separates user/third-party syntax blocks (`hasSyntaxBlock`) from built-in `@mr-md/*` AST renderers, caches `Marked` parsers per `BuildOptions` (per lesson in chapter builds, cleared on `register()`), merges nested `renderMarkdown` `navItems` with unique per-block heading IDs, and wraps thrown hook errors with the extension name and hook.
- `extensions/assets.ts` confines `styles`, `clientEntry`, and bundled local `Bun.build` imports inside `realpathSync(baseDir)` (via `onResolve` and `onLoad`, rejecting `file:` URLs), disambiguates colliding extension IDs and style filenames case-insensitively, transforms `.ts`/`.tsx`/`.mts`/`.cts`/`.jsx` to `.js`, emits hashed CSS/chunk assets in multi-page mode, and copies or inlines JS and CSS outputs into `assets/ext/<id>/`. `styles` require `assets`; `clientEntry` requires the privileged `scripts` permission.
- `client/extensions.ts` exposes `window.MrMarkdown` (`registerExtension`, `mountExtensions`, `unmountExtensions`). It strips prototype-polluting keys (`__proto__`, `constructor`, `prototype`) from `data-mrmd-props`, runs both returned cleanup functions and `lifecycle.unmount` on unmount, and wires click/toggle activation (`onActivate`) for `mr-md`'s native right-side extension bar (`.bk-ext-bar`, rendered inside `.bk-body` only when non-builtin extensions declare `activityBar`, sanitized via `sanitizeExtensionIcon`, gated by `slots` permission, hidden in `html[data-phone-app]`). On SPA navigation, `lesson-document.ts` unmounts only the replaced shell containers so `head`, `sidebarTop`, `sidebarBottom`, `bodyEnd`, and `.bk-ext-bar` persist until a full reload, while `topBar`, `lessonHeader`, and `lessonFooter` are replaced per lesson.
- `parser/extension-syntax.ts` isolates custom tag/directive scanning, escaped-quote attribute parsing, and `buildExtensionBlock`.
- `extensions/security.ts` implements the `extensionSecurity` capability policy (`restricted` default, `strict`, `trusted`), explicit `allow` lists (looked up with `Object.hasOwn`), privileged permission gating (`rawHtml`, `scripts`, `server`, `build`, `html`, `layout` cannot be self-granted in `restricted` mode), DOMPurify sanitization for `blocks.render`/`block.head`/`slots` when `rawHtml` is not granted (also stripping `<style>` and `<link>` from `block.head` and the `head` slot), and dev route prefix validation.
- Trust boundary: v1 runs extensions in-process with full Node/Bun privileges (no OS/VM sandbox). By default (`extensionSecurity.mode: "restricted"`), non-builtin extensions must declare standard permissions (`parse`, `blocks`, `ast`, `slots`, `assets`), privileged permissions (`rawHtml`, `scripts`, `server`, `build`, `html`, `layout`) and overriding built-in `@mr-md/*` blocks require explicit approval in `extensionSecurity.allow[name]`, and HTML output is sanitized with DOMPurify. Use `strict` for full deny-by-default allow-listing, or `trusted` to explicitly opt into unrestricted v1 behavior. `autoDiscoverExtensions` defaults to `false`; when opted in, both `dependencies` and `devDependencies` are scanned. `setup()` runs on every `loadExtensionRegistry` call (including each dev rebuild). `markdown()` extensions run per markdown chunk after `parseLesson` uses global `marked.lexer`. Async entrypoints (`compileProjectAsync`, `buildProjectAsync`, `buildFileAsync`, `parseChapterAsync`) execute the full lifecycle; sync APIs (`compileProject`, `buildProject`, `parseChapter`, `parseLesson`) skip async hooks and asset emission. `mr-md dev` binds `127.0.0.1` by default (`--host` exposes LAN), rejects decoded traversal segments (`..`, `\`, `\0`) with `400`, runs previous route cleanups before configuring rebuilt routes, watches a single-file local extension's parent directory, hot-reloads entry modules (`?t=<ms>-<seq>`, not nested sibling ESM helper imports), and handles HTTP (not WebSocket upgrade) extension routes.

## Commands

- `bun run build` — Compile framework JS/declarations, client bundles, and minified CSS into `dist/`.
- `bun run build:docs` — Build documentation chapters into `mr-markdown-documentation/out/`.
- `bun run typecheck` — Strict TypeScript check (`tsc --noEmit`) across `src/`.
- `bunx biome check src/` — Formatting and lint verification across `src/`.
- `bun test --timeout 60000` — Run the full test suite.
