// src/components/Preflight.ts
import { BaseComponent } from "../core/BaseComponent.ts";
import type { PipelineComponent } from "../core/PipelineComponent.ts";
import type { InputMap, OutputMap, Result } from "../core/types.ts";

/**
 * @name Preflight
 * @class
 * @extends BaseComponent
 * @description
 * First pipeline step. Checks the cheap, obvious preconditions — the input
 * directory, the output directory, and the pattern file — so a typo aborts
 * immediately instead of after every workbook has been read.
 *
 * Nomencraft never creates directories: an output directory must already
 * exist before `--copy` or `--move` can write into it.
 */
export class Preflight extends BaseComponent
	implements PipelineComponent<InputMap, OutputMap> {
	constructor() {
		super("Preflight");
	}

	override async process(
		input: InputMap,
	): Promise<Result<InputMap, OutputMap>> {
		this.started();

		try {
			const inputDir = input.get("inputDir");
			const outputDir = input.get("outputDir");
			const patternPaths = input.get("patternPaths");

			if (typeof inputDir !== "string") {
				throw new Error("Missing or invalid 'inputDir'");
			}
			if (typeof outputDir !== "string") {
				throw new Error("Missing or invalid 'outputDir'");
			}
			if (
				!Array.isArray(patternPaths) || patternPaths.length === 0 ||
				patternPaths.some((path) => typeof path !== "string")
			) {
				throw new Error(
					"Missing or invalid 'patternPaths' (must be string[])",
				);
			}

			await this.requireDirectory(inputDir, "Input directory");
			await this.requireDirectory(
				outputDir,
				"Output directory",
				" (create it first; Nomencraft does not create folders)",
			);
			for (const patternPath of patternPaths as string[]) {
				await this.requireFile(patternPath, "Pattern file");
			}

			this.finished();
			return { success: true, value: input };
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			this.emitError({ failed: this.name, error: message });
			return { success: false, input, error: message };
		}
	}

	private async requireDirectory(
		path: string,
		label: string,
		hint = "",
	): Promise<void> {
		let info: Deno.FileInfo;
		try {
			info = await Deno.stat(path);
		} catch {
			throw new Error(`${label} does not exist: ${path}${hint}`);
		}
		if (!info.isDirectory) {
			throw new Error(`${label} is not a directory: ${path}`);
		}
	}

	private async requireFile(path: string, label: string): Promise<void> {
		let info: Deno.FileInfo;
		try {
			info = await Deno.stat(path);
		} catch {
			throw new Error(`${label} does not exist: ${path}`);
		}
		if (!info.isFile) {
			throw new Error(`${label} is not a file: ${path}`);
		}
	}
}
