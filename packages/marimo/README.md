# @mr-md/marimo

Reactive Python islands and interactive Marimo notebooks powered by WebAssembly (Pyodide) for [mr-md](https://www.npmjs.com/package/mr-md).

## Install

```bash
bun add mr-md @mr-md/marimo
# or
npm install mr-md @mr-md/marimo
```

## Configure

Add `@mr-md/marimo` to `extensions` in `mrmd.config.json`:

```json
{
  "extensions": ["@mr-md/marimo"]
}
```

Or point to a self-hosted `@marimo-team/islands` mirror:

```json
{
  "extensions": [
    [
      "@mr-md/marimo",
      {
        "assetBase": "https://cdn.example.com/marimo-islands"
      }
    ]
  ]
}
```

## Authoring

- **Inline reactive Python fences:**
  ````markdown
  ```python marimo code open
  import marimo as mo
  slider = mo.ui.slider(1, 10, value=5)
  slider
  ```
  ````
- **External `.py` scripts and Marimo notebooks:**
  ```markdown
  ![Interactive wave](./wave.py)
  ```
  or using the extension block syntax:
  ```markdown
  <marimo src="./wave.py" code open height="360" />
  ```
