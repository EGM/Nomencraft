import * as XLSX from "@e965/xlsx";

/**
 * A worksheet as positional rows of formatted cell text.
 * Row 0 is the first row of the sheet's used range.
 */
export type Grid = string[][];

/**
 * @description Reads the first worksheet of an Excel workbook as a positional
 * grid of formatted text cells.
 * @intent `sheet_to_json`'s object mode consumes the first row of the used
 * range as column keys, which hides the header block in sheets whose range
 * starts on the header row. Parsing needs the actual rows.
 */
export function readGrid(buffer: ArrayBuffer): Grid {
	const workbook = XLSX.read(new Uint8Array(buffer), { type: "array" });
	const sheet = workbook.Sheets[workbook.SheetNames[0]];
	if (!sheet) return [];

	const rows = XLSX.utils.sheet_to_json(sheet, {
		header: 1,
		defval: "",
		raw: false,
		blankrows: true,
	}) as unknown[][];

	return rows.map((row) =>
		(Array.isArray(row) ? row : []).map((cell) => String(cell ?? "").trim())
	);
}

/** @internal */
export let importGrid = readGrid;

/**
 * @description Replaces the sheet reader for testing.
 * @internal
 */
export function __setImportGridMock(fn: typeof readGrid) {
	importGrid = fn;
}
