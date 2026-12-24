import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { $ } from "bun";

delete process.env.INIT_CWD;
delete process.env.npm_config_local_prefix;

async function waitForServer(
  url: string,
  timeout = 10000,
  ready: (response: Response) => boolean | Promise<boolean> = () => true,
) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const res = await fetch(url);
      if (await ready(res)) return res;
    } catch { /* The server may still be coming up. */ }
    await Bun.sleep(100);
  }
  throw new Error(`Server at ${url} did not return the expected response within ${timeout}ms`);
}

describe("CLI Deep Tests", () => {
  let tempDir: string;
  const CLI_PATH = join(import.meta.dir, "..", "dist", "cli.js");

  beforeEach(async () => {
    tempDir = join(tmpdir(), `mr-md-cli-test-${Math.random().toString(36).substring(7)}`);
    await mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  describe("generate command", () => {
    test("Should generate a new markdown file with correct frontmatter and name", async () => {
      const result = await $`bun run ${CLI_PATH} generate "test-lesson"`.cwd(tempDir).quiet();
      expect(result.exitCode).toBe(0);
      
      const filePath = join(tempDir, "01-test-lesson.md");
      expect(existsSync(filePath)).toBe(true);
      
      const content = await readFile(filePath, "utf-8");
      expect(content).not.toContain("index:");
      const config = JSON.parse(await readFile(join(tempDir, "mrmd.config.json"), "utf-8"));
      expect(config.content.lessons).toEqual(["01-test-lesson.md"]);
      expect(content).toContain("# test-lesson");

      const buildResult = await $`bun run ${CLI_PATH} build 01-test-lesson.md`.cwd(tempDir).quiet();
      expect(buildResult.exitCode).toBe(0);
      expect(existsSync(join(tempDir, "out", "01-test-lesson.html"))).toBe(true);
    });

    test("Should append subsequent lessons to configuration order", async () => {
      await $`bun run ${CLI_PATH} generate "first"`.cwd(tempDir).quiet();
      await $`bun run ${CLI_PATH} generate "second"`.cwd(tempDir).quiet();
      
      const content = await readFile(join(tempDir, "02-second.md"), "utf-8");
      expect(content).not.toContain("index:");
      const config = JSON.parse(await readFile(join(tempDir, "mrmd.config.json"), "utf-8"));
      expect(config.content.lessons).toEqual(["01-first.md", "02-second.md"]);
    });
  });

  describe("build command", () => {
    test("Should successfully build a single file", async () => {
      const filePath = join(tempDir, "01-test.md");
      await writeFile(filePath, "---\ntitle: Test\n---\n# Hello\nSome block text");
      
      const result = await $`bun run ${CLI_PATH} build 01-test.md`.cwd(tempDir).quiet();
      expect(result.exitCode).toBe(0);
      
      const outPath = join(tempDir, "out", "01-test.html");
      expect(existsSync(outPath)).toBe(true);
    });

    test("Should fail gracefully with invalid targets", async () => {
      const result = await $`bun run ${CLI_PATH} build non-existent.md`.cwd(tempDir).quiet().nothrow();
      expect(result.exitCode).not.toBe(0);
      const output = result.stdout.toString() + result.stderr.toString();
      expect(output).toContain("not found");
    });
  });

  describe("dev command", () => {
    test("Should fall back to a different port if port 3080 is occupied", async () => {
      await writeFile(join(tempDir, "chapter.md"), "---\nindex: 1\n---\ntest");
      const dummyServer = Bun.serve({
        port: 3080,
        hostname: "127.0.0.1",
        fetch() { return new Response("dummy"); }
      });

      const devProc = Bun.spawn(["bun", "run", CLI_PATH, "dev", "."], {
        cwd: tempDir,
        env: { ...process.env, PORT: "3080" }
      });

      try {
        const res = await waitForServer("http://localhost:3081");
        expect(res).toBeTruthy();
      } finally {
        devProc.kill();
        dummyServer.stop();
      }
    }, 15000);

    test("Should prevent directory traversal attacks (400)", async () => {
      await writeFile(join(tempDir, "chapter.md"), "---\nindex: 1\n---\ntest");
      await mkdir(join(tempDir, "out"), { recursive: true });
      await writeFile(join(tempDir, "out", "index.html"), "<h1>Hello</h1>");
      await writeFile(join(tempDir, "secret.txt"), "shhh");

      const devProc = Bun.spawn(["bun", "run", CLI_PATH, "dev", "."], {
        cwd: tempDir,
        env: { ...process.env, PORT: "4000" }
      });

      try {
        const _ = await waitForServer("http://localhost:4000"); // wait for boot
        const res = await fetch("http://localhost:4000/..%2fsecret.txt");
        expect(res.status).toBe(400);
      } finally {
        devProc.kill();
      }
    }, 15000);

    test("Should return 404 for missing files", async () => {
      await writeFile(join(tempDir, "chapter.md"), "---\nindex: 1\n---\ntest");
      await mkdir(join(tempDir, "out"), { recursive: true });
      
      const devProc = Bun.spawn(["bun", "run", CLI_PATH, "dev", "."], {
        cwd: tempDir,
        env: { ...process.env, PORT: "4005" }
      });

      try {
        const _ = await waitForServer("http://localhost:4005"); // wait for boot
        const res = await fetch("http://localhost:4005/non-existent-file.css");
        expect(res.status).toBe(404);
      } finally {
        devProc.kill();
      }
    }, 15000);

    test("Should keep the HTML filename stable when heading changes in single-file dev mode", async () => {
      const filePath = join(tempDir, "lesson.md");
      await writeFile(filePath, "# Old Heading\n\nContent");
      
      const devProc = Bun.spawn(["bun", "run", CLI_PATH, "dev", "lesson.md"], {
        cwd: tempDir,
        env: { ...process.env, PORT: "4010" }
      });

      try {
        await waitForServer("http://localhost:4010");
        expect(existsSync(join(tempDir, "out", "lesson.html"))).toBe(true);
        const oldHtml = await Bun.file(join(tempDir, "out", "lesson.html")).text();
        expect(oldHtml).toContain("Old Heading");

        await writeFile(filePath, "# New Heading\n\nContent");
        await waitForServer("http://localhost:4010/lesson.html", 10000, async (response) =>
          response.ok && (await response.text()).includes("New Heading"),
        );
        expect(existsSync(join(tempDir, "out", "lesson.html"))).toBe(true);

        // Verify root and index.html redirect in single file mode
        const rootRes = await fetch("http://localhost:4010/", { redirect: "manual" });
        expect(rootRes.status).toBe(302);
        expect(rootRes.headers.get("Location")).toBe("/lesson.html");

        const indexRes = await fetch("http://localhost:4010/index.html", { redirect: "manual" });
        expect(indexRes.status).toBe(302);
        expect(indexRes.headers.get("Location")).toBe("/lesson.html");
      } finally {
        devProc.kill();
      }
    }, 25000);

    test("Should filter static asset logs in dev mode and log on 404", async () => {
      await writeFile(join(tempDir, "chapter.md"), "---\nindex: 1\n---\ntest");
      await mkdir(join(tempDir, "out"), { recursive: true });
      await writeFile(join(tempDir, "out", "style.css"), "body { color: red; }");

      let logs = "";
      const devProc = Bun.spawn(["bun", "run", CLI_PATH, "dev", "."], {
        cwd: tempDir,
        env: { ...process.env, PORT: "4020" },
        stdout: "pipe",
        stderr: "pipe",
      });

      const readStream = async (stream: ReadableStream<Uint8Array>) => {
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            logs += decoder.decode(value);
          }
        } catch {}
      };
      readStream(devProc.stdout);
      readStream(devProc.stderr);

      try {
        await waitForServer("http://localhost:4020");
        const cssRes = await fetch("http://localhost:4020/style.css");
        expect(cssRes.status).toBe(200);

        const missingRes = await fetch("http://localhost:4020/missing.svg");
        expect(missingRes.status).toBe(404);

        // Wait for the HTTP log to appear in stdout
        const start = Date.now();
        // biome-ignore lint/suspicious/noControlCharactersInRegex: needed to strip ANSI escape codes for test assertion
        const stripAnsi = (str: string) => str.replace(/\x1b\[[0-9;]*m/g, "");
        while (Date.now() - start < 3000) {
          if (stripAnsi(logs).includes("GET /missing.svg")) break;
          await new Promise((r) => setTimeout(r, 100));
        }

        const cleanLogs = stripAnsi(logs);
        expect(cleanLogs).not.toContain("GET /style.css");
        expect(cleanLogs).toContain("GET /missing.svg");
      } finally {
        devProc.kill();
      }
    }, 20000);

    test("Should support detached mode (-d) and stop command", async () => {
      await writeFile(join(tempDir, "chapter.md"), "---\nindex: 1\n---\ntest");

      const devResult = await $`bun run ${CLI_PATH} dev . -d`.cwd(tempDir).env({ ...process.env, PORT: "4030" });
      expect(devResult.exitCode).toBe(0);

      const pidFile = join(tempDir, "out", ".dev.pid");
      const logFile = join(tempDir, "out", "dev.log");

      expect(existsSync(pidFile)).toBe(true);
      expect(existsSync(logFile)).toBe(true);

      const pidData = JSON.parse(await readFile(pidFile, "utf-8"));
      expect(pidData.pid).toBeGreaterThan(0);

      const res = await waitForServer("http://localhost:4030");
      expect(res.status).toBe(200);

      const dupResult = await $`bun run ${CLI_PATH} dev . -d`.cwd(tempDir).env({ ...process.env, PORT: "4030" });
      expect(dupResult.exitCode).toBe(0);
      expect(dupResult.stdout.toString() + dupResult.stderr.toString()).toContain("already running in background");

      const stopResult = await $`bun run ${CLI_PATH} stop .`.cwd(tempDir);
      expect(stopResult.exitCode).toBe(0);
      expect(existsSync(pidFile)).toBe(false);
    }, 20000);
  });
});


