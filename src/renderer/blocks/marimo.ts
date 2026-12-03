import * as path from "node:path";
import type { BuildOptions, MarimoBlock } from "../../types.js";
import {
	coordinateMarimoFileCells,
	extractMarimoCells,
	renderMarimoCellsHtml,
} from "../markdown/marimo.js";
import { resolveContent } from "../utils.js";

export function renderMarimo(
	block: MarimoBlock,
	idx: number,
	options: BuildOptions,
): { html: string } {
	const rawPython = resolveContent(block.src, options, "text");
	const extracted = extractMarimoCells(rawPython);
	const coordinated = coordinateMarimoFileCells(
		extracted,
		options,
		block.isolated,
	);
	const title = block.label || block.caption;

	return {
		html: renderMarimoCellsHtml(coordinated.cells, {
			title,
			sourceName: path.basename(block.src),
			isolated: coordinated.isolated,
			unified: !coordinated.isolated,
			lazy: coordinated.lazy,
			height: block.height,
			frameId: `marimo-${idx}`,
			showCode: block.code,
			openCode: block.open,
			sourceCodeForDisplay: rawPython,
		}),
	};
}
