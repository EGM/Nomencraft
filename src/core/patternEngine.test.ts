// src/core/patternEngine.test.ts
import { assert, assertEquals, assertThrows } from "@std/assert";
import {
	appliesOn,
	findMatchedPattern,
	generateNames,
	type Pattern,
	patternFits,
	patternScore,
	UNKNOWN_PATTERN,
	weekday,
} from "./patternEngine.ts";
import type { FilePair, ParsedData } from "./types.ts";

function makeJob(
	date: string,
	samples: Array<{ site: string; parameters: string[] }>,
): ParsedData {
	return {
		job_id: "762-8695-1",
		sample_date: date,
		type_code: "X",
		samples: samples.map((s, i) => ({
			id: `8695-1-${i}`,
			site: s.site,
			date,
			sampledBy: "Tech",
			measurements: s.parameters.map((parameter) => ({
				labId: `8695-1-${i}`,
				site: s.site,
				parameter,
				unit: "",
				value: "1",
			})),
		})),
	};
}

const daily: Pattern = {
	name: "Daily",
	code: "D",
	type_word: "Daily",
	require: [
		{ parameter: "Total Suspended Solids", sites: ["EFA-2"] },
		{
			parameter: "Carbonaceous Biochemical Oxygen Demand",
			sites: ["EFA-2"],
		},
		{ parameter: "Coliform, Fecal", sites: ["EFA-2"] },
	],
	date_format: "day_of_week",
};

const weekend: Pattern = {
	name: "Weekend",
	code: "S",
	type_word: "Daily",
	require: [{ parameter: "Total Suspended Solids", sites: ["EFA-2"] }],
	date_format: "day_of_week",
};

const weekly: Pattern = {
	name: "Weekly",
	code: "W",
	type_word: "Weekly",
	any: [
		{ parameter: "Total Suspended Solids", sites: ["INF-1", "EFA-1"] },
		{ parameter: "Coliform, Fecal", sites: ["EFA-1 CCC #1"] },
	],
	date_format: "fixed",
};

const pair: FilePair = {
	jobId: "762-8695-1",
	excelName: "762-8695-1_FLPivot.xlsx",
	pdfName: "J8695-1 UDS Level 2 Report Final Report.pdf",
};

Deno.test("patternEngine: score picks Daily over Weekend without list order", () => {
	const fullDaily = makeJob("03/04/2026 09:33", [{
		site: "EFA-2",
		parameters: [
			"Total Suspended Solids",
			"Carbonaceous Biochemical Oxygen Demand",
			"Coliform, Fecal",
		],
	}]);
	const weekendJob = makeJob("03/07/2026 09:33", [{
		site: "EFA-2",
		parameters: ["Total Suspended Solids"],
	}]);

	// Weekend is first in the list; score still picks Daily for a full job.
	assertEquals(
		findMatchedPattern(fullDaily, [weekend, daily]).pattern?.name,
		"Daily",
	);
	assertEquals(patternScore(fullDaily, daily), 3);
	assertEquals(patternScore(fullDaily, weekend), 1);

	// Daily does not fit the weekend job (it needs all 3 items).
	assertEquals(patternFits(weekendJob, daily), false);
	assertEquals(
		findMatchedPattern(weekendJob, [daily, weekend]).pattern?.name,
		"Weekend",
	);
});

Deno.test("patternEngine: a top-score tie returns no pattern", () => {
	const job = makeJob("03/04/2026 09:33", [{
		site: "EFA-2",
		parameters: ["Total Suspended Solids"],
	}]);
	const copy: Pattern = { ...weekend, name: "WeekendCopy" };

	const outcome = findMatchedPattern(job, [weekend, copy]);
	assertEquals(outcome.pattern, null);
	assertEquals(outcome.score, 1);
	assertEquals(outcome.fitted.length, 2);
});

Deno.test("patternEngine: forbid disqualifies a fitting pattern", () => {
	const solids: Pattern = {
		name: "ScrewpressSolids",
		code: "PS",
		type_word: "Screwpress % Solids",
		require: [{ parameter: "Total Solids", sites: ["Screwpress"] }],
		forbid: [{ parameter: "Arsenic", sites: ["Screwpress"] }],
		date_format: "fixed",
	};
	const job = makeJob("08/06/2026 08:36", [{
		site: "Screwpress",
		parameters: ["Total Solids", "Arsenic"],
	}]);

	assertEquals(patternFits(job, solids), false);
	assertEquals(findMatchedPattern(job, [solids]).pattern, null);
});

Deno.test("patternEngine: wildcard matches a site and scores 1", () => {
	const annual: Pattern = {
		name: "Annual",
		code: "A",
		type_word: "Annual DW",
		require: [{ parameter: "*", sites: ["RWS-A"] }],
		date_format: "fixed",
	};
	const many = Array.from({ length: 20 }, (_, i) => `Param ${i}`);
	const job = makeJob("01/15/2026 10:00", [{
		site: "RWS-A",
		parameters: many,
	}]);
	const other = makeJob("01/15/2026 10:00", [{
		site: "EFA-2",
		parameters: ["pH"],
	}]);

	assertEquals(patternFits(job, annual), true);
	assertEquals(patternScore(job, annual), 1);
	assertEquals(patternFits(other, annual), false);
});

Deno.test("patternEngine: match text ignores case, ends and repeated spaces", () => {
	const job = makeJob("03/04/2026 09:33", [{
		site: "EFA -2",
		parameters: [
			"  total   suspended solids ",
			"CARBONACEOUS BIOCHEMICAL OXYGEN DEMAND",
			"Coliform, Fecal",
		],
	}]);
	assertEquals(findMatchedPattern(job, [daily]).pattern?.name, "Daily");
});

Deno.test("patternEngine: built-in names stay the same", () => {
	const job = makeJob("03/04/2026 09:33", [{
		site: "EFA-2",
		parameters: ["Coliform, Fecal"],
	}]);
	const named = generateNames(job, daily, pair);
	assertEquals(
		named.newExcelName,
		"2026-03-04 (D) Lab Report EF WWTP1 J8695-1.xlsx",
	);
	assertEquals(named.newPdfName, "2026-03-04 Lab EF Wed J8695-1.pdf");
	assertEquals(named.typeWord, "Daily");
});

Deno.test("patternEngine: quarter rewrites type_word in record and names", () => {
	const quarterly: Pattern = {
		name: "Quarterly",
		code: "Q",
		type_word: "Q1 MW",
		any: [{ parameter: "Chloride", sites: ["MWC-3"] }],
		date_format: "quarter",
	};
	const job = makeJob("08/06/2026 08:36", [{
		site: "MWC-3",
		parameters: ["Chloride"],
	}]);
	const named = generateNames(job, quarterly, pair);
	assertEquals(named.typeWord, "Q3 MW");
	assertEquals(
		named.newExcelName,
		"2026-08-06 (Q) Lab Report EF WWTP1 J8695-1.xlsx",
	);
	assertEquals(named.newPdfName, "2026-08-06 Lab EF Q3 J8695-1.pdf");
});

Deno.test("patternEngine: a template names the files and checks variables", () => {
	const job = makeJob("03/04/2026 09:33", [{
		site: "EFA-2",
		parameters: ["Coliform, Fecal"],
	}]);
	const templated: Pattern = {
		...daily,
		excel:
			"{{date}} ({{code}}) {{type_word}} {{lab}} {{plant}} J{{job}}.xlsx",
		pdf: "{{date}} {{type_word}} {{plant}} {{lab}} {{job}}.pdf",
	};
	const named = generateNames(job, templated, pair);
	assertEquals(
		named.newExcelName,
		"2026-03-04 (D) Daily EF WWTP1 J8695-1.xlsx",
	);
	assertEquals(
		named.newPdfName,
		"2026-03-04 Daily WWTP1 EF 8695-1.pdf",
	);

	const bad: Pattern = { ...daily, excel: "{{date}} {{typo}}.xlsx" };
	assertThrows(
		() => generateNames(job, bad, pair),
		Error,
		"unknown variable '{{typo}}'",
	);
});

Deno.test("patternEngine: unknown pattern uses X names and weekday helper works", () => {
	const job = makeJob("03/04/2026 09:33", [{
		site: "EFA-2",
		parameters: ["Coliform, Fecal"],
	}]);
	const named = generateNames(job, UNKNOWN_PATTERN, pair);
	assertEquals(
		named.newExcelName,
		"2026-03-04 (X) Lab Report EF WWTP1 J8695-1.xlsx",
	);
	assertEquals(named.newPdfName, "2026-03-04 Lab EF Unknown J8695-1.pdf");
	assertEquals(weekday("03/04/2026 09:33"), "Wed");
	assert(appliesOn(daily, "Wed"));
});
