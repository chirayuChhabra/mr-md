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

## Commands

- `bun run build` — Compile framework JS/declarations, client bundles, and minified CSS into `dist/`.
- `bun run build:docs` — Build documentation chapters into `mr-markdown-documentation/out/`.
- `bun run typecheck` — Strict TypeScript check (`tsc --noEmit`) across `src/`.
- `bunx biome check src/` — Formatting and lint verification across `src/`.
- `bun test --timeout 60000` — Run the full test suite.
