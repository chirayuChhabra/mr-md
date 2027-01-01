# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **`mr-md/kit` SDK (`mr-md/kit`, `mr-md/kit/client`, `mr-md/kit/testing`)**: zero-runtime-dependency authoring SDK with `defineExtension()`, `defineBlock()`, `escHtml()`, `escAttr()`, `escapeScriptJson()`, `setupExtension()`, `useMrmd()`, `registerExtension()`, and in-memory `renderLesson()` testing harness ([#83](https://github.com/chirayuChhabra/mr-md/pull/83), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **Lazy block islands & client SDK**: per-block `island: { entry, hydrate }` strategies (`load`, `idle`, `visible`, `interaction`) with standalone bundling, plus `MrmdClientSdk` (`page`, `navigate`, typed `on()` events, `ui.{panel, command, toast}`, `state.{block, course}`, `services`, and `history` transient view API) ([#83](https://github.com/chirayuChhabra/mr-md/pull/83), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **Phase 4 extension hooks**: `embeds` (file-suffix handlers, longest suffix wins), `lessonBadges`, `themes` (CSS tokens & dark overrides), `spaLayout` opt-in for custom layouts, extension `commands` CLI subcommands, `enforce` (`"pre" | "post"`), `dependsOn` Kahn ordering, and `mr-md ext create` / `mr-md add` / `mr-md doctor` CLI commands ([#83](https://github.com/chirayuChhabra/mr-md/pull/83), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **`@mr-md/quiz` (`0.1.0`)**: extracted interactive multiple-choice quizzes (`.quiz.md` and `.json`) into a standalone workspace extension with dedicated `quiz-v*` npm publish workflow ([#81](https://github.com/chirayuChhabra/mr-md/pull/81), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **`@mr-md/simulations` (`0.1.0`)**: extracted simulations, worlds, guided steps, and animations into a standalone workspace extension with dedicated `simulations-v*` npm publish workflow ([#82](https://github.com/chirayuChhabra/mr-md/pull/82), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **Locked v1 API surface (`api-surface.json` & `bun run api:check`)**: automated public export snapshot and zero-runtime bundle verification across all 5 package entrypoints, plus `test/beta-parity.test.ts` core-isolation guards ([#84](https://github.com/chirayuChhabra/mr-md/pull/84)).

### Changed
- **Core/extension parity & isolation**: stripped built-in quiz and simulation contracts, CSS selectors, client selectors, and the `OFFICIAL_EXTENSION_NAMES` / `allowOfficialExtra` / `official` special-cases from core; all 4 official packages (`@mr-md/quiz`, `@mr-md/marimo`, `@mr-md/code-runner`, `@mr-md/simulations`) now run on the exact same `mr-md/kit` public surface as third-party extensions ([#83](https://github.com/chirayuChhabra/mr-md/pull/83), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **`extensionSecurity` default**: switched default mode back to `trusted` (declared hooks run automatically while HTML stays DOMPurify-sanitized unless `"rawHtml"` is declared or allow-listed; `allowRawHtml: false` disables `rawHtml`, `html`, and `layout`), with `restricted` and `strict` available for tighter gating ([#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- **Clean server/client type separation**: moved browser/DOM SDK types into `src/kit/client-types.ts` so `mr-md/kit` has zero DOM type dependencies, and propagated validated `settings` consistently across all extension hook contexts.
- **CI/CD hardening**: added `concurrency` cancellation for PRs, `--frozen-lockfile` installs, and `bun run api:check` to CI, and fixed the `publish-quiz` workflow to build core, strip `workspace:*` devDependencies, and pass `--ignore-scripts`.
- **Documentation**: overhauled `docs/extensions.md`, `mr-markdown-documentation/08-extensions.md`, and `ARCHITECTURE.md` to document the v1 `mr-md/kit` API and security model.
- Bumped package version and extension peer dependency floor to `4.0.0-alpha.5`.

### Fixed
- Fixed `mr-md ext create` scaffolding so `dist/client.js` bundles `mr-md/kit/client` inline (no bare module specifier on Node), `tsconfig.json` typechecks cleanly without `TS6059`, and `bun run build` emits `dist/index.d.ts`.
- Hardened extension security and runtime edge cases: polynomial regex avoidance in `sanitizeAssetSegment`, Marimo iframe hardening, `setup` permission in `extensionPermissionSchema`, and `data-mrmd` attribute migration in client scripts ([#83](https://github.com/chirayuChhabra/mr-md/pull/83), [#84](https://github.com/chirayuChhabra/mr-md/pull/84)).
- Fixed orbital slingshot inner range label collision and timeline rename form race ([#81](https://github.com/chirayuChhabra/mr-md/pull/81), [#82](https://github.com/chirayuChhabra/mr-md/pull/82)).

## [4.0.0-alpha.4] - 2026-12-26

### Added
- **`@mr-md/code-runner` (`0.1.0`)**: extracted runnable code blocks into a standalone workspace extension with browser JS/TS/Python execution, configurable remote HTTP runner endpoints, and a Wandbox preset ([#78](https://github.com/chirayuChhabra/mr-md/pull/78), [#79](https://github.com/chirayuChhabra/mr-md/pull/79)).
- **`@mr-md/marimo` (`0.1.0`)**: added reactive Python notebook and island extension backed by Marimo WebAssembly, warm snapshots, a service worker, and a caching dev proxy ([#79](https://github.com/chirayuChhabra/mr-md/pull/79)).
- Client extension swap lifecycle hooks (`beforeSwap` and `patchDocument`) and verified first-party package support for `@mr-md/code-runner` and `@mr-md/marimo` ([#79](https://github.com/chirayuChhabra/mr-md/pull/79)).
- Dedicated npm publish workflows for `@mr-md/code-runner` (`code-runner-v*`) and `@mr-md/marimo` (`marimo-v*`) ([#78](https://github.com/chirayuChhabra/mr-md/pull/78), [#79](https://github.com/chirayuChhabra/mr-md/pull/79)).
- **Modular extension system (`mr-md/extensions`) and standard library (`mr-md/stdlib`)**: versioned extension API (`MRMD_EXTENSION_API_VERSION = 1`) with `setup`, `beforeParse`, `markdown`, `blocks`, `transformLesson`, `transformChapter`, `slots`, `layout`, `chapterLayout`, `transformHtml`, `buildEnd`, and `configureServer` hooks, plus `defineExtension()`.
- **Custom block syntax**: `<custom-tag>` and `:::directive` blocks parsed via `src/parser/extension-syntax.ts` with nesting depth tracking, escaped-quote attribute parsing, fenced-code-block awareness, and trailing-text preservation.
- **Extension asset pipeline and client lifecycle**: `styles` and `clientEntry` (`.ts`/`.tsx`/`.mts`/`.cts`/`.jsx`/`.js`) bundled with `Bun.build`, emitted with hashed names in multi-page mode or inlined in standalone single-file builds, with `realpathSync` import/load confinement (blocking `file:` URLs and directory escapes). Browser runtime exposes typed `window.MrMarkdown` (`registerExtension`, `mountExtensions`, `unmountExtensions`, `setActivityActive`).
- **Native right-side extension bar (`.bk-ext-bar`)**: opt-in `activityBar` descriptor on `MrmdExtension` (`id`, `label`, `icon`, optional `order`) rendered natively inside `.bk-body` (hidden when empty, excludes built-in `@mr-md/*` extensions and non-opted-in extensions, gated by the `slots` permission, DOMPurify-sanitized icons, responsive and hidden in `html[data-phone-app]`). Clicks toggle `aria-pressed`/`data-active`, invoke `lifecycle.onActivate`, dispatch `mrmd:extension-activate`, and persist across SPA navigation.
- **Capability permission model (`extensionSecurity`)**: `mrmd.config.json` policy with `restricted` (default), `strict`, and `trusted` modes, per-extension `allow` lists, DOMPurify sanitization for `blocks.render`, `block.head`, and `slots` when `rawHtml` is not granted, and 11 permissions split into standard (`parse`, `blocks`, `ast`, `slots`, `assets`) and privileged (`rawHtml`, `scripts`, `server`, `build`, `html`, `layout`).
- Async compilation entrypoints (`compileProjectAsync`, `buildProjectAsync`, `buildFileAsync`, `parseChapterAsync`) executing the full extension lifecycle, plus opt-in `autoDiscoverExtensions` (defaults to `false`).
- Browser E2E and unit regression test suites in `test/extensions.test.ts`, `test/extensions-browser.test.ts`, and `test/extensions-security.test.ts`.
- Variant dropdowns for copyable code blocks: separate options inside a single fenced block with `--- <option>` (such as `--- npm` and `--- bun`, plus optional `default` or language names like `--- javascript`) to switch displayed code, update the language badge, copy the active snippet, and sync matching selections across pages.
- Code-split lazy loading for CodeMirror (`cm-editor.bundle.js`) with speculative link prefetching, a 10s loader timeout fallback, and AST-safe state-machine CSS minification alongside `DOMPurify` HTML sanitization.
- Repository module map and architecture overview in `ARCHITECTURE.md`.

### Fixed
- Verify official `@mr-md/*` extension identity in `src/extensions/loader.ts` (non-local specifier, matching `package.json` `name`, and `"mr-md": { "extension": true }`) before granting privileged permissions in `restricted` mode; reject spoofed `@mr-md/*` names on local files and direct objects.
- Confine `@mr-md/marimo` `.py` and `.config.json` reads inside `contentBase` with `realpathSync`, and unify `escapeScriptJson()` (`<`, `>`, `&`, `\u2028`, `\u2029`) across `@mr-md/code-runner` client config serialization.
- Remove double top offset on the world portal flight canvas ([#76](https://github.com/chirayuChhabra/mr-md/pull/76)) and overhaul solar system comets, asteroid belts, stars, and HUD ([#77](https://github.com/chirayuChhabra/mr-md/pull/77)).
- Enforce canonical path confinement (`realpathSync`), HTML/attribute escaping, and symlink/traversal guards across asset copying, chapter markdown links, companion `.config.json` loading, Blog Kit custom engines, and `mr-md dev`.
- Serialize concurrent dev rebuilds, preserve accumulated reload flags, validate detached dev server PIDs on stop, and deduplicate concurrent Shiki language grammar loads.
- Fix View Transitions navigation cancellation, PJAX step-simulation unmounting, iframe fallback reset non-`srcdoc` handling, phone overlay back-navigation recovery, mobile drawer collapse, and `localStorage` error guards.
- Eliminate world portal rAF leaks, double-exit races, phone keyboard hold leaks, and detached CodeMirror / autocomplete listeners.
- Fix telemetry dynamic iframe resolution, snapshot capture lockouts when no iframe is active, saved-moment CSV export, IndexedDB `onblocked`/`abort` handling, and saved-card inline rename persistence races.
- Remove all `// @ts-nocheck` suppressions across source modules and fix duplicate world listeners in iframe templates.
- Restore saved simulation state, controls, and measurement history together. Returning to Live restores its previous playback state, and a failed capture leaves the Live run available.
- Keep browser Back and close actions in sync for expanded labs and worlds, including labs on pages with Blog Kit replacement engines.
- Reinitialize Blog Kit replacement controls after Markdown edits in `mr-md dev`. In-place lesson reloads now close expanded workspaces before replacing the lesson.
- Keep a single animation loop for block and guided-step simulations when playback starts before the canvas becomes visible.
- Make browser Back dismiss Search, Contents, and Appearance on phones. Forward reopens the overlay on the correct lesson.

### Changed
- Modularize monolithic client entrypoints (`editor`, `measurement`, `phone`, `runner`, `steps`, `telemetry`, `ui`, `workspace`, `world`, `shared`) and split `src/styles/theme.css` into 11 layered theme partials (`src/styles/theme/*.css`).
- Slim `dist/` and chapter `out/assets/` outputs by compiling only runtime bundles (`app.bundle.js`, `cm-editor.bundle.js`, `theme.css`, `pixel-portal-frame.png`), cutting `app.bundle.js` from `1.1M` to `291K` and `dist/` from `4.0M` to `2.6M`.
- Preload Shiki grammars across chapter lessons in a single pass and parallelize framework TypeScript compilation and bundle generation.
- Batch telemetry readout lookups and reuse number formatters to reduce work during simulation playback.
- Cache authored phone search passages and their normalized text. Search still reads edited code from open lessons.
- **Breaking (`extensionSecurity` default):** Non-builtin extensions now run in `restricted` mode by default instead of unrestricted `trusted` mode. Standard permissions (`parse`, `blocks`, `ast`, `slots`, `assets`) must be declared on the extension; privileged permissions (`rawHtml`, `scripts`, `server`, `build`, `html`, `layout`) and overriding built-in `@mr-md/*` blocks require explicit approval in `extensionSecurity.allow[name]` or `extensionSecurity.mode: "trusted"`. HTML emitted by blocks, block heads, and slots is sanitized with DOMPurify unless `rawHtml` is granted.
- Move built-in block renderers (`stdlibExtension`, `quizExtension`, `simulationExtension`) onto the public extension contract.
- Harden `mr-md dev` for extensions: bind `127.0.0.1` by default (`--host` exposes LAN), validate route prefixes and reject decoded path traversal (`..`, `\`, `\0`) with `400`, run previous route cleanups before configuring rebuilt routes, use `wss://` on HTTPS pages, and watch local extension directories with entry-module cache busting.
- Extract custom tag/directive scanning and escaped-quote attribute parsing out of `src/parser/mdx.ts` into `src/parser/extension-syntax.ts`.
- Share per-lesson heading ID counters across `markdown`, `callout`, `columns`, `section`, and extension `renderMarkdown` calls, use `Object.hasOwn` for `policy.allow` lookups, strip prototype-polluting keys from `data-mrmd-props`, and run both returned cleanup functions and `lifecycle.unmount` on client extension unmount.
- Preserve persistent SPA slots (`head`, `sidebarTop`, `sidebarBottom`, `bodyEnd`) across navigation while replacing per-lesson slots (`topBar`, `lessonHeader`, `lessonFooter`).

## [4.0.0-alpha.3] - 2026-11-26

### Added
- **Blog Kit** lets chapters replace the `theme`, `content`, `testing`, `simulation`, and `code` renderers with local modules or installed packages. Engines receive typed inputs and can return HTML, CSS, browser JavaScript, and navigation entries.
- Add `mrmd.config.json` and the packaged `mr-md/config.schema.json` schema for lesson order, chapter defaults, and per-lesson settings. Built-in settings include theme colors, fonts, layout, and density, plus quiz retries and answer explanations.
- Export `compileProject` and `buildProject` for programmatic chapter builds.
- Add [Blog Kit documentation](docs/blog-kit.md) and a [playground comparison](playground/blog-kit/compare/) that builds the same lesson as stock Mr. Markdown, Field Notes, and Mission Control.
- Oscillator spring and kinetic energy measurements with graphs and toggleable scene annotations, plus arrow-key cart controls ([#69](https://github.com/chirayuChhabra/mr-md/pull/69)).
- Phone course navigation with Continue learning, lesson-scoped contents, course and lesson search, and preserved lesson scroll positions, editor drafts, and output when revisiting lessons.
- Compact phone code-runner controls with inline Run, Compile, and Check Answer actions, plus a menu for Hint, Reset, and Copy.
- Persistent saved simulation states with screenshots, settings, exact state, and independent measurement histories stored in IndexedDB.
- Named automatic saves through telemetry `saveStates` rules with per-run and cooldown options.
- Labeled user interaction segments on time and custom X/Y graphs, preserved with saved histories.
- **Measurement Graphs and Scene Guides**:
  - Stats and Graphs views with author-defined plots and learner-created X/Y plots from numeric telemetry.
  - Draggable, minimizable floating graph windows and a separate browser tab for comparing live plots, with bounded sample history.
  - Measurement rows that toggle scene guides, with session-persisted visibility and graph layout preferences across trial resets.
  - Conditional measurement colors and labels, threshold-based unread counts, and configurable event notifications with cooldowns and toast limits.
  - `measurements` startup configuration for visible guides, graph windows, initial inspector tab, notifications, and timeline options.
- **Simulation Timeline and Snapshots**:
  - Opt-in `timeline` configuration with an initial state and manual Save moment button when exact snapshots are supported.
  - Exact state capture and restoration through `window.bkRegisterSnapshot`, with a restoration guard exposed as `window.__bkRestoring`.
  - Select saved moments to restore and pause the simulation; return with Back to live or continue from the restored state by resuming, changing a control, or interacting with the scene.
  - Independent saved measurement histories restored with each saved state.
  - Named canvas and SVG captures with thumbnails and PNG downloads.
- Spring measurements playground with draggable mass, physical controls, scene guides, graphs, and snapshot registration; expanded simulation authoring documentation.
- Unified full-width topbar with single breadcrumb navigation (`[ ◨ ] Parent / Current`) and stationary sidebar toggle button across all themes.
- **Full-Window Simulation Workspace & Inspector**:
  - Full-window lab dialog (`role="dialog"`) expanding inline block and step simulations into a stage and inspector column, with lesson navigation available from the topbar.
  - Background isolation setting non-active lesson elements `inert`, with lesson scroll position, sidebar state, and prior focus restored upon exit.
  - Dual-tab inspector layout separating `Controls` and `Measurements` when telemetry is present, with continuation cues for scrollable panels.
  - Centered playback controls with Pause/Resume and in-place Reset buttons.
  - Pause overlay on the stage with a Resume trigger and keyboard hints.
  - Global keyboard shortcuts: `Space` to toggle play/pause, `R` to reset model or trial, `←` / `→` for step navigation, and `Escape` to close the workspace.
- **Abstract Live Telemetry**:
  - Companion config `telemetry` schema defining named outputs with `label`, `unit`, `precision`, `group`, `description`, and `display` (`metric`, `status`, or `row`).
  - Runtime publishing via `sim.publishTelemetry()` and global `window.bkTelemetry()`.
  - Host-side update coalescing with `requestAnimationFrame` to avoid layout thrashing during animation frames.
  - Readout formatting with unit badges and explicit `—` placeholders for unpublished or null values.
- **Typed Authoring SDK & Configuration Schema**:
  - Packaged `mr-md/simulation` module and global `window.defineSimulation({ props })` runtime providing typed `props`, `isPlaying`, `onPropsChange`, `onReset`, `onPlaybackChange`, `publishTelemetry`, `deltaTime()`, and `dispose()`.
  - Frame delta calculation via `deltaTime()` returning elapsed seconds while active, zero while paused, and capped at 0.1s after delays.
  - Exported JSON Schema (`mr-md/simulation.schema.json`) for IDE completion in sibling `.config.json` files.
  - Ahead-of-time configuration validation (`validateSimulationConfig`) reporting invalid fields, missing defaults, out-of-bounds ranges, and unknown advanced controls with file and path diagnostics.
- **Responsive Canvas Framing**:
  - Fixed logical dimensions by default in both `bkSetup` forms, with uniform scaling and full-viewport canvas backgrounds. Explicit `{ framing: "responsive" }` expands callback dimensions with the viewport.
  - Optional `{ framing: "contain" }` preserving fixed aspect ratios with letterboxing, and `{ framing: "bleed" }` exposing expanded background bounds through callback arguments.
  - Immediate canvas background synchronization eliminating white flash during theme switches.
- **Expanded Host Controls Contract**:
  - Segmented button groups (`type: "segmented"`) and compact pickers (`type: "select"`).
  - Numeric unit suffixes (`unit: "N/m"`, `"kg"`).
  - Discrete push-button actions (`actions`) with configurable color tokens (`accent`, `neutral`, `red`, `green`, `amber`) dispatching `bk:action` window events.
  - Parameter bundles (`presets`) updating all configured properties atomically.
  - Collective `advancedControls` array placing secondary tunables inside a native disclosure, resolving visibility via `control.advanced ?? advancedControls.includes(key)`.

### Fixed
- Reject lesson output paths that collide with each other or the chapter index, including paths that differ only in case or Unicode normalization.
- Align the phone Appearance sheet controls with consistent padding and remove the duplicate theme toggle ([#68](https://github.com/chirayuChhabra/mr-md/pull/68)).
- Stabilize oscillator viscous, quadratic, and dry-friction damping, scale impulses by mass, and support cart dragging along the diagonal track ([#69](https://github.com/chirayuChhabra/mr-md/pull/69)).
- Include Measurements and Saved panel styles in shared chapter assets, matching standalone pages.
- Let expanded simulation canvases fill their containers without forcing the iframe to its original aspect ratio; preserve drawing proportions and model coordinates.
- Close the inherited sidebar when entering a simulation so it cannot cover the scene or graph windows, and restore its prior state on exit.
- Remove collapsed desktop navigation from keyboard focus and synchronize accessibility state across sidebar controls.
- Follow same-page lesson and breadcrumb links from expanded simulations while restoring scrolling and clearing temporary workspace history.
- Restore snapshot measurements alongside model state, and prevent `deltaTime()` from advancing the model during restoration redraws.
- Preserve concurrent saved-state changes across tabs without stale writes erasing newer saves or resurrecting deletions.
- Reject invalid dimensions consistently across all `bkSetup` overloads.
- Reject malformed PNG Base64 data before snapshot download decoding.
- Ignore generated build output, `node_modules`, and `.git` changes in the development watcher to prevent repeated rebuilds.
- Preserve nested course assets, lesson hash navigation, and ordinary video embeds during phone navigation; reject lesson slugs that escape the build output directory.
- Improve Compile and Next lesson contrast across light and dark palettes.
- Verify saved-card action visibility against pointer capabilities in browser tests, including touch devices and headless CI.
- Redraw scene edits while paused without advancing simulation time.
- Preserve samples recorded at the same simulation time when pairing custom graph axes.
- Crop snapshot images to visible scene bounds.
- Restore close controls, fullscreen breadcrumbs, navigation history, and lesson scroll position when leaving lab and world simulations.
- Synchronize playback state when restoring simulation snapshots.
- Wait for snapshot restoration to finish before continuing from a saved moment.
- Improve syntax highlighting and line number contrast in light-mode code editors.
- Preserve CodeMirror editor styles across dev server live reloads.

### Changed
- Update the `mr-md-simulations` skill to v1.6.0 with authoring guides for time and X/Y graphs, scene guides, persistent saved moments, phone and tablet layouts, and Blog Kit renderer selection.
- Drive chapter builds, previews, and previous/next navigation from `content.lessons`. Chapters without an explicit list discover lessons by filename, with support for complete legacy frontmatter indexes. `mr-md generate` adds new lessons to the configured list.
- Rebuild and reload the development preview when chapter settings or renderer modules change. Chapters using custom renderers use full-page navigation so each lesson loads its own scripts and styles.
- Honor the simulation companion config's `height` in collapsed block previews. Previews without an explicit height use the default 16:9 ratio, and controls open in the lab workspace.
- Redesign the oscillator example as a diagonal 3D apparatus with mass stacking and damping visuals that respond to its settings ([#69](https://github.com/chirayuChhabra/mr-md/pull/69)).
- Replace the mobile coming-soon screen with responsive phone and tablet lesson layouts, touch-sized controls, accessible drawers, and reduced-motion support.
- Keep phone code editors and media inline, wrap editor lines, use 16px touch input text, and enable inline video playback.
- Show an Open on desktop notice for simulations, guided labs, and immersive worlds on phones, with simulation frames deferred to avoid running them in the background.
- Fit expanded tablet simulations to the viewport and authored aspect ratio, with controls below the scene in portrait and beside it in landscape; restore navigation, focus, and scrolling on close.
- Share versioned styles, client code, and a phone route bundle across course pages for lesson navigation without full-page reloads.
- Replace the Timeline inspector with Saved cards supporting rename, delete with Undo, image download, and return to Live.
- Keep saved states across resets and reloads; continuing a saved state replaces Live while preserving the saved copy.
- Move Save moment beside playback controls and use an icon-only Play button.
- Keep measurement view controls visible.
- Replace the oscillator example's canvas plots with host measurement graphs, add displacement, velocity direction, and near-critical damping states, and enable exact timeline snapshots.
- Rename the simulation inspector's Controls tab to Settings, arrange measurements in aligned instrument rows, and add a separate Saved tab.
- Clear Live trial samples and notification state on reset while preserving graph layout, scene visibility, and the active inspector tab.
- Streamlined sidebar header by eliminating duplicate document titles and redundant branding.
- Converted sidebar toggle button into a clean, borderless icon with matching 24px height and vertical alignment with breadcrumbs across all themes (Standard, Neo, Playful).
- Updated guided step simulations (`type: "steps"`) to integrate with the shared modal workspace, isolating trial parameter resets (`initialProps`) without reloading iframes.
- In-place model reset via `sim.onReset` or `window.bkOnReset`, with automatic iframe reload fallback for legacy simulations.
- Instruct the simulation skill to preserve existing lesson content and flag potential inaccuracies without editing them unless asked.

## [4.0.0-alpha.2] - 2026-11-02

### Added
- Show a light or dark coming-soon screen on mobile and tablet-sized displays, with a prompt to use desktop for now.
- **Immersive Simulation Worlds (`type: "world"`)**:
  - Full-screen explorable scenes with hold-to-enter portals (`minimal`, `wormhole`, and `pixel`), exit controls, Escape handling, and browser Back integration.
  - Host-managed 2D worlds with pan, cursor-centered zoom, keyboard navigation, and coordinate conversion helpers; custom WebGL / Three.js renderers are also supported.
  - Companion `.config.json` configuration and the `lesson.world()` builder API, with minimal, matrix, cosmos, and solar-system documentation examples.
- Modern simulation authoring skill with guided-step, host-managed 2D world, and custom 3D world starters; lifecycle, navigation, appearance, and validation references.
- **CodeMirror 6 AST-Backed Code Editor & Autocomplete (`.bk-code-runner`)**:
  - Interactive CodeMirror 6 code editor engine with real-time Lezer AST parsing, custom syntax highlighting matching the mr-md theme, and line gutters.
  - Context-aware autocomplete for JavaScript, TypeScript, Python, C++, and Rust:
    - Smart module import gating (suggests module members such as `math.` or `random.` only when explicitly imported in Python).
    - Scope and namespace completions (e.g. `std::` namespace members in C++, `Vec::` in Rust).
    - Interpolation awareness (permits completions inside Python f-string replacement braces `{expr}` and JavaScript template literal expressions `${expr}` while suppressing inside comments and raw string literals).
    - In-buffer identifier harvesting, built-in global suggestions, and multi-language snippets (`clg`, `def`, `main`, `println!`).
  - Dual-layer fallback engine (`BkAutocomplete`) providing auto-closing brackets, skip-over typing, and completion popups in non-CodeMirror environments.
  - Editor state synchronization with run, reset, copy, and Wandbox compilation cache invalidation.
- **Unified Syntax Theme as Single Source of Truth**:
  - Custom Shiki TextMate theme (`mrMdShikiTheme`) in `src/renderer/markdown/syntax-theme.ts` emitting CSS variable references (`var(--accent)`, `var(--blue)`, `var(--teal)`, `var(--amber)`, `var(--violet)`, `var(--rose)`, `var(--faint)`, `var(--text-code)`) directly into inline styles, allowing pre-rendered static blocks to dynamically react to light/dark modes and custom themes with zero client runtime overhead.
  - Shared `getLanguageDisplay()` mapping for consistent language labels and pill badges (`C++`, `JavaScript`, `Python`, `TypeScript`, `Bash`, etc.) across both static blocks and interactive runners.
  - Static code block chrome modernization with pill badges (`.bk-code-badge`) and action header bars containing a declarative copy button matching `.bk-runner-header`.
- **Interactive Step-by-Step Simulations (`type: "steps"`)**:
  - Guided interactive labs with milestones, progressive objectives, LaTeX and Markdown instructions, hint drawers, and success feedback toasts.
  - Companion `.config.json` schema with `"type": "steps"`, step definitions, target badges, and custom per-step parameters (`initialProps`).
  - First-class custom audio asset bundling (`audio: "./path.mp3"`) with fingerprinting to `out/assets/`, alongside opt-in text-to-speech (`voice`).
  - Dedicated step runner controls with keyboard shortcuts (`Space` to toggle play/pause, `R` to reset trial, `←` / `→` arrow keys to navigate steps, and clickable milestone progress dots).
  - Programmatic Builder API: `lesson.steps()` and automatic routing in `lesson.lab()` when the config specifies `"type": "steps"`.
  - Author runtime hooks: `window.bkOnStep(cb)`, `window.bkOnReset(cb)`, and flexible `window.bkCompleteStep(feedback)`.
  - Seamless theme adaptation for Standard, Neo, and Playful design systems.
- **Interactive Runnable Code Blocks (`.bk-code-runner`)**: Embed and execute live code blocks natively within Markdown lessons using the `run` or `runnable` fence flags.
- **Client-Side Sandbox Runners (JavaScript & TypeScript)**: Execute code directly in browser-native Web Workers with circular-safe custom console streaming and TypeScript type stripping.
- **In-Browser Python Engine**: Instantaneous zero-server Python 3 compilation and execution via Skulpt with stdlib support and runaway execution timeouts.
- **Dual-Layer Live Syntax Highlighting**: Lightweight Prism server-side pre-tokenization and 60fps client synchronizer with pixel-perfect line numbers and synchronized scrolling.
- **IDE Shortcuts & Editing Ergonomics**:
  - `Cmd + /` / `Ctrl + /` line and multi-line comment toggling across 17+ programming languages with preserved native undo/redo history.
  - Multi-line `Tab` indent and `Shift + Tab` unindent.
  - Smart indentation on `Enter` (matching indentation and auto-indenting after `{`, `:`, `[`, `(`).
  - Bracket & quote pair auto-wrapping and matched backspace deletion.
- **Two-Stage Ahead-of-Time Compilation (`two-step` mode)**: Compiles C++, C, Rust, Go, Java, Zig with Wandbox, caches binary output, and provides instant machine code execution (`$ ./a.out`) to teach learners the speed difference between ahead-of-time compilation and execution.
- **Interactive Programming Quizzes & Challenges**:
  - Clean YAML frontmatter authoring (`challenge` flag) with `title`, `expected`, `match`, `hint`, and `stdin`, automatically parsed and stripped from the student's starter code.
  - Support for `exact`, `regex` (for dynamic or random outputs like dice rolls), and `contains` evaluation strategies.
  - Collapsible hint drawers, celebratory success banners, and structured expected vs. actual comparison cards.
- **Compiled Language Challenges**: Algorithmic challenges in C++, Rust, Go, and C with single-action automated compilation, stdout capture, and compiler error diagnostics.
- **Modern Full-Width Topbar**: Introduced a persistent top navigation bar spanning the entire width above the layout, housing breadcrumb context, navigation controls, and quick settings.
- **Dynamic Contextual Breadcrumbs**:
  - Displays hierarchical navigation (`<Course / Chapter Title> / <Lesson Title> / <Active Section>`), dynamically resolving the parent chapter/course title (e.g. `Mr Markdown Documentation`) instead of generic placeholders.
  - Interactive breadcrumbs: parent link navigates back to chapter overview, lesson title smoothly scrolls the page back to the top, and active section dynamically updates on scroll and jumps to heading anchors.
- **Dedicated Sidebar Panel Toggle**: Replaced generic hamburger drawer lines with a modern developer-focused panel toggle icon (`panel-left` rect with vertical divider).
- **Quick Theme Toggle in Topbar**: Added a topbar dark/light mode toggle with smooth sun/moon SVG transitions for one-click theme switching without needing to open the full settings panel.
- **Top Bar Reading Progress**: Added a minimal reading progress indicator along the bottom edge of the topbar that updates dynamically during lesson reading.
- **Configurable Eyebrow & Metadata**: Added full support for custom eyebrow headers (`eyebrow` in frontmatter), optional disabling, author bylines, descriptions, and tag badges with `+N` overflow counters.
- **Sidebar State Persistence**: Sidebar collapsed state is now remembered across page reloads and transitions in `localStorage`, with an early initialization script to eliminate layout flickering.
- **Responsive Mobile Drawer**: Sidebar expands into an off-canvas drawer with smooth backdrop dismissal on screens under 800px.
- **Keyboard Navigation**: Pressing `Escape` now cleanly closes/dismisses maximized object views.
- **Dev server keyboard shortcuts**: While `mr-md dev` is running in a TTY, press `u` to reprint the URL box, `o` to open the browser, `c` to clear the console, `q` to quit, or `h` for shortcut help.
- **Dev server `--open` flag**: Automatically opens the browser on startup (`mr-md dev --open`).
- **Detached mode (`-d` / `--detach`)**: Run the dev server as a background process. The parent prints the URL box and a `tail -f` log hint, then exits immediately (`mr-md dev -d <target>`).
- **`mr-md stop` command**: Stops a background dev server by reading the PID file and sending `SIGINT` (`mr-md stop <target>`).
- **Cross-platform browser opener**: `openBrowser(url)` helper in `src/cli/utils.ts` using the appropriate OS command (`open`, `xdg-open`, `start`).

### Changed
- Refreshed the showcase, quickstart, feature and quiz guides; added a dedicated coding guide with runnable examples, challenges, compiled languages and connectivity requirements.
- **Dependencies Update**:
  - Upgraded `katex` to `^0.19.1` and updated KaTeX CSS CDN link in page templates to `0.19.1`.
  - Upgraded `isomorphic-dompurify` to `^4.6.0`, `marked` to `^18.1.2`, `shiki` to `^4.5.0`, and `zod` to `^4.6.7`.
  - Upgraded dev dependencies: `@biomejs/biome` to `^2.6.3`, `@types/node` to `^26.6.5`, `lint-staged` to `^17.6.0`, and `puppeteer` to `^25.16.0`.
- **Code Block Typography & Aesthetic Parity**:
  - Aligned typography metrics between `.bk-code-block pre` and `.bk-code-runner`: `font-size: 13.5px`, `line-height: 1.6`, and `tab-size: 2`.
  - Aligned code block header bars to `min-height: 44px`, `padding: 8px 14px`, and glass background tint across both static code blocks and runners.
  - Removed outdated `.hljs-*` CSS rules and obsolete `html[data-theme='dark'] .shiki span { color: var(--shiki-dark) !important; }` overrides.
- **Unified Sidebar Across All Pages**: Restored consistent sidebar navigation on the course/chapter dashboard (`index.html`), maintaining uniform layout and muscle memory across both lesson reading and course browsing.
- **Motionless Topbar Controls**: Enforced stable, motionless hover and active states (`transform: none`, no jump or spring cubic-bezier) on topbar icon buttons across standard, neo, and playful themes.
- **Playful UI Layout Alignment**: Removed the radius gap between playful sidebar and topbar, rendering sidebar flush against the topbar border for a cohesive visual structure.
- **Sidebar & Header Layout**:
  - Restored display settings gear icon to the sidebar footer for easy access.
  - Removed redundant tags and author initials badge from the sidebar for cleaner, focused navigation.
  - Reorganized lesson hero header: tags are displayed neatly in an eyebrow row with a `+N` badge for overflow tags, and the author is presented with an explicit byline below.
- **Neo UI Theme Polish**:
  - Eliminated the visual glitch of sharp outer corners and curved inner borders on Neo timeline cards and nodes.
  - Refined Neo segmented controls, setting panels, and tag pill styling.
- **Dev server serve box**: Replaced the tall multi-line box with a compact wide 2-column layout (URLs on the left, keyboard shortcuts on the right).
- **Dev server HTTP logging**: Static assets (`.css`, `.js`, images, fonts, etc.) are now silenced from terminal output by default. Use `--verbose` / `-v` to restore full logging.

### Fixed
- Keep autocomplete suggestions open and repositioned when typing scrolls the editor; make the browser regression start from a deterministic editor state.
- Run CI for pull requests targeting `immersive_simulation_world_view`.
- **Cross-Engine Syntax Highlighting Parity**:
  - Resolved function call scope leakage in Shiki where arguments and base objects (`console`, `sample`, `col`, `matrix`, `row`) were incorrectly colored as functions by narrowing TextMate scope to `meta.function-call.generic`.
  - Aligned C++ template type argument angle brackets (`vector<int>`) to `punctuation` (`var(--faint)`) in Prism runner via a dedicated `generic-type` grammar matching Shiki's TextMate delimiter conventions.
  - Aligned Python return type annotations (`->`) as a unified operator (`var(--violet)`) in both Prism and Shiki.
  - Aligned JavaScript template string interpolations (`${result}`) by explicitly scoping embedded expressions to `var(--text-code)` and interpolation delimiters (`${`, `}`) to `var(--faint)`.
- **Runner Code Copy Detachment**: Added an exclusion guard in `bkInitCodeCopy()` preventing global code-block copy containers from wrapping and displacing `.bk-code-runner` highlight layers.
- **Premature Compilation Abort Bug**: Added a double-click debounce guard in two-step compilation mode and separated timeout events from manual user aborts so compiling never gets erroneously canceled.
- **Challenge Header Cohesion**: Removed cluttered goal pills from the header, merged duplicate language and challenge tags into clean unified badges, and enforced single-line baseline alignment with `white-space: nowrap;` across all action buttons.
- **Chapter Overview Routing**: Generated both `index.html` and `${slug}.html` on chapter builds to prevent 404 errors when navigating back from lesson breadcrumbs.
- **Breadcrumb Hierarchy Naming**: Corrected breadcrumb parent title resolution to inherit the actual course/chapter title rather than static `"Overview"`.
- **Router Popstate Navigation**: In-page hash navigation via browser back/forward no longer triggers a full PJAX re-fetch or page flash.
- **Scroll Container Anchor Handling**: Initial URL hash scrolling correctly targets the `.bk-main` container instead of `window`.
- **Iframe Pointer Trapping**: Window scroll capture now properly adds `.bk-is-scrolling` during `.bk-main` scrolls, preventing embedded iframes from capturing mouse events.
- **Simulation Theme Sync**: Newly mounted simulation iframes now reliably receive the current theme on PJAX page transitions.
- **Maximized View Lifecycle**: Maximized containers are automatically cleaned up when navigating to another page via PJAX.
- **Quiz Parsing**: Added whitespace trimming prior to Base64 decoding in quiz parser to prevent decode crashes on untrimmed markup.
- **Clipboard Fallback**: Added a document fallback copy mechanism for non-secure / HTTP environments where `navigator.clipboard` is unavailable.
- **YouTube Embed Interactivity**: Removed intrusive global mousemove blur handler from YouTube embeds.
- **YouTube URL Parser**: Resolved video ID corruption when URLs are quoted or contain trailing quotes/hash fragments, ensuring both standard watch URLs (`youtube.com/watch?v=...`) and short URLs (`youtu.be/...`) embed reliably.
- **YouTube Timestamps & Formats**: Supported timestamp/start offsets (`?t=...`, `&start=...`), live stream URLs (`youtube.com/live/...`), and YouTube Shorts across the parser and builder.
- **Router prefetch**: `prefetchLink` no longer attempts to prefetch the current page when hovering in-page hash (`#`) anchor links.

## [4.0.0-alpha.1] - 2026-09-24

### Added
- **Agent Skill System**: First-class simulation skill for AI coding agents (`skills/mr-md-simulations/`)
- **Skill CLI**: `mr-md skill install|update|status|remove` commands for managing agent skills
- **Theme color helper**: Exported `bkThemeColors()` utility for consistent theme token mapping

### Fixed
- **Markdown video parsing**: Fix parser failing to extract video media elements due to trailing text in the same paragraph
- **Heading parsing**: Parse inline markdown in headings and strip formatting for TOC, using DOMPurify to sanitize text and satisfy CodeQL
- **Simulation size**: Standardize all simulation logical size to 1280×720 (16:9)
- **Skill CLI**: Pin skill source to exact git tag for reliability
- **Canvas fitting**: Simulations now use `Math.min` scaling to prevent clipping and overflow
- **Dark-mode text contrast**: Theme bridge reads `--ink` and `--muted` CSS properties instead of undefined `--text` / `--text-light`
- **Iframe background sync**: Simulation iframe background now syncs to host `--bg` color on theme change

### Changed
- **UI styles**: Overhauled pathfinder HUD and simulation theme styles
- **Dependencies & Logging**: Updated dependencies and refined CLI logs
- **Documentation**: Various documentation improvements, standardizing AI assistant names, adding cross-references, and grouping media embeds
- **License**: Changed from PolyForm Noncommercial 1.0.0 to Apache License 2.0

---

## [3.1.1] - 2026-09-15

### Fixed
- Finalize v3.1.1 release

## [3.1.0] - 2026-09-14

### Added
- Assembly language support and aliases for code block syntax highlighting

### Fixed
- Use AST parsing to reliably preload language styles for code blocks
- Support case-insensitive and broad language syntax highlighting in code blocks

## [3.0.2] - 2026-08-28

### Fixed
- Resolve js-yaml version conflict for npm publish
- Increase test timeout for puppeteer in CI

## [3.0.1] - 2026-08-20

### Fixed
- Resolve Netlify SPA routing, timeline scrolling, and smooth view transitions

## [3.0.0] - 2026-08-18

### Added
- Complete rewrite with modular renderer architecture
- Built-in KaTeX math rendering (inline and block)
- Native GitHub-flavored callouts/alerts
- Interactive quiz system (`.quiz.md` files)
- Interactive simulation embeds (`.js` / `.ts` files with `.config.json`)
- Live theming engine with light/dark modes, color palettes, and UI styles
- Responsive columns layout component
- Media embeds for images, video, audio, and YouTube
- CLI commands: `build`, `dev`, `generate`
- Hot-module reloading dev server
- Multi-OS CI/CD pipeline with automated npm publishing
- Husky + lint-staged for pre-commit formatting

### Changed
- Migrated to ESM modules
- Migrated to Bun runtime
- Replaced gray-matter with @11ty/gray-matter for js-yaml v4 support

[Unreleased]: https://github.com/chirayuChhabra/mr-md/compare/v4.0.0-alpha.3...develop
[4.0.0-alpha.3]: https://github.com/chirayuChhabra/mr-md/compare/v4.0.0-alpha.2...v4.0.0-alpha.3
[4.0.0-alpha.2]: https://github.com/chirayuChhabra/mr-md/compare/v4.0.0-alpha.1...v4.0.0-alpha.2
[4.0.0-alpha.1]: https://github.com/chirayuChhabra/mr-md/compare/v3.1.1...v4.0.0-alpha.1
[3.1.1]: https://github.com/chirayuChhabra/mr-md/compare/v3.1.0...v3.1.1
[3.1.0]: https://github.com/chirayuChhabra/mr-md/compare/v3.0.2...v3.1.0
[3.0.2]: https://github.com/chirayuChhabra/mr-md/compare/v3.0.1...v3.0.2
[3.0.1]: https://github.com/chirayuChhabra/mr-md/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/chirayuChhabra/mr-md/compare/v1.0.1...v3.0.0
