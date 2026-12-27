# mr-md simulation runtime and UI contract

Use this reference for current mr-md simulation authoring. If working in a
different mr-md version, inspect that version's implementation before relying
on details that may have changed.

## Data flow

```text
sibling .config.json
        |
        v
Markdown parser or builder
        |
        +--> generated host controls (tunables, presets, actions)
        +--> generated host controls & telemetry inspector
        |
        v
sandboxed iframe --> window.__simProps
        ^                    |
        |                    v
        +---- bk:props / bk:action
        |                    +--> window.bkTelemetry({ key: val })
        +---- bk:set-props / bk:props
```

The host owns controls and telemetry presentation. The iframe owns simulation state and drawing.

## Embedding and configuration

A standalone Markdown image whose source ends in `.js` or `.ts` becomes a
simulation block:

```markdown
![Meaningful description](./sims/example.js)
```

The optional sibling config uses the simulation basename:

```text
example.js
example.config.json
```

Supported config fields correspond to `SimulationConfig`:

```json
{
  "type": "block",
  "props": {},
  "tunables": {},
  "advancedControls": [],
  "actions": {},
  "presets": {},
  "telemetry": {},
  "height": 420,
  "label": "Interactive Lab",
  "caption": "Instructions for the learner.",
  "controls": "interactive",
  "accent": "blue",
  "dependencies": []
}
```

Generated host controls appear in Settings. Use `group` to label related
parameters. Each tunable needs a matching typed default in `props`. Values
must match the configured numeric bounds or choice options. Labels are plain
text and can use Unicode notation from the lesson. Control types include
- `range`: numeric slider (`min`, `max`, `step`, optional `unit?: string`);
- `number`: numeric input field (`min`, `max`, `step`, optional `unit?: string`);
- `text`: single-line string input;
- `boolean`: toggle switch;
- `segmented`: inline segmented choices (`options: Array<{ label: string, value: string | number | boolean }>`);
- `select`: compact dropdown picker (`options: Array<{ label: string, value: string | number | boolean }>`).

Organize primary vs secondary controls with `advancedControls`:
- **Preferred authoring syntax**: top-level `advancedControls?: string[]` lists tunable keys to place under the native `<details>`/`<summary>` "More controls" disclosure (closed by default).
- **Default visibility**: all unlisted controls remain primary and visible by default alongside presets and actions.
- **Precedence**: `control.advanced ?? advancedControls.includes(key)`. Setting `advanced: false` on an individual control explicitly overrides the list to keep it visible; `advanced: true` works standalone for backwards compatibility.
- **Learning-goal selection guidance**: select visible controls deliberately based on what teaches the core learning objective. Keep parameters central to prediction and manipulation visible as primary; place auxiliary overlays, fine-tuning constants, and environment setups in `advancedControls`. Do not automatically hide controls by count or type, or infer importance from variable names.
- **Closed state lifecycle**: controls inside the closed disclosure are fully mounted in the DOM; they initialize on page load, update synchronously when presets change, and preserve their values in `window.__simProps`.

Top-level configuration options:
- `actions?: Record<string, { label: string }>`: push-button actions rendered inline with primary controls. Outlined restrained buttons dispatch `bk:action` events to the iframe (`event.detail.action`). Useful for repeatable impulses, triggers, or resets.
- `presets?: Record<string, { label: string, props: Record<string, string | number | boolean> }>`: named parameter bundles rendered as a labeled native select with an initial neutral "Choose preset". Selecting a preset updates active controls (including hidden advanced controls) and applies properties via `bk:props`. Manual adjustments clear the preset selection.

The host supplies Pause / Resume and Reset for expanded block simulations. Steps retain their existing playback and trial-reset controls. Do not duplicate these controls inside the iframe.

Use [measurements.md](measurements.md) for live stats, graphs, scene guides,
and notification rules. Use [saved-moments.md](saved-moments.md) for exact state
capture and restoration.

For block/steps, these generated controls are the non-spatial input UI. Keep form fields,
toggles, selects, ordinary action buttons, and control panels out of the iframe.
When possible, reshape a task into declarative props—for example,
comma-separated text for a collection—then use the canvas to show the result.
If the required interaction cannot be represented, propose a host-control
extension instead of implementing a parallel form system in the frame.

`controls: "observe"` hides generated controls on a block. A block without
settings or measurements expands without an empty inspector and still has host
playback and Reset. Accent values supported by the
block type are `neutral`, `blue`, `teal`, `amber`, `rose`, and `violet`.

External script dependencies can be listed as URLs in `dependencies`. They are
loaded before the simulation script. Add a dependency only when it materially
reduces complexity, and consider offline behavior and third-party trust.

## Globals available inside the iframe

### `window.__simProps`

Contains the initial props before the simulation script executes:

```js
let speed = Number(window.__simProps?.speed ?? 1);
```

Host control changes replace or merge values and dispatch `bk:props`:

```js
window.addEventListener("bk:props", (event) => {
  speed = Number(event.detail.speed ?? speed);
});
```

Treat values defensively. Keep the previous valid value when an update is
missing or invalid.

### `bk:action` window event

Dispatched when the learner clicks an action button defined in `actions`:

```js
window.addEventListener("bk:action", (event) => {
  if (event.detail.action === "impulse") {
    applyVelocityKick();
  }
});
```
### `window.bkTelemetry(data)`

Publishes live computed measurements from the simulation to the host:

```js
window.bkTelemetry({
  status: "Elliptical Orbit",
  eccentricity: e,
  speed: v
});
```

Updates are safely coalesced via `requestAnimationFrame` on the host side to
prevent layout thrashing during 60 FPS animation loops. Quantities not yet
published or undefined/null are displayed explicitly as `—` rather than fake
zeros in the lab's Measurements inspector.

### `window.bkSetup(draw, options?)`

Use this form for new block and step simulations. It fixes logical dimensions at
800 × 450; optionally pass `{ width, height }` for another fixed coordinate
space. `bkCanvasPoint` maps input into that space. Keep physics in model units,
separate from canvas and viewport dimensions, and check model state on resize.

### Canvas framing and animation

Both `bkSetup(draw, options?)` and `bkSetup(width, height, draw, options?)`
use fixed logical dimensions by default. The host scales the canvas uniformly
to fit; it starts and pauses drawing with the workspace lifecycle. Do not start
another animation loop.

Use `{ framing: "responsive" }` only when the scene intentionally adapts to
viewport dimensions. The callback width or height can then change on resize.
Keep physical state and force calculations in model units in every framing mode.
Use `bkCanvasPoint` for input and verify state across resize and expansion.

Default bleed framing fills the viewport, centers the fixed logical scene, and
provides viewport bounds in the fourth callback argument. Draw backgrounds with
`ctx.fillRect(frame.originX, frame.originY, frame.viewportWidth, frame.viewportHeight)`.
Use explicit contain framing only when letterboxing is desired.

### `window.bkCanvasPoint(event, canvas)`

Maps a pointer event into the logical coordinates requested by `bkSetup`:

```js
const point = window.bkCanvasPoint(event, event.currentTarget);
```

Use it instead of calculating device-pixel-ratio or CSS transforms again.

### `window.bkFitCanvas(canvas, width, height, options)`

Fits a custom canvas and configures its bitmap. Most 2D simulations should use
`bkSetup`; call `bkFitCanvas` directly only for a custom rendering path such as
WebGL.

### `window.bkSetupWorld(loopFn)`

Bootstraps a 2D world configured with `type: "world"`.
Provides an infinite spatial canvas, automatic high-DPI scaling, and camera
management:

```js
window.bkSetupWorld(function(ctx, world) {
  // world: { width, height, camera: { x, y, zoom }, isWorld: boolean, props }
  // Center of world (0, 0) is automatically placed at viewport center.
  // Panning (drag), zooming (wheel), and flying (WASD) are applied automatically.
});
```

### `window.bkWorld`

When inside an explorable World simulation, `window.bkWorld` provides camera
telemetry and coordinate transformation functions:

- `camera`: `{ x: number, y: number, zoom: number }`
- `toWorld(clientX, clientY)`: converts screen coordinates to world units
- `toScreen(worldX, worldY)`: converts world coordinates to screen pixels
- `resetCamera()`: restores camera to origin and 1.0x zoom
- `setCamera(x, y, zoom)`: programmatically moves the world camera
- `active`: boolean indicating whether the reader is in full-screen immersion

### Theme helpers

`bkColor(name)` returns a synchronized theme color. Current names are:

```text
bg, paper, line, line-strong, text, text-light, accent, accent-soft
```

`bkThemeMode()` returns `light` or `dark`. `bkUi()` returns `standard`, `neo`,
or `playful`.

The runtime dispatches `bk:theme-changed` after a host update. `bkSetup`
automatically redraws a paused canvas after this event. A custom renderer must
handle the event itself.

The synchronized host state has three appearance dimensions:

- theme: `light` or `dark`;
- palette: `ink`, `field`, `ember`, `elixir`, `trunk`, or `lava`; and
- UI: `standard`, `neo`, or `playful`.

Palette selection is intentionally consumed through semantic `bkColor()` tokens
rather than palette-name branches. This lets a new or adjusted palette flow
into simulations without rewriting them.

Do not cache `bkUi()` or `bkColor()` results during initialization. Read them
while drawing so a live host appearance change updates the simulation. `bkUi()`
is not just a choice of corner radius: use it to select a coherent set of
geometry, stroke, shadow, typography, decoration, and non-semantic motion
traits. See `ui-language.md`.

## Interaction lifecycle

The simulation iframe uses `sandbox="allow-scripts"`. It does not receive
same-origin access to the host page.

The host sends `bk:play` and `bk:pause` as the simulation activates and
deactivates. A renderer with its own loop must check that lifecycle, reset its
frame clock on resume, and clamp long deltas. Check `event.source === window.parent`
when reading host messages. Use the iframe bridge for actions and data.

Phones show Open on desktop for block simulations, steps, and worlds. Their
iframes are deferred and blocked by the shared device policy. The policy matches
widths up to 767px or heights up to 500px with a coarse pointer. Expanded tablet
labs fit the viewport and authored scene ratio. Allow for inspector content
below the scene in portrait and beside it in landscape. Verify touch targets,
rotation, focus, and drag cancellation. A switch to the phone layout closes an
open lab and unmounts its frame.

## Source-of-truth implementation

Inside the mr-md repository:

| Concern | File |
| --- | --- |
| Simulation type and config fields | `src/types.ts` |
| Config merge behavior | `src/builder/utils.ts` |
| Builder entry points | `src/builder/LessonBlocks.ts` |
| Markdown image detection | `src/parser/mdx.ts` |
| Host block and iframe creation | `packages/simulations/src/renderer/simulation.ts` |
| World block creation & portal | `packages/simulations/src/renderer/world.ts` |
| Injected canvas/runtime API | `packages/simulations/src/renderer/iframe.ts`, `canvas-framing.ts`, `simulation-runtime.ts` in the same directory |
| Companion schema and cross-field validation | `packages/simulations/src/simulation-config.ts` |
| Expanded lab and device policy | `packages/simulations/src/client/workspace.ts`, `src/client/device.ts` |
| Generated controls | `packages/simulations/src/renderer/controls.ts` |
| Control-to-prop messages | `packages/simulations/src/client/simulation.ts` |
| World portal expansion controller | `packages/simulations/src/client/world.ts` |
| Activation and pause behavior | `src/client/interactive.ts` |
| Synchronized token names | `src/client/theme.ts` |

Useful examples:

- `mr-markdown-documentation/sims/cosmos.world.js`
- `mr-markdown-documentation/sims/cosmos.world.config.json`
- `mr-markdown-documentation/sims/pathfinder.js`
- `mr-markdown-documentation/sims/pathfinder.config.json`
- `mr-markdown-documentation/sims/qcd.js`
- `mr-markdown-documentation/sims/qcd.config.json`

Read both the script and config for a relevant example before implementing.
Notice that generated controls stay in the host while the iframe remains a
visual scene. Use `visual-quality.md` for containment, contrast, and screenshot
acceptance gates.


## Presentation-specific contracts

Read [steps.md](steps.md) for guided-step schema, completion, reset, and narration.
Read [worlds.md](worlds.md) for portals, camera transforms, custom WebGL rendering,
and world lifecycle. The fixed-canvas signature of `bkFitCanvas` above does not
apply to worlds: their helper is `bkFitCanvas(canvas)` and fits the viewport.
World rendering does not generate the standard tunable control panel; do not
assume a field present in a shared type guarantees visible controls.

Action buttons accept an optional `color`: `accent` (default), `neutral`, `red`, `green`, or `amber`. For example, `"impulse": { "label": "Apply impulse", "color": "green" }`. Use color to reinforce the action’s meaning and keep the label explicit. Use a `select` for longer choices that would crowd a segmented control.


## Preview and model lifecycle

Regular blocks are still inline previews with a native Click to expand button.
The inspector is visible only in the expanded modal workspace. A block preview
uses 16:9 by default, or the companion config's `height` in pixels when authored.
The built-in renderer supports `open: "workspace"` or omission. Keep the scene
focused on the experiment. The host owns the title, caption, and controls.
Close, Escape, and browser Back should return to the lesson with scroll and
focus restored. Space toggles play and pause, and R resets the trial. Steps
also use arrow keys for step navigation. Preserve editable inputs and any
scene-specific keyboard bindings when wiring those shortcuts.

Prefer `window.defineSimulation({ props: defaults })` for new scripts, or import
`defineSimulation` from `@mr-md/simulations/simulation` in TypeScript. The returned runtime has
readonly `props` and `isPlaying`, `onPropsChange`, `onReset`, `onPlaybackChange`,
`publishTelemetry`, `deltaTime`, and `dispose`. Subscriptions return unsubscribe
functions. Read `sim.props` initially; change subscriptions handle later updates.

Call `sim.deltaTime()` once per draw. It returns zero while paused, starts at
zero after resume, and caps delays at 0.1 seconds. Never advance physics or append
trace history merely because the host requested a paused redraw.

Host Reset restores configured props and clears measurements. Register
`sim.onReset` to restore model state in place. Without a reset handler, block
iframes reload as the compatibility fallback. Restore elapsed time, positions,
velocities, drag state, histories, and completion guards. Closing preserves values
and pauses the frame; reopening respects explicit Pause.

Builds validate config JSON against the shared Zod contract and cross-field
rules. Use the packaged `@mr-md/simulations/simulation.schema.json` for editor completion.
Errors identify the source config and invalid field; do not suppress these errors.
