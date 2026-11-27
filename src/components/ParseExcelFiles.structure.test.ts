// src/components/ParseExcelFiles.test.ts
import "../_meta/test_globals.ts";
import { assert, assertEquals } from "@std/assert";
import { ParseExcelFiles } from "./ParseExcelFiles.ts";
import { __setImportSheetMock } from "../utils/sheet.ts";
import { ParsedData } from "../core/types.ts";

// --- Mocks -------------------------------------------------------------

// @ts-ignore - override global Deno for testing
Deno.readFile = async (_path: string) => {
	await Promise.resolve();
	return new Uint8Array([1, 2, 3, 4]);
};

const mockImportSheet = async <T>(
	_buf: ArrayBuffer,
	_type: string,
): Promise<T[]> => {
	await Promise.resolve();
	return __MOCK_ROWS__ as T[];
};
__setImportSheetMock(mockImportSheet);

// --- Helpers -------------------------------------------------------------

/**
 * @description Normalizes placeholder Excel keys into sequential column letters.
 */
function normalizeSheet(
	raw: Record<string, unknown>[],
): Record<string, unknown>[] {
	return raw.map((row) => {
		const normalized: Record<string, unknown> = {};

		for (const [key, value] of Object.entries(row)) {
			if (key === "__EMPTY") {
				normalized["A"] = value;
			} else if (key.startsWith("__EMPTY_")) {
				const index = Number(key.replace("__EMPTY_", ""));
				normalized[String.fromCharCode(65 + index)] = value;
			} else {
				normalized[key] = value;
			}
		}

		return normalized;
	});
}

/**
 * @description Generates synthetic worksheet rows for testing various parsing scenarios.
 */
function makeRows({
	samples = 2,
	parameters = [{ name: "pH", unit: "SU", values: ["7.1", "7.3"] }],
}: {
	samples?: number;
	parameters?: { name: string; unit: string; values: string[] }[];
}) {
	const rows: Record<string, unknown>[] = [];

	const sampleIdRow: Record<string, unknown> = { "__EMPTY": "Sample ID" };
	for (let i = 0; i < samples; i++) {
		sampleIdRow[`__EMPTY_${i + 2}`] = `SITE-${i + 1}`;
	}
	rows.push(sampleIdRow);

	const sampledByRow: Record<string, unknown> = { "__EMPTY": "Sampled By" };
	for (let i = 0; i < samples; i++) {
		sampledByRow[`__EMPTY_${i + 2}`] = `Tech ${i + 1}`;
	}
	rows.push(sampledByRow);

	const dateRow: Record<string, unknown> = {
		"__EMPTY": "Sample Collection Date",
	};
	for (let i = 0; i < samples; i++) {
		dateRow[`__EMPTY_${i + 2}`] = `2024-01-0${i + 1}`;
	}
	rows.push(dateRow);

	const jobRow: Record<string, unknown> = {
		"__EMPTY": "Laboratory Order Number",
	};
	for (let i = 0; i < samples; i++) {
		jobRow[`__EMPTY_${i + 2}`] = `762-8118-${i + 1}`;
	}
	rows.push(jobRow);

	rows.push({
		"__EMPTY": "Parameter",
		"__EMPTY_1": "Reporting Units",
	});

	for (const param of parameters) {
		const row: Record<string, unknown> = {
			"__EMPTY": param.name,
			"__EMPTY_1": param.unit,
		};
		for (let i = 0; i < samples; i++) {
			row[`__EMPTY_${i + 2}`] = param.values[i] ?? "";
		}
		rows.push(row);
	}

	rows.push({ "__EMPTY": "Notes:" });

	return rows;
}

// --- Tests --------------------------------------------------------------

Deno.test("ParseExcelFiles: succeeds with valid sheet", async () => {
	__MOCK_ROWS__ = makeRows({});

	const component = new ParseExcelFiles();
	const input = new Map<string, unknown>([
		["inputDir", "/fake"],
		["filePairs", [{ jobId: "762-8118-1", excelName: "path.xlsx" }]],
	]);

	const result = await component.process(input);

	assert(result.success);
	const parsed = result.value.get("parsedData") as ParsedData[];

	assertEquals(parsed.length, 1);
	assertEquals(parsed[0].samples.length, 2);
	assertEquals(parsed[0].samples[0].measurements.length, 1);
});

Deno.test("ParseExcelFiles: fails when filePairs missing", async () => {
	const component = new ParseExcelFiles();
	const input = new Map<string, unknown>();

	const result = await component.process(input);

	assert(!result.success);
	assert(result.error.includes("Missing required field: filePairs"));
});

Deno.test("ParseExcelFiles: skips an empty sheet with a warning", async () => {
	__MOCK_ROWS__ = [];

	const component = new ParseExcelFiles();
	const warnings: unknown[] = [];
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const input = new Map<string, unknown>([
		["inputDir", "/fake"],
		["filePairs", [{ jobId: "762-8118-1", excelName: "path.xlsx" }]],
	]);

	const result = await component.process(input);

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(warnings.length > 0);
});

Deno.test("ParseExcelFiles: skips a sheet without a Sample ID row", async () => {
	__MOCK_ROWS__ = [
		{ "__EMPTY": "Not Sample ID" },
	];

	const component = new ParseExcelFiles();
	const warnings: unknown[] = [];
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const input = new Map<string, unknown>([
		["inputDir", "/fake"],
		["filePairs", [{ jobId: "762-8118-1", excelName: "path.xlsx" }]],
	]);

	const result = await component.process(input);

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(
		warnings.some((w) => String(w).includes("unrecognized sheet layout")),
	);
});

Deno.test("ParseExcelFiles: skips a sample without measurements", async () => {
	__MOCK_ROWS__ = makeRows({
		parameters: [],
	});

	const component = new ParseExcelFiles();
	const warnings: unknown[] = [];
	component.addEventListener("warning", (e) => {
		warnings.push((e as CustomEvent).detail);
	});

	const input = new Map<string, unknown>([
		["inputDir", "/fake"],
		["filePairs", [{ jobId: "762-8118-1", excelName: "path.xlsx" }]],
	]);

	const result = await component.process(input);

	assert(result.success);
	assertEquals((result.value.get("parsedData") as unknown[]).length, 0);
	assertEquals((result.value.get("filePairs") as unknown[]).length, 0);
	assert(warnings.some((w) => String(w).includes("Ragnarok Failure")));
});
