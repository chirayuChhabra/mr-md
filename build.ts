import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { $ } from "bun";
import { mrmdConfigJsonSchema } from "./src/config.ts";
import { pageCSS } from "./src/renderer/templates/assets.ts";

console.log("Building framework...");
if (existsSync("dist")) {
	rmSync("dist", { recursive: true, force: true });
}
mkdirSync("dist/client", { recursive: true });
mkdirSync("dist/styles", { recursive: true });

writeFileSync(
	"dist/config.schema.json",
	`${JSON.stringify(mrmdConfigJsonSchema, null, 2)}\n`,
);
writeFileSync("dist/styles/theme.css", pageCSS());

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
]);

console.log("Build complete.");
