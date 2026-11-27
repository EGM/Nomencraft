// src/components/ParseExcelFiles.ts
import { join } from "@std/path";
import { importSheet, ImportTypes } from "../utils/sheet.ts";
import { BaseComponent } from "../core/BaseComponent.ts";
import type {
	FilePair,
	InputMap,
	OutputMap,
	ParsedData,
	Result,
	Sample,
} from "../core/types.ts";

/**
 * @name ParseExcelFiles
 * @class
 * @extends BaseComponent
 * @description Parses all Excel files listed in `filePairs` and extracts structured laboratory sample data.
 *
 * NOTE: This component is intentionally impure — it reads files from disk.
 * It reconstructs full paths using inputDir + excelName.
 */
export class ParseExcelFiles extends BaseComponent {
	constructor() {
		super("ParseExcelFiles");
	}

	override async process(
		input: InputMap,
	): Promise<Result<InputMap, OutputMap>> {
		this.started();

		try {
			const filePairs = input.get("filePairs");
			if (!filePairs || !Array.isArray(filePairs)) {
				this.failed("Missing required field: filePairs");
			}

			if (filePairs.length === 0) {
				this.emitWarning(
					"No Excel files found. Skipping ParseExcelFiles.",
				);
				input.set("parsedData", []);
				this.finished();
				return { success: true, value: input };
			}

			const inputDir = input.get("inputDir");
			if (typeof inputDir !== "string") {
				this.failed("Missing or invalid 'inputDir' in input map");
			}

			const parsedResults: ParsedData[] = [];
			const keptPairs: FilePair[] = [];

			for (const pair of filePairs as FilePair[]) {
				// Construct full path here (correct place)
				const excelPath = join(inputDir, pair.excelName);

				const parsed = await this.parseFile(excelPath);
				if (parsed) {
					parsedResults.push(parsed);
					keptPairs.push(pair);
				} else {
					this.emitWarning(
						`Dropping file pair for ${pair.excelName} (unparseable sheet)`,
					);
				}
			}

			this.emitDebug(
				`Parsed ${parsedResults.length} of ${
					(filePairs as FilePair[]).length
				} file pairs`,
			);

			input.set("parsedData", parsedResults);
			// Keep filePairs 1:1 with parsedData, otherwise GenerateNames aborts.
			input.set("filePairs", keptPairs);

			this.finished();
			return { success: true, value: input };
		} catch (err) {
			this.emitError({ failed: this.name, error: err });
			return { success: false, input, error: String(err) };
		}
	}

	private async parseFile(filePath: string): Promise<ParsedData | null> {
		this.emitDebug(`Parsing Excel file: ${filePath}`);

		try {
			const fileBuffer = await Deno.readFile(filePath);
			const arrayBuffer = fileBuffer.buffer.slice(
				fileBuffer.byteOffset,
				fileBuffer.byteOffset + fileBuffer.byteLength,
			);

			const rows = await importSheet(arrayBuffer, "xlsx" as ImportTypes);

			if (rows.length === 0) {
				this.emitWarning(`Skipping ${filePath}: sheet is empty`);
				return null;
			}

			const parsed = this.parseSheet(rows);
			if (!parsed) {
				this.emitWarning(
					`Skipping ${filePath}: unrecognized sheet layout`,
				);
				return null;
			}

			const validationError = this.validate(parsed);
			if (validationError) {
				this.emitWarning(`Skipping ${filePath}: ${validationError}`);
				return null;
			}

			this.emitDebug(
				`Parsed ${parsed.samples.length} samples with ${
					parsed.samples.reduce((acc, s) =>
						acc + s.measurements.length, 0)
				} total measurements`,
			);

			return parsed;
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			this.emitWarning(`Skipping ${filePath}: ${msg}`);
			return null;
		}
	}

	private getVal(row: Record<string, unknown>, colIndex: number): string {
		const letterKey = String.fromCharCode(65 + colIndex);
		if (row[letterKey] !== undefined) {
			return row[letterKey]?.toString() || "";
		}

		const key = colIndex === 0 ? "__EMPTY" : `__EMPTY_${colIndex}`;
		return row[key]?.toString() || "";
	}

	private parseSheet(
		rows: Record<string, unknown>[],
	): ParsedData | null {
		const sampleIdRowIdx = rows.findIndex((r) =>
			this.getVal(r, 0).toLowerCase() === "sample id"
		);

		if (sampleIdRowIdx === -1) {
			this.emitWarning("Could not find 'Sample ID' row");
			return null;
		}

		const sampleIdRow = rows[sampleIdRowIdx];

		let maxCol = 0;
		for (const key of Object.keys(sampleIdRow)) {
			const match = key.match(/__EMPTY_(\d+)/);
			if (match) {
				const colNum = parseInt(match[1]);
				if (colNum > maxCol) maxCol = colNum;
			}
		}

		const numSamples = maxCol >= 2 ? maxCol - 1 : 0;
		if (numSamples <= 0) {
			this.emitWarning(`No sample columns found (maxCol: ${maxCol})`);
			return null;
		}

		this.emitDebug(
			`Found ${numSamples} sample columns (indices 2 to ${maxCol})`,
		);

		const findRow = (label: string) =>
			rows.findIndex((r) =>
				this.getVal(r, 0).toLowerCase() === label.toLowerCase()
			);

		const sampledByRow = rows[findRow("sampled by")] || {};
		const dateRow = rows[findRow("sample collection date")] || {};
		const jobRow = rows[findRow("laboratory order number")] || {};

		const samples: Sample[] = [];
		for (let i = 0; i < numSamples; i++) {
			const colIndex = i + 2;

			samples.push({
				id: this.getVal(jobRow, colIndex),
				site: this.getVal(sampleIdRow, colIndex),
				date: this.getVal(dateRow, colIndex),
				sampledBy: this.getVal(sampledByRow, colIndex),
				measurements: [],
			});
		}

		const paramStartIdx = rows.findIndex((r) =>
			this.getVal(r, 0).toLowerCase() === "parameter" &&
			this.getVal(r, 1).toLowerCase() === "reporting units"
		);

		if (paramStartIdx === -1) {
			this.emitWarning("Could not find 'Parameter, Reporting Units' row");
			return null;
		}

		for (let i = paramStartIdx + 1; i < rows.length; i++) {
			const row = rows[i];
			const firstCell = this.getVal(row, 0).toLowerCase();

			if (firstCell.startsWith("notes:")) break;
			if (!firstCell) continue;
			if (firstCell.includes("wet chemistry")) continue;

			const paramName = this.getVal(row, 0);
			const unit = this.getVal(row, 1);

			for (let s = 0; s < samples.length; s++) {
				const colIndex = s + 2;
				const raw = this.getVal(row, colIndex);

				if (raw !== "") {
					samples[s].measurements.push({
						labId: samples[s].id,
						site: samples[s].site,
						parameter: paramName,
						unit,
						value: String(raw),
					});
				}
			}
		}

		const firstSample = samples[0];
		const jobId = firstSample.id;

		return {
			job_id: jobId,
			sample_date: firstSample.date,
			type_code: "X",
			samples,
		};
	}

	private validate(data: ParsedData): string | null {
		for (const sample of data.samples) {
			if (sample.measurements.length === 0) {
				return `Ragnarok Failure: Sample '${sample.id}' (${sample.site}) has no measurements.`;
			}
		}

		const seen = new Set<string>();
		for (const sample of data.samples) {
			for (const m of sample.measurements) {
				const key = `${m.labId}|${m.parameter}`;
				if (seen.has(key)) {
					return `Duplicate measurement found: ${m.parameter} for sample ${m.labId}`;
				}
				seen.add(key);
			}
		}

		return null;
	}
}
