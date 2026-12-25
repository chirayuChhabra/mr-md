import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { $ } from "bun";

if (existsSync("dist")) {
	rmSync("dist", { recursive: true, force: true });
}
mkdirSync("dist", { recursive: true });

await $`bunx tsc`;
cpSync("src/styles", "dist/styles", { recursive: true });

await Bun.build({
	entrypoints: ["./src/client/entry.ts"],
	outdir: "./dist",
	naming: "client.bundle.[ext]",
	minify: true,
});

console.log("@mr-md/code-runner build complete.");
