// src/components/ParseExcelFiles.test.ts
import "../_meta/test_globals.ts";
import { assert, assertEquals } from "@std/assert";
import { ParseExcelFiles } from "./ParseExcelFiles.ts";
import { __setImportGridMock, Grid } from "../utils/sheet.ts";
import { ParsedData } from "../core/types.ts";

// --- Mocks -------------------------------------------------------------

// @ts-ignore - override global Deno for testing
Deno.readFile = async (_path: string) => {
	await Promise.resolve();
	return new Uint8Array([1, 2, 3, 4]);
};

const mockImportGrid = (_buf: ArrayBuffer): Grid => __MOCK_GRID__;
__setImportGridMock(mockImportGrid);

// --- Helpers -------------------------------------------------------------

/**
 * @description Water template: blank first row, order number row, three
 * samples sharing the "Sample ID" row.
 */
function waterRows(): Grid {
	return [
		[],
		["Sample ID", "", "EFA-2", "EFA-2", "EFA-2"],
		["Sampled By", "", "Tech A", "Tech A", "Tech B"],
		[
			"Sample Collection Date",
			"",
			"10/09/2026 07:45",
			"10/09/2026 07:42",
			"10/09/2026 07:40",
		],
		[
			"Laboratory Order Number",
			"",
			"670-100011-1",
			"670-100011-2",
			"670-100011-3",
		],
		["Parameter", "Reporting Units"],
		[],
		["Wet Chemistry by 2540D-2020"],
		["Total Suspended Solids", "mg/l", "1.0", "2.0", "3.0"],
		["Notes:"],
	];
}

/**
 * @description Soil template: header block starts on row 1, carries the
 * optional Sample Interval and Comments rows, and has no order number.
 */
function soilRows(): Grid {
	return [
		["Sample ID", "", "Screwpress"],
		["Sampled By", "", "J. Doe"],
		["Sample Collection Date", "", "08/06/2026 08:36"],
		["Sample Interval", "", "24"],
		["Comments", "", "Field sample"],
		["Parameter", "Reporting Units"],
		[],
		["Metals by 6010D"],
		["Arsenic", "mg/kg", "2.3 I"],
		["Notes:"],
	];
}

function makeInput(
	filePairs = [{ jobId: "762-8118-1", excelName: "path.xlsx" }],
) {
	return new Map<string, unknown>([
		["inputDir", "/fake"],
		["filePairs", filePairs],
	]);
}

function withoutRequiredRow(rows: Grid, label: string): Grid {
	return rows.filter((row) => row[0] !== label);
}

// --- Tests --------------------------------------------------------------

Deno.test("ParseExcelFiles: parses the Water template (header on row 2)", async () => {
	__MOCK_GRID__ = waterRows();

	const result = await new ParseExcelFiles().process(makeInput());

	assert(result.success);
	const parsed = result.value.get("parsedData") as ParsedData[];

	assertEquals(parsed.length, 1);
	assertEquals(parsed[0].samples.length, 3);
	assertEquals(parsed[0].job_id, "670-100011-1");
	assertEquals(parsed[0].samples[0].id, "670-100011-1");
	assertEquals(parsed[0].samples[1].id, "670-100011-2");
	assertEquals(parsed[0].samples[0].site, "EFA-2");
	assertEquals(parsed[0].samples[0].date, "10/09/2026 07:45");
	assertEquals(parsed[0].samples[2].sampledBy, "Tech B");
	assertEquals(parsed[0].samples[2].measurements, [{
		labId: "670-100011-3",
		site: "EFA-2",
		parameter: "Total Suspended Solids",
		unit: "mg/l",
		value: "3.0",
	}]);
});

Deno.test("ParseExcelFiles: parses the Soil template (header on row 1)", async () => {
	__MOCK_GRID__ = soilRows();

	const result = await new ParseExcelFiles().process(makeInput());

	assert(result.success);
	const parsed = result.value.get("parsedData") as ParsedData[];

	assertEquals(parsed.length, 1);
	assertEquals(parsed[0].samples.length, 1);
	assertEquals(parsed[0].samples[0].site, "Screwpress");
	assertEquals(parsed[0].samples[0].id, "762-8118-1");
	assertEquals(parsed[0].job_id, "762-8118-1");
	assertEquals(parsed[0].samples[0].date, "08/06/2026 08:36");
	assertEquals(parsed[0].samples[0].sampledBy, "J. Doe");
	assertEquals(parsed[0].samples[0].measurements, [{
		labId: "762-8118-1",
		site: "Screwpress",
		parameter: "Arsenic",
		unit: "mg/kg",
		value: "2.3 I",
	}]);
});

Deno.test("ParseExcelFiles: reads units beside 'Parameter' without a Reporting Units label", async () => {
	__MOCK_GRID__ = soilRows().map((row) =>
		row[0] === "Parameter" ? ["Parameter"] : row
	);

	const result = await new ParseExcelFiles().process(makeInput());

	assert(result.success);
	const parsed = result.value.get("parsedData") as ParsedData[];

	assertEquals(parsed.length, 1);
	assertEquals(parsed[0].samples[0].measurements[0].unit, "mg/kg");
});

Deno.test("ParseExcelFiles: parses a multi-sample Soil sheet", async () => {
	__MOCK_GRID__ = [
		["Sample ID", "", "Screwpress", "Screwpress"],
		["Sampled By", "", "J. Doe", "J. Doe"],
		[
			"Sample Collection Date",
			"",
			"08/06/2026 08:36",
			"08/06/2026 08:40",
		],
		["Parameter", "Reporting Units"],
		["Arsenic", "mg/kg", "2.3 I", "4.1"],
		["Notes:"],
	];

	const result = await new ParseExcelFiles().process(makeInput());

	assert(result.success);
	const parsed = result.value.get("parsedData") as ParsedData[];

	assertEquals(parsed.length, 1);
	assertEquals(parsed[0].samples.length, 2);
	assertEquals(parsed[0].samples[1].date, "08/06/2026 08:40");
	assertEquals(parsed[0].samples[1].measurements[0].value, "4.1");
});

Deno.test("ParseExcelFiles: skips a header block missing a required row", async () => {
	__MOCK_GRID__ = withoutRequiredRow(soilRows(), "Sampled By");

	const warnings: unknown[] = [];
	const component = new ParseExcelFiles();
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const result = await component.process(makeInput());

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(
		warnings.some((w) =>
			String(w).includes("Header is missing required row(s): Sampled By")
		),
	);
});

Deno.test("ParseExcelFiles: fails when filePairs missing", async () => {
	const result = await new ParseExcelFiles().process(new Map());

	assert(!result.success);
	assert(result.error.includes("Missing required field: filePairs"));
});

Deno.test("ParseExcelFiles: skips an empty sheet with a warning", async () => {
	__MOCK_GRID__ = [];

	const warnings: unknown[] = [];
	const component = new ParseExcelFiles();
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const result = await component.process(makeInput());

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(warnings.length > 0);
});

Deno.test("ParseExcelFiles: skips a sheet without a Sample ID row", async () => {
	__MOCK_GRID__ = [
		["Not Sample ID"],
	];

	const warnings: unknown[] = [];
	const component = new ParseExcelFiles();
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const result = await component.process(makeInput());

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(
		warnings.some((w) => String(w).includes("unrecognized sheet layout")),
	);
});

Deno.test("ParseExcelFiles: skips a sheet without a Parameter row", async () => {
	__MOCK_GRID__ = soilRows().filter((row) =>
		row[0] !== "Parameter" && row[0] !== "Arsenic"
	);

	const warnings: unknown[] = [];
	const component = new ParseExcelFiles();
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const result = await component.process(makeInput());

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assert(
		warnings.some((w) =>
			String(w).includes("Could not find the 'Parameter' row")
		),
	);
});

Deno.test("ParseExcelFiles: skips a sample without measurements", async () => {
	__MOCK_GRID__ = soilRows().filter((row) => row[0] !== "Arsenic");

	const warnings: unknown[] = [];
	const component = new ParseExcelFiles();
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const result = await component.process(makeInput());

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(warnings.some((w) => String(w).includes("Ragnarok Failure")));
});
