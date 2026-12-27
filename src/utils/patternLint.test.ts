// src/utils/patternLint.test.ts
import { assert, assertEquals } from "@std/assert";
import { type LintedPattern, lintPatterns } from "./patternLint.ts";
import { parsePatternDocument, readPatternFile } from "./validPattern.ts";
import type { Pattern } from "../core/patternEngine.ts";
import { fromFileUrl } from "@std/path";

function entry(
	name: string,
	pattern: Partial<Pattern>,
	index = 1,
	file = "test.yaml",
): LintedPattern {
	return {
		file,
		index,
		pattern: {
			name,
			code: "T",
			type_word: "Test",
			date_format: "fixed",
			...pattern,
		},
	};
}

const tss = { parameter: "Total Suspended Solids", sites: ["EFA-2"] };
const cbod = {
	parameter: "Carbonaceous Biochemical Oxygen Demand",
	sites: ["EFA-2"],
};
const fecal = { parameter: "Coliform, Fecal", sites: ["EFA-2"] };

Deno.test("patternLint: duplicate names across files are an error", () => {
	const result = lintPatterns([
		entry("Daily", { require: [tss, cbod] }, 1, "a.yaml"),
		entry("Daily", { require: [fecal] }, 2, "b.yaml"),
	]);
	assertEquals(result.errors.length, 1);
	assert(result.errors[0].includes("duplicate pattern name 'Daily'"));
	assert(result.errors[0].includes("a.yaml #1"));
	assert(result.errors[0].includes("b.yaml #2"));
});

Deno.test("patternLint: a rule that can never win is named with its winner", () => {
	const winner = entry("Daily", { require: [tss] }, 1, "a.yaml");
	const loser = entry(
		"Week",
		{ require: [tss], forbid: [fecal] },
		2,
		"a.yaml",
	);
	// Daily fits whenever Week fits (Daily needs only tss and has no forbid),
	// and scores at least as high. Week can never win.
	const result = lintPatterns([winner, loser]);
	assertEquals(result.errors.length, 1);
	assert(result.errors[0].includes("'Week'"));
	assert(result.errors[0].includes("can never win"));
	assert(result.errors[0].includes("'Daily'"));
});

Deno.test("patternLint: two identical rules always tie", () => {
	const result = lintPatterns([
		entry("A", { require: [tss] }, 1),
		entry("B", { require: [tss] }, 2),
	]);
	assertEquals(result.errors.length, 1);
	assert(result.errors[0].includes("always tie"));
	assert(result.errors[0].includes("'A'"));
	assert(result.errors[0].includes("'B'"));
});

Deno.test("patternLint: a require item in forbid can never fit", () => {
	const result = lintPatterns([
		entry("Bad", { require: [tss], forbid: [tss] }),
	]);
	assertEquals(result.errors.length, 1);
	assert(result.errors[0].includes("can never fit"));
	assert(result.errors[0].includes("'Total Suspended Solids'"));
});

Deno.test("patternLint: two rules that share an item are reported as a note", () => {
	const result = lintPatterns([
		entry("Daily", { require: [tss, cbod, fecal] }, 1),
		entry("Weekend", { require: [tss] }, 2),
	]);
	assertEquals(result.errors.length, 0);
	assertEquals(result.notes.length, 1);
	assert(result.notes[0].includes("'Daily'"));
	assert(result.notes[0].includes("'Weekend'"));
	assert(result.notes[0].includes("Total Suspended Solids"));
	assert(result.notes[0].includes("score decides"));
});

Deno.test("patternLint: shipped example patterns are clean", async () => {
	const root = new URL("../../examples/", import.meta.url);
	const entries: LintedPattern[] = [];
	for (const name of ["patterns.yaml", "outfall.yaml", "screwpress.yaml"]) {
		const data = await readPatternFile(fromFileUrl(new URL(name, root)));
		const parsed = parsePatternDocument(data, name);
		assert(parsed.ok, parsed.error);
		parsed.patterns!.forEach((pattern, i) => {
			entries.push({ pattern, file: name, index: i + 1 });
		});
	}

	const result = lintPatterns(entries);
	assertEquals(result.errors, []);
	// The one note is the Daily/Weekend shared TSS item on EFA-2.
	assert(
		result.notes.some((n) =>
			n.includes("'Daily'") && n.includes("'Weekend'") &&
			n.includes("Total Suspended Solids")
		),
	);
});
