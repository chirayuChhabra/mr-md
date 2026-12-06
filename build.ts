import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { $ } from "bun";
import { mrmdConfigJsonSchema } from "./src/config.ts";
import { pageCSS } from "./src/renderer/templates/assets.ts";
import { simulationConfigJsonSchema } from "./src/simulation-config.ts";

console.log("Building framework...");
if (existsSync("dist")) {
	rmSync("dist", { recursive: true, force: true });
}
mkdirSync("dist/client", { recursive: true });
mkdirSync("dist/styles", { recursive: true });

writeFileSync(
	"dist/simulation.schema.json",
	`${JSON.stringify(simulationConfigJsonSchema, null, 2)}\n`,
);
writeFileSync(
	"dist/config.schema.json",
	`${JSON.stringify(mrmdConfigJsonSchema, null, 2)}\n`,
);
writeFileSync("dist/styles/theme.css", pageCSS());
cpSync(
	"src/client/pixel-portal-frame.png",
	"dist/client/pixel-portal-frame.png",
);

const tscCmd = existsSync("./node_modules/.bin/tsc")
	? $`./node_modules/.bin/tsc -p tsconfig.build.json`
	: $`bunx tsc -p tsconfig.build.json`;

await Promise.all([
	tscCmd,
	Bun.build({
		entrypoints: ["./src/client/app.ts"],
		outdir: "./dist/client",
		naming: "[dir]/app.bundle.[ext]",
		minify: true,
	}),
	Bun.build({
		entrypoints: ["./src/client/cm-editor-entry.ts"],
		outdir: "./dist/client",
		naming: "[dir]/cm-editor.bundle.[ext]",
		format: "iife",
		minify: true,
	}),
]);

console.log("Build complete.");
