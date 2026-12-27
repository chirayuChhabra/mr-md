import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { $ } from "bun";
import { simulationConfigJsonSchema } from "./src/simulation-config.ts";

if (existsSync("dist")) {
	rmSync("dist", { recursive: true, force: true });
}
mkdirSync("dist/styles", { recursive: true });

await $`bunx tsc`;

const stylesDir = "src/styles";
const cssFiles = readdirSync(stylesDir)
	.filter((file) => file.endsWith(".css"))
	.sort();
const combinedCss = cssFiles
	.map((file) => readFileSync(path.join(stylesDir, file), "utf8"))
	.join("\n\n");
writeFileSync("dist/styles/simulations.css", combinedCss, "utf8");

cpSync("src/assets/pixel-portal-frame.png", "dist/pixel-portal-frame.png");

writeFileSync(
	"dist/simulation.schema.json",
	`${JSON.stringify(simulationConfigJsonSchema, null, 2)}\n`,
	"utf8",
);

const bundleResult = await Bun.build({
	entrypoints: ["./src/client/entry.ts"],
	outdir: "./dist",
	naming: "client.bundle.[ext]",
	minify: true,
});
if (!bundleResult.success) {
	for (const log of bundleResult.logs) {
		console.error(log);
	}
	process.exit(1);
}

console.log("@mr-md/simulations build complete.");
