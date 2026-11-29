import { assert, assertEquals } from "@std/assert";
import { GenerateNames } from "./GenerateNames.ts";
import { NamedFile, ParsedData } from "../core/types.ts";

// --- Helpers -------------------------------------------------------------

/**
 * @description Creates a mock file pair for testing.
 */
function makeFilePair() {
	return [{
		jobId: "762-8118-1",
		excelPath: "path/to/excel.xlsx",
		pdfPath: "path/to/pdf.pdf",
	}];
}

/**
 * @description Creates mock ParsedData for testing, allowing field overrides.
 */
function makeParsedData(overrides: Partial<ParsedData> = {}) {
	return [{
		job_id: "762-8118-1",
		sample_date: "2024-01-01",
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

// Mock patterns so we don’t hit the filesystem
const mockPatterns = [
	{
		name: "pH Pattern",
		code: "P",
		type_word: "Weekly",
		triggers: [
			{ parameter: "pH", sites: ["SITE-1"] },
		],
		date_format: "fixed",
	},
];

// Monkey‑patch loadPatterns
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

	// Override mock to return no matching triggers
	// @ts-ignore – intentional override for testing
	GenerateNames.prototype.loadPatterns = async function () {
		await Promise.resolve();
		return [
			{
				name: "Other Pattern",
				code: "Z",
				type_word: "Zeta",
				triggers: [
					{ parameter: "NotPH", sites: ["SITE-99"] },
				],
				date_format: "fixed",
			},
		];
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

Deno.test("GenerateNames: weekend pattern only applies on Sat/Sun", async () => {
	// @ts-ignore – intentional override for testing
	GenerateNames.prototype.loadPatterns = async function () {
		await Promise.resolve();
		return [
			{
				name: "Daily",
				code: "D",
				type_word: "Daily",
				triggers: [{ parameter: "pH", sites: ["SITE-1"] }],
				weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
				date_format: "day_of_week",
			},
			{
				name: "Weekend",
				code: "S",
				type_word: "Daily",
				triggers: [{ parameter: "pH", sites: ["SITE-1"] }],
				weekdays: ["Sat", "Sun"],
				date_format: "day_of_week",
			},
		];
	};

	const cases: Array<[string, string]> = [
		["12/27/2025 09:25", "S"],
		["12/28/2025 09:25", "S"],
		["12/31/2025 09:25", "D"],
		["01/01/2026 09:25", "D"],
	];

	for (const [sampleDate, expected] of cases) {
		const component = new GenerateNames();
		const input = new Map<string, unknown>([
			["parsedData", makeParsedData({ sample_date: sampleDate })],
			["patternPaths", ["fake/path.yaml"]],
			["filePairs", makeFilePair()],
		]);

		const result = await component.process(input);
		assert(result.success);

		const named = result.value.get("namedFiles") as NamedFile[];
		assertEquals(named[0].typeCode, expected);
		assert(
			named[0].newExcelName.includes(`(${expected})`),
			`${sampleDate} -> ${named[0].newExcelName}`,
		);
	}
});
