// src/components/ActuateFiles.ts
import { basename, join } from "@std/path";
import { exists } from "@std/fs";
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

/** One file to rename in the input folder for an Unknown (X) job. */
type InPlaceRename = {
	oldPath: string;
	newPath: string;
	label: string;
};

/**
 * @name ActuateFiles
 * @description
 * Final step of the pipeline. Reattaches full paths to NamedFile entries
 * and invokes FileService to perform real filesystem operations.
 *
 * Unknown (X) jobs (no match, or an ambiguous tie) are not copied or moved.
 * In a real run they are renamed in place in the input folder, so a real run
 * makes one naming decision for every job. If a rename fails, no X file is
 * left half-renamed and the error names the file.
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

			// Unknown (X) rows stay in the input directory: they are never copied
			// or moved to the output folder. In a real run they are renamed in
			// place, so the folder still shows which job they are.
			const unknownEntries = namedFiles
				.map((nf, i) => ({ nf, pair: filePairs[i] }))
				.filter(({ nf }) => nf.typeCode === "X");
			const unknownRenames: InPlaceRename[] = [];
			for (const { nf, pair } of unknownEntries) {
				unknownRenames.push({
					oldPath: join(inputDir, pair.excelName),
					newPath: join(inputDir, nf.newExcelName),
					label: "Excel",
				});
				if (pair.pdfName && nf.newPdfName) {
					unknownRenames.push({
						oldPath: join(inputDir, pair.pdfName),
						newPath: join(inputDir, nf.newPdfName),
						label: "PDF",
					});
				}
			}

			if (unknownEntries.length > 0) {
				this.emitWarning(
					`${unknownEntries.length} Unknown (X) file pair(s) stay in the input directory: not copied or moved, renamed in place only in a real run`,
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
			const claim = (src: string, dest: string) => {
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
			};
			for (const f of files) {
				claim(f.excelSource, f.excelDest);
				if (f.pdfSource && f.pdfDest) claim(f.pdfSource, f.pdfDest);
			}
			for (const rename of unknownRenames) {
				claim(rename.oldPath, rename.newPath);
				// A real in-place rename must not overwrite another file.
				if (
					rename.newPath.toLowerCase() !==
						rename.oldPath.toLowerCase() &&
					await exists(rename.newPath)
				) {
					collisions.push(
						`${
							basename(rename.newPath)
						} already exists in the input folder`,
					);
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
					this.emitInfo(
						`DRY-RUN ${basename(f.excelSource)} -> ${
							basename(f.excelDest)
						}`,
					);
					if (f.pdfSource && f.pdfDest) {
						this.emitInfo(
							`DRY-RUN ${basename(f.pdfSource)} -> ${
								basename(f.pdfDest)
							}`,
						);
					}
				}
				for (const entry of unknownRenames) {
					this.emitInfo(
						`DRY-RUN (in place) ${basename(entry.oldPath)} -> ${
							basename(entry.newPath)
						}`,
					);
				}
				this.emitInfo(
					`Dry-run mode: ${filesWithPaths.length} file operations simulated, ${unknownEntries.length} Unknown (X) pair(s) left in place`,
				);
				input.set("actuationPreview", filesWithPaths);
				this.finished();
				return { success: true, value: input };
			}

			// Real mode: rename Unknown (X) files in place first. A failure rolls
			// back and leaves the files untouched.
			await this.renameUnknownInPlace(
				unknownRenames.filter((r) =>
					r.oldPath.toLowerCase() !== r.newPath.toLowerCase()
				),
			);

			// Nothing to copy or move: leave the undo file from the last real run alone.
			if (filesWithPaths.length === 0) {
				this.emitDebug(
					"No files to copy or move; output folder untouched",
				);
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

	/**
	 * @description Renames Unknown (X) files in place. On error, every finished
	 * rename is reversed and the error says that no files were changed.
	 */
	private async renameUnknownInPlace(
		renames: InPlaceRename[],
	): Promise<void> {
		const done: InPlaceRename[] = [];
		for (const rename of renames) {
			try {
				await Deno.rename(rename.oldPath, rename.newPath);
				done.push(rename);
				this.emitInfo(
					`RENAMED (Unknown X in place) ${
						basename(rename.oldPath)
					} -> ${basename(rename.newPath)}`,
				);
			} catch (err) {
				for (const undo of done.reverse()) {
					try {
						await Deno.rename(undo.newPath, undo.oldPath);
					} catch {
						// Best effort rollback; the message below names the failure.
					}
				}
				const message =
					`Could not rename Unknown (X) ${rename.label} file in place: ${
						basename(rename.oldPath)
					} -> ${basename(rename.newPath)}: ${
						err instanceof Error ? err.message : String(err)
					}`;
				this.failed(message);
			}
		}
	}
}
