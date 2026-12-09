// src/components/ActuateFiles.ts
import { basename, join } from "@std/path";
import { BaseComponent } from "../core/BaseComponent.ts";
import type { PipelineComponent } from "../core/PipelineComponent.ts";
import type {
	ControllerMode,
	FilePair,
	InputMap,
	NamedFile,
	OutputMap,
	Result,
} from "../core/types.ts";
import { FileService } from "../services/FileService.ts";

/**
 * @name ActuateFiles
 * @description
 * Final step of the pipeline. Reattaches full paths to NamedFile entries
 * and invokes FileService to perform real filesystem operations.
 *
 * This is the ONLY impure component in the pipeline.
 */
export class ActuateFiles extends BaseComponent
	implements PipelineComponent<InputMap, OutputMap> {
	constructor(private mode: ControllerMode) {
		super("ActuateFiles");
	}

	override async process(
		input: InputMap,
	): Promise<Result<InputMap, OutputMap>> {
		this.started();

		try {
			const namedFiles = input.get("namedFiles") as
				| NamedFile[]
				| undefined;
			const filePairs = input.get("filePairs") as FilePair[] | undefined;
			const inputDir = input.get("inputDir") as string | undefined;
			const outputDir = input.get("outputDir") as string | undefined;

			// Validate inputs
			if (!Array.isArray(namedFiles)) {
				this.failed("Missing or invalid 'namedFiles' in blackboard");
			}
			if (!Array.isArray(filePairs)) {
				this.failed("Missing or invalid 'filePairs' in blackboard");
			}
			if (filePairs.length !== namedFiles.length) {
				this.failed(
					`Invariant broken: filePairs (${filePairs.length}) and namedFiles (${namedFiles.length}) must match 1:1`,
				);
			}
			if (typeof inputDir !== "string") {
				this.failed("Missing or invalid 'inputDir'");
			}
			if (typeof outputDir !== "string") {
				this.failed("Missing or invalid 'outputDir'");
			}

			// Unknown (X) rows are a debugging aid. They stay in the input
			// directory, so a missing pattern never buries real reports in the
			// output and never consumes an output name.
			const skippedUnknown = namedFiles.filter((nf) =>
				nf.typeCode === "X"
			);
			if (skippedUnknown.length > 0) {
				for (const nf of skippedUnknown) {
					this.emitDebug(
						`SKIP Unknown (X) ${nf.newExcelName}${
							nf.newPdfName ? ` + ${nf.newPdfName}` : ""
						} stays in ${inputDir}`,
					);
				}
				this.emitWarning(
					`${skippedUnknown.length} Unknown (X) file pair(s) stay in the input directory: not copied or moved`,
				);
			}

			// Reattach full paths to NamedFile entries
			const filesWithPaths = namedFiles
				.map((nf, i) => ({ nf, pair: filePairs[i] }))
				.filter(({ nf }) => nf.typeCode !== "X")
				.map(({ nf, pair }) => {
					return {
						...nf,
						excelSource: join(inputDir, pair.excelName),
						excelDest: join(outputDir, nf.newExcelName),
						...(pair.pdfName && nf.newPdfName
							? {
								pdfSource: join(inputDir, pair.pdfName),
								pdfDest: join(outputDir, nf.newPdfName),
							}
							: {}),
					};
				});

			const files = filesWithPaths as Array<
				{
					excelSource: string;
					excelDest: string;
					pdfSource?: string;
					pdfDest?: string;
				}
			>;

			// A destination name may only be claimed once, or the operation
			// would silently overwrite an earlier file.
			const claimed = new Map<string, string>();
			const collisions: string[] = [];
			for (const f of files) {
				const ops: Array<[string, string]> = [[
					f.excelSource,
					f.excelDest,
				]];
				if (f.pdfSource && f.pdfDest) {
					ops.push([f.pdfSource, f.pdfDest]);
				}
				for (const [src, dest] of ops) {
					const key = dest.toLowerCase();
					const previous = claimed.get(key);
					if (previous) {
						collisions.push(
							`${basename(dest)} <- ${basename(previous)} and ${
								basename(src)
							}`,
						);
					} else {
						claimed.set(key, src);
					}
				}
			}
			if (collisions.length > 0) {
				this.failed(
					`Destination name collisions (${collisions.length}): ${
						collisions.slice(0, 5).join("; ")
					}`,
				);
			}

			// Dry-run mode: do not touch filesystem
			if (this.mode === "dry-run") {
				for (const f of files) {
					this.emitDebug(
						`DRY-RUN ${basename(f.excelSource)} -> ${
							basename(f.excelDest)
						}`,
					);
					if (f.pdfSource && f.pdfDest) {
						this.emitDebug(
							`DRY-RUN ${basename(f.pdfSource)} -> ${
								basename(f.pdfDest)
							}`,
						);
					}
				}
				this.emitDebug(
					`Dry-run mode: ${filesWithPaths.length} file operations simulated, ${skippedUnknown.length} skipped as Unknown (X)`,
				);
				input.set("actuationPreview", filesWithPaths);
				this.finished();
				return { success: true, value: input };
			}

			// Nothing to move: leave the undo file from the last real run alone.
			if (filesWithPaths.length === 0) {
				this.emitDebug("No files to actuate; filesystem untouched");
				this.finished();
				return { success: true, value: input };
			}

			// Real mode: perform filesystem operations
			const svc = new FileService({
				action: this.mode,
				files: filesWithPaths,
			});

			const result = await svc.run();

			if (!result.success) {
				this.emitError({
					failed: this.name,
					error: result.error ?? "FileService failed",
				});
				return { success: false, input, error: result.error };
			}
			// Merge fsResults into the blackboard
			const fsResults = result.value?.get("fsResults");
			if (fsResults) {
				input.set("fsResults", fsResults);
			}

			// FileService wrote undo file — store the path
			if (svc.undoFilePath) {
				input.set("undoFileWritten", svc.undoFilePath);
			}

			this.finished();
			return { success: true, value: input };
		} catch (err) {
			this.emitError({
				failed: this.name,
				error: err instanceof Error ? err.message : String(err),
			});
			return { success: false, input, error: String(err) };
		}
	}
}
