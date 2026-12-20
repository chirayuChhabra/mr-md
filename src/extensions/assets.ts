import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ExtensionRegistry } from "./registry.js";
import type { ExtensionAsset } from "./types.js";

function sanitizeExtId(name: string): string {
	return (
		name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "ext"
	);
}

export interface EmitExtensionAssetsOptions {
	standalone?: boolean;
}

/**
 * Copies extension stylesheets and bundles/copies extension clientEntry scripts
 * into `<outDir>/assets/ext/<ext-id>/`, returning the relative URLs to inject.
 * When `standalone` is true, also populates `inlineContent` for single-file HTML.
 */
export async function emitExtensionAssets(
	registry: ExtensionRegistry,
	outDir: string,
	options: EmitExtensionAssetsOptions = {},
): Promise<ExtensionAsset[]> {
	const assets: ExtensionAsset[] = [];
	const standalone = options.standalone === true;

	for (const { extension, baseDir } of registry.getLoaded()) {
		if (!baseDir) continue;
		const extId = sanitizeExtId(extension.name);
		const extOutDir = path.join(outDir, "assets", "ext", extId);

		if (extension.styles?.length) {
			if (!standalone) {
				mkdirSync(extOutDir, { recursive: true });
			}
			const usedStyleNames = new Set<string>();
			for (const styleRel of extension.styles) {
				const srcPath = path.resolve(baseDir, styleRel);
				if (!existsSync(srcPath)) {
					throw new Error(
						`Extension "${extension.name}" style not found: ${srcPath}`,
					);
				}
				const baseName = path.basename(srcPath);
				let fileName = baseName;
				let suffix = 1;
				while (usedStyleNames.has(fileName)) {
					fileName = `${suffix++}-${baseName}`;
				}
				usedStyleNames.add(fileName);
				if (!standalone) {
					copyFileSync(srcPath, path.join(extOutDir, fileName));
				}
				assets.push({
					kind: "style",
					href: `assets/ext/${extId}/${fileName}`,
					...(standalone
						? { inlineContent: readFileSync(srcPath, "utf8") }
						: {}),
				});
			}
		}

		if (extension.clientEntry) {
			const entrySrc = path.resolve(baseDir, extension.clientEntry);
			if (!existsSync(entrySrc)) {
				throw new Error(
					`Extension "${extension.name}" clientEntry not found: ${entrySrc}`,
				);
			}
			const isTypeScript = /\.(ts|tsx|mts)$/.test(entrySrc);
			const outName = path.basename(entrySrc).replace(/\.(ts|tsx|mts)$/, ".js");

			const bunRuntime = (
				globalThis as unknown as {
					Bun?: {
						build?: (opts: Record<string, unknown>) => Promise<{
							success: boolean;
							logs: Array<{ message: string }>;
							outputs?: Array<{ text: () => Promise<string> }>;
						}>;
					};
				}
			).Bun;

			let inlineContent: string | undefined;
			if (typeof bunRuntime?.build === "function") {
				if (!standalone) {
					mkdirSync(extOutDir, { recursive: true });
				}
				const result = await bunRuntime.build({
					entrypoints: [entrySrc],
					...(standalone ? {} : { outdir: extOutDir, naming: outName }),
					target: "browser",
					format: "esm",
					minify: process.env.NODE_ENV === "production",
				});
				if (!result.success) {
					const messages = result.logs.map((l) => l.message).join("\n");
					throw new Error(
						`Failed to bundle clientEntry for extension "${extension.name}":\n${messages}`,
					);
				}
				if (standalone) {
					const firstOutput = result.outputs?.[0];
					if (!firstOutput) {
						throw new Error(
							`Failed to inline clientEntry for extension "${extension.name}": empty build output`,
						);
					}
					inlineContent = await firstOutput.text();
				}
			} else if (isTypeScript) {
				throw new Error(
					`Bundling TypeScript clientEntry ("${entrySrc}") for extension "${extension.name}" requires Bun runtime.`,
				);
			} else if (standalone) {
				inlineContent = readFileSync(entrySrc, "utf8");
			} else {
				mkdirSync(extOutDir, { recursive: true });
				copyFileSync(entrySrc, path.join(extOutDir, outName));
			}

			assets.push({
				kind: "script",
				href: `assets/ext/${extId}/${outName}`,
				...(inlineContent !== undefined ? { inlineContent } : {}),
			});
		}
	}

	return assets;
}
