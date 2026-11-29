// src/components/ParseExcelFiles.bench.ts

import { ParseExcelFiles } from "./ParseExcelFiles.ts";
import { __setImportGridMock, Grid } from "../utils/sheet.ts";

// --- Mock Deno.readFile (same as tests) ---
Deno.readFile = async () => {
	await Promise.resolve();
	return new Uint8Array([1, 2, 3, 4]);
};

// --- Mock sheet reader (same as tests) ---
let __MOCK_GRID__: Grid = [];

__setImportGridMock(() => __MOCK_GRID__);

// --- Synthetic grid (copied from tests) ---
function makeGrid(): Grid {
	return [
		[],
		["Sample ID", "", "SITE-1", "SITE-2"],
		["Sampled By", "", "Tech 1", "Tech 2"],
		[
			"Sample Collection Date",
			"",
			"2024-01-01",
			"2024-01-02",
		],
		[
			"Laboratory Order Number",
			"",
			"762-8118-1",
			"762-8118-2",
		],
		["Parameter", "Reporting Units"],
		["pH", "SU", "7.1", "7.3"],
		["Notes:"],
	];
}

// --- Benchmark Setup ---
const component = new ParseExcelFiles();

const input = new Map<string, unknown>([
	["inputDir", "/fake"],
	["filePairs", [{ jobId: "762-8118-1", excelName: "path.xlsx" }]],
]);

// --- Benchmarks ---
Deno.bench("ParseExcelFiles basic", async () => {
	__MOCK_GRID__ = makeGrid();
	await component.process(input);
});

Deno.bench({
	name: "ParseExcelFiles repeated",
	group: "ParseExcelFiles",
	baseline: true,
	async fn() {
		__MOCK_GRID__ = makeGrid();
		for (let i = 0; i < 10; i++) {
			await component.process(input);
		}
	},
});

Deno.bench({
	name: "ParseExcelFiles varied",
	group: "ParseExcelFiles",
	async fn() {
		__MOCK_GRID__ = makeGrid().map((row) => [...row]);
		await component.process(input);
	},
});
