# @mr-md/simulations

Interactive simulations, guided steps, explorable worlds, telemetry, measurement timelines, and graphs for [mr-md](https://www.npmjs.com/package/mr-md).

## Install

```bash
bun add mr-md @mr-md/simulations
# or
npm install mr-md @mr-md/simulations
```

## Configure

Add `@mr-md/simulations` to `extensions` in `mrmd.config.json`:

```json
{
  "extensions": ["@mr-md/simulations"]
}
```

## Authoring

- **External `.ts` / `.js` simulations** (auto-detected from sibling `.config.json` `type`: `"block"`, `"steps"`, or `"world"`):
  ```markdown
  ![Pendulum](./pendulum.ts)
  ```
- **Directive blocks**:
  ```markdown
  <simulation src="./pendulum.ts" height="420" label="Pendulum" />
  <steps src="./lab.ts" label="Guided Lab" />
  <world src="./orbit.ts" portal="wormhole" label="Orbital World" />
  <animation src="./wave.js" loop="true" />
  ```

## Exports

- `@mr-md/simulations`: `simulationsExtension` (named and default export), renderers (`renderSimulation`, `renderSteps`, `renderWorld`, `renderAnimation`, `iframeDoc`, `stepsIframeDoc`), config validation, and types.
- `@mr-md/simulations/simulation`: browser runtime helper (`defineSimulation`).
- `@mr-md/simulations/simulation.schema.json`: JSON Schema for `.config.json` files.
- `@mr-md/simulations/client`: bundled client entry.
- `@mr-md/simulations/styles.css`: combined stylesheet.
