# @mr-md/code-runner

Interactive runnable code blocks and output-checked challenges for [mr-md](https://www.npmjs.com/package/mr-md).

JavaScript, TypeScript, and Python run in the browser. Compiled and other languages execute via a configurable HTTP `POST` endpoint (Wandbox preset, your own server, or any JSON execution API).

## Install

```bash
bun add mr-md @mr-md/code-runner
# or
npm install mr-md @mr-md/code-runner
```

## Configure

Add `@mr-md/code-runner` to `mrmd.config.json`:

### Browser only (JS, TS, Python)

```json
{
  "code": {
    "engine": "@mr-md/code-runner"
  }
}
```

### With Wandbox (C, C++, Rust, Go, Java, and more)

```json
{
  "code": {
    "engine": "@mr-md/code-runner",
    "settings": {
      "remote": "wandbox"
    }
  }
}
```

### With your own server

```json
{
  "code": {
    "engine": "@mr-md/code-runner",
    "settings": {
      "remote": "https://run.yoursite.com/execute"
    }
  }
}
```

Your endpoint receives `POST { "language", "code", "stdin" }` and returns `{ "stdout", "stderr", "exitCode" }`. Set `"web": false` to route JS, TS, and Python to your server as well.

### With any custom JSON API (e.g. Piston)

```json
{
  "code": {
    "engine": "@mr-md/code-runner",
    "settings": {
      "remote": {
        "url": "https://piston.yoursite.com/api/v2/execute",
        "body": {
          "language": "{{language}}",
          "version": "*",
          "files": [{ "content": "{{code}}" }],
          "stdin": "{{stdin}}"
        },
        "result": {
          "stdout": "run.stdout",
          "stderr": ["compile.stderr", "run.stderr"],
          "exitCode": "run.code"
        }
      }
    }
  }
}
```

Do not put API keys or auth tokens in `remote.headers` because runner config is embedded in built HTML. Route authenticated APIs through a server-side proxy.
