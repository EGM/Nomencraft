import { assert, assertEquals } from "@std/assert";
import { GenerateNames } from "./GenerateNames.ts";
import type { NamedFile, ParsedData } from "../core/types.ts";
import type { Pattern } from "../core/patternEngine.ts";

// --- Helpers -------------------------------------------------------------

/**
 * @description Creates a mock file pair for testing.
 */
function makeFilePair() {
	return [{
		jobId: "762-8118-1",
		excelName: "762-8118-1_FLPivot.xlsx",
		pdfName: "J8118-1 UDS Level 2 Report Final Report.pdf",
	}];
}

/**
 * @description Creates mock ParsedData for testing, allowing field overrides.
 */
function makeParsedData(overrides: Partial<ParsedData> = {}) {
	return [{
		job_id: "762-8118-1",
		sample_date: "2024-01-01",
		type_code: "X",
		samples: [
			{
				site: "SITE-1",
				id: "8118-1",
				date: "2024-01-01",
				sampledBy: "Tech 1",
				measurements: [
					{
						parameter: "pH",
						unit: "SU",
						value: "7.1",
						site: "SITE-1",
						labId: "8118-1",
					},
				],
			},
		],
		...overrides,
	}];
}

const mockPatterns: Pattern[] = [
	{
		name: "pH Pattern",
		code: "P",
		type_word: "Weekly",
		require: [{ parameter: "pH", sites: ["SITE-1"] }],
		date_format: "fixed",
	},
];

// Monkey‑patch loadPatterns so tests do not hit the filesystem.
// @ts-ignore – intentional override for testing
GenerateNames.prototype.loadPatterns = async function () {
	await Promise.resolve();
	return mockPatterns;
};

// --- Tests ---------------------------------------------------------------

Deno.test("GenerateNames: fails when data is missing", async () => {
	const component = new GenerateNames();
	const input = new Map<string, unknown>([
		["patternPaths", ["some/path/patterns.yaml"]],
	]);

	const result = await component.process(input);

	assert(!result.success);
	assert(
		result.error.includes(
			"Missing or invalid 'parsedData' (must be ParsedData[])",
		),
	);
});

Deno.test("GenerateNames: fails when patternPaths is missing", async () => {
	const component = new GenerateNames();
	const input = new Map<string, unknown>([
		["parsedData", makeParsedData()],
		["filePairs", makeFilePair()],
	]);

	const result = await component.process(input);

	assert(!result.success);
	assert(result.error.includes("Missing or invalid 'patternPaths'"));
});

Deno.test("GenerateNames: succeeds with valid data + patterns", async () => {
	const component = new GenerateNames();
	const input = new Map<string, unknown>([
		["parsedData", makeParsedData()],
		["patternPaths", ["fake/path.yaml"]],
		["filePairs", makeFilePair()],
	]);

	const result = await component.process(input);
	if (!result.success) {
		console.error("Error:", result.error);
	}
	assert(result.success);

	const named = result.value.get("namedFiles") as NamedFile[];
	assertEquals(named.length, 1);

	assertEquals(named[0].typeCode, "P");
	assertEquals(named[0].typeWord, "Weekly");
	assertEquals(named[0].reason.includes("pH Pattern"), true);
});

Deno.test("GenerateNames: falls back to Unknown when no pattern matches", async () => {
	const component = new GenerateNames();

	// @ts-ignore – intentional override for testing
	GenerateNames.prototype.loadPatterns = async function () {
		await Promise.resolve();
		return [
			{
				name: "Other Pattern",
				code: "Z",
				type_word: "Zeta",
				require: [{ parameter: "NotPH", sites: ["SITE-99"] }],
				date_format: "fixed",
			},
		] as Pattern[];
	};

	const input = new Map<string, unknown>([
		["parsedData", makeParsedData()],
		["patternPaths", ["fake/path.yaml"]],
		["filePairs", makeFilePair()],
	]);

	const result = await component.process(input);

	if (!result.success) {
		console.error("Error:", result.error);
	}
	assert(result.success);

	const named = result.value.get("namedFiles") as NamedFile[];
	assertEquals(named[0].typeCode, "X"); // Unknown
	assertEquals(named[0].typeWord, "Unknown");
	assertEquals(named[0].reason.includes("Unknown"), true);
});

Deno.test("GenerateNames: an ambiguous tie becomes Unknown (X)", async () => {
	// @ts-ignore – intentional override for testing
	GenerateNames.prototype.loadPatterns = async function () {
		await Promise.resolve();
		return [
			{
				name: "Alpha",
				code: "A",
				type_word: "Alpha",
				require: [{ parameter: "pH", sites: ["SITE-1"] }],
				date_format: "fixed",
			},
			{
				name: "Beta",
				code: "B",
				type_word: "Beta",
				require: [{ parameter: "pH", sites: ["SITE-1"] }],
				date_format: "fixed",
			},
		] as Pattern[];
	};

	const component = new GenerateNames();
	const input = new Map<string, unknown>([
		["parsedData", makeParsedData()],
		["patternPaths", ["fake/path.yaml"]],
		["filePairs", makeFilePair()],
	]);

	const result = await component.process(input);
	assert(result.success);

	const named = result.value.get("namedFiles") as NamedFile[];
	assertEquals(named[0].typeCode, "X");
	assertEquals(named[0].typeWord, "Unknown");
	assert(named[0].reason.includes("Ambiguous tie"));
	assert(named[0].reason.includes("Alpha"));
	assert(named[0].reason.includes("Beta"));
});
