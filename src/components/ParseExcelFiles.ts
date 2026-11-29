// src/components/ParseExcelFiles.ts
import { join } from "@std/path";
import { Grid, importGrid } from "../utils/sheet.ts";
import { BaseComponent } from "../core/BaseComponent.ts";
import type {
	FilePair,
	InputMap,
	OutputMap,
	ParsedData,
	Result,
	Sample,
} from "../core/types.ts";

/** Header labels that may precede the required ones without invalidating a sheet. */
const COLLECTION_DATE_LABELS = new Set([
	"sample collection date",
	"sample collection data",
]);

type HeaderInfo = {
	/** Row index of the "Sample ID" row, which opens the header block. */
	headerRowIdx: number;
	/** Column holding the header labels. */
	labelCol: number;
	/** Row index of the "Parameter" row, which opens the parameter block. */
	paramRowIdx: number;
	/** Columns holding sample values, read from the "Sample ID" row. */
	sampleCols: number[];
	/** Column holding the units, read from the "Parameter" row. */
	unitCol: number;
};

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

				const parsed = await this.parseFile(excelPath, pair.jobId);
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

	private async parseFile(
		filePath: string,
		fallbackJobId: string,
	): Promise<ParsedData | null> {
		this.emitDebug(`Parsing Excel file: ${filePath}`);

		try {
			const fileBuffer = await Deno.readFile(filePath);
			const arrayBuffer = fileBuffer.buffer.slice(
				fileBuffer.byteOffset,
				fileBuffer.byteOffset + fileBuffer.byteLength,
			);

			const rows = importGrid(arrayBuffer);

			if (rows.length === 0) {
				this.emitWarning(`Skipping ${filePath}: sheet is empty`);
				return null;
			}

			const parsed = this.parseSheet(rows, fallbackJobId);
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

	private normalize(value: string): string {
		return value.replace(/\s+/g, " ").trim().toLowerCase();
	}

	private cell(row: string[] | undefined, col: number): string {
		return row?.[col]?.trim() ?? "";
	}

	/**
	 * @description Finds the header block: it begins with "Sample ID" on the
	 * first or second row and ends where the "Parameter" block begins.
	 * @intent Lab templates differ in where they start, which optional rows
	 * they carry, and whether the used range starts on the header row.
	 */
	private findHeader(rows: Grid): HeaderInfo | null {
		for (const startIdx of [0, 1]) {
			const row = rows[startIdx];
			if (!row) continue;

			const labelCol = row.findIndex((cell) =>
				this.normalize(cell) === "sample id"
			);
			if (labelCol === -1) continue;

			const paramRowIdx = rows.findIndex((r, i) =>
				i > startIdx && this.normalize(this.cell(r, 0)) === "parameter"
			);
			if (paramRowIdx === -1) {
				this.emitWarning("Could not find the 'Parameter' row");
				return null;
			}

			const sampledByRow = this.findHeaderRow(
				rows,
				startIdx,
				paramRowIdx,
				labelCol,
				new Set(["sampled by"]),
			);
			const dateRow = this.findHeaderRow(
				rows,
				startIdx,
				paramRowIdx,
				labelCol,
				COLLECTION_DATE_LABELS,
			);

			const missing: string[] = [];
			if (sampledByRow.length === 0) missing.push("Sampled By");
			if (dateRow.length === 0) missing.push("Sample Collection Date");
			if (missing.length > 0) {
				this.emitWarning(
					`Header is missing required row(s): ${missing.join(", ")}`,
				);
				return null;
			}

			const sampleCols: number[] = [];
			for (let c = labelCol + 1; c < row.length; c++) {
				if (this.cell(row, c) !== "") sampleCols.push(c);
			}
			if (sampleCols.length === 0) {
				this.emitWarning(
					"No sample columns found in the 'Sample ID' row",
				);
				return null;
			}

			return {
				headerRowIdx: startIdx,
				labelCol,
				paramRowIdx,
				sampleCols,
				unitCol: this.findUnitCol(rows[paramRowIdx], labelCol),
			};
		}

		this.emitWarning("Could not find 'Sample ID' row");
		return null;
	}

	private findHeaderRow(
		rows: Grid,
		from: number,
		to: number,
		labelCol: number,
		labels: Set<string>,
	): string[] {
		for (let i = from; i < to; i++) {
			if (labels.has(this.normalize(this.cell(rows[i], labelCol)))) {
				return rows[i];
			}
		}
		return [];
	}

	/** @description Units sit beside "Parameter", or in the label column itself. */
	private findUnitCol(paramRow: string[], labelCol: number): number {
		if (/reporting|units?/i.test(this.cell(paramRow, labelCol))) {
			return labelCol;
		}

		const idx = paramRow.findIndex((cell) =>
			/reporting|units?/i.test(cell)
		);
		return idx === -1 ? labelCol + 1 : idx;
	}

	private parseSheet(rows: Grid, fallbackJobId: string): ParsedData | null {
		const header = this.findHeader(rows);
		if (!header) return null;

		const { headerRowIdx, labelCol, paramRowIdx, sampleCols, unitCol } =
			header;

		const sampledByRow = this.findHeaderRow(
			rows,
			headerRowIdx,
			paramRowIdx,
			labelCol,
			new Set(["sampled by"]),
		);
		const dateRow = this.findHeaderRow(
			rows,
			headerRowIdx,
			paramRowIdx,
			labelCol,
			COLLECTION_DATE_LABELS,
		);
		const jobRow = this.findHeaderRow(
			rows,
			headerRowIdx,
			paramRowIdx,
			labelCol,
			new Set(["laboratory order number"]),
		);

		const sampleIdRow = rows[headerRowIdx];

		// Soil sheets carry no order-number row, so the file name's job id stands in.
		const samples: Sample[] = sampleCols.map((col) => ({
			id: this.cell(jobRow, col) || fallbackJobId,
			site: this.cell(sampleIdRow, col),
			date: this.cell(dateRow, col),
			sampledBy: this.cell(sampledByRow, col),
			measurements: [],
		}));

		this.emitDebug(
			`Found ${samples.length} sample columns (${sampleCols.join(", ")})`,
		);

		for (let i = paramRowIdx + 1; i < rows.length; i++) {
			const row = rows[i];
			const paramName = this.cell(row, 0);

			if (!paramName) continue;
			if (this.normalize(paramName).startsWith("notes:")) break;

			const unit = this.cell(row, unitCol);

			for (let s = 0; s < samples.length; s++) {
				const raw = this.cell(row, sampleCols[s]);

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

		return {
			job_id: firstSample.id,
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

			// Duplicates matter per sample: columns are distinct samples even when
			// they share a site and carry no order number to tell them apart.
			const seen = new Set<string>();
			for (const m of sample.measurements) {
				if (seen.has(m.parameter)) {
					return `Duplicate measurement found: ${m.parameter} for sample ${m.labId} (${m.site})`;
				}
				seen.add(m.parameter);
			}
		}

		return null;
	}
}
