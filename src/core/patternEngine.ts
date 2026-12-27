// src/core/patternEngine.ts
import { canonicalizeIdentifier } from "@egm/wtflib";
import type { FilePair, NamedFile, ParsedData } from "./types.ts";
import { renderTemplate, type TemplateValues } from "./nameTemplate.ts";

/** @description How the sample date shapes the generated names. */
export type DateFormat = "day_of_week" | "fixed" | "quarter";

/**
 * @description One match item: a parameter at one or more sites. The
 * parameter `"*"` means any parameter at those sites.
 */
export interface PatternItem {
	parameter: string;
	sites: string[];
}

/**
 * @description One naming pattern in the v2 pattern language. The match keys
 * are `require` (all items), `any` (one or more items) and `forbid` (no
 * items). List order in a file does not decide a match.
 */
export interface Pattern {
	name: string;
	code: string;
	type_word: string;
	require?: PatternItem[];
	any?: PatternItem[];
	forbid?: PatternItem[];
	date_format: DateFormat;
	/** Optional Excel name template, e.g. `{{date}} ({{code}}).xlsx`. */
	excel?: string;
	/** Optional PDF name template, e.g. `{{date}} Lab {{lab}}.pdf`. */
	pdf?: string;
}

/** @description The fallback pattern for a job that fits no pattern, or ties. */
export const UNKNOWN_PATTERN: Pattern = {
	name: "Unknown",
	code: "X",
	type_word: "Unknown",
	require: [],
	date_format: "fixed",
};

/** @description Default value of the `lab` template variable. */
export const DEFAULT_LAB = "EF";

/** @description Default value of the `plant` template variable. */
export const DEFAULT_PLANT = "WWTP1";

/** @description Values for template variables that a pattern cannot change yet. */
export interface NameContext {
	lab?: string;
	plant?: string;
}

/** @description Result of matching one job against a list of patterns. */
export interface MatchOutcome {
	/** The single best pattern, or null when nothing fits or the top score ties. */
	pattern: Pattern | null;
	/** Top score (0 when nothing fits). */
	score: number;
	/** Every pattern that fits, with its score. */
	fitted: Array<{ pattern: Pattern; score: number }>;
}

/**
 * @description Normalizes text for matching: trim ends, collapse repeated
 * spaces, ignore case.
 * @example
 * normalizeText("  Coliform,  Fecal "); // "coliform, fecal"
 */
export function normalizeText(value: string): string {
	return value.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * @description Normalizes a site for matching. Sites keep identifier
 * canonicalization on top of the text normalization.
 * @example
 * normalizeSite("EFA -2"); // "efa-2"
 */
export function normalizeSite(value: string): string {
	return canonicalizeIdentifier(normalizeText(value));
}

/**
 * @description Stable key for one item, used to count an item once and to
 * compare items across patterns.
 */
export function itemKey(item: PatternItem): string {
	const parameter = normalizeText(item.parameter);
	const sites = [...new Set(item.sites.map(normalizeSite))].sort();
	return `${parameter}@${sites.join(",")}`;
}

/**
 * @description True when `item.parameter` is the site wildcard `"*"`.
 */
export function isWildcard(item: PatternItem): boolean {
	return item.parameter.trim() === "*";
}

/**
 * @description Tests one item against one job. A named item needs a sample at
 * one of its sites with that parameter. A `"*"` item needs any measurement at
 * one of its sites.
 */
export function itemMatches(job: ParsedData, item: PatternItem): boolean {
	const sites = new Set(item.sites.map(normalizeSite));

	if (isWildcard(item)) {
		return job.samples.some((sample) =>
			sites.has(normalizeSite(sample.site)) &&
			sample.measurements.length > 0
		);
	}

	const parameter = normalizeText(item.parameter);
	return job.samples.some((sample) =>
		sites.has(normalizeSite(sample.site)) &&
		sample.measurements.some((m) =>
			normalizeText(m.parameter) === parameter
		)
	);
}

/**
 * @description A pattern fits when every `require` item is present, at least
 * one `any` item is present (if `any` is given), and no `forbid` item is
 * present.
 */
export function patternFits(job: ParsedData, pattern: Pattern): boolean {
	const require = pattern.require ?? [];
	if (!require.every((item) => itemMatches(job, item))) return false;

	const any = pattern.any ?? [];
	if (any.length > 0 && !any.some((item) => itemMatches(job, item))) {
		return false;
	}

	const forbid = pattern.forbid ?? [];
	if (forbid.some((item) => itemMatches(job, item))) return false;

	return true;
}

/**
 * @description Score for a fitting pattern: the number of distinct declared
 * `require` and `any` items that the job holds. A `"*"` item scores 1.
 */
export function patternScore(job: ParsedData, pattern: Pattern): number {
	const unique = new Map<string, PatternItem>();
	for (const item of [...(pattern.require ?? []), ...(pattern.any ?? [])]) {
		const key = itemKey(item);
		if (!unique.has(key)) unique.set(key, item);
	}

	let score = 0;
	for (const item of unique.values()) {
		if (itemMatches(job, item)) score++;
	}
	return score;
}

/**
 * @description Finds the pattern for one job. The fitting pattern with the
 * highest score wins. A tie, or no fitting pattern, returns `pattern: null`.
 * @intent Keeps the match rule in one pure place for the CLI, tests and any
 * future UI.
 */
export function findMatchedPattern(
	job: ParsedData,
	patterns: Pattern[],
): MatchOutcome {
	const fitted = patterns
		.filter((pattern) => patternFits(job, pattern))
		.map((pattern) => ({ pattern, score: patternScore(job, pattern) }));

	if (fitted.length === 0) {
		return { pattern: null, score: 0, fitted };
	}

	const top = Math.max(...fitted.map((f) => f.score));
	const winners = fitted.filter((f) => f.score === top);
	if (winners.length > 1) {
		return { pattern: null, score: top, fitted };
	}

	return { pattern: winners[0].pattern, score: top, fitted };
}

/**
 * @description Short weekday name ("Sat") for a sample date. Used only in PDF
 * names for codes D and S, never to pick a pattern.
 */
export function weekday(date: string): string {
	return new Date(date).toLocaleDateString("en-US", { weekday: "short" });
}

/**
 * @description Kept for callers of the old engine. In the v2 language the
 * weekday does not gate a match: patterns match by content only.
 */
export function appliesOn(_pattern: Pattern, _day: string): boolean {
	return true;
}

/**
 * @description Builds the names for one job from its pattern. A pattern may
 * give `excel` and `pdf` templates; without them the built-in names are used.
 * A bad or incomplete template throws an error.
 */
export function generateNames(
	job: ParsedData,
	pattern: Pattern,
	filePair: FilePair,
	context: NameContext = {},
): NamedFile {
	const hasPdf = Boolean(filePair.pdfName);
	const dateObj = new Date(job.sample_date);
	const dateStr = dateObj.toISOString().split("T")[0];
	const quarter = Math.ceil((dateObj.getMonth() + 1) / 3);
	const dayOfWeek = weekday(job.sample_date);

	let typeWord = pattern.type_word;
	if (pattern.date_format === "quarter") {
		// type_word holds a Q1 base; move it to the quarter of the sample date.
		typeWord = pattern.type_word.replace(/\bQ1\b/, `Q${quarter}`);
	}

	const jobSuffix = job.job_id.split("-").slice(1).join("-");
	const lab = context.lab ?? DEFAULT_LAB;
	const plant = context.plant ?? DEFAULT_PLANT;

	const values: TemplateValues = {
		date: dateStr,
		code: pattern.code,
		type_word: typeWord,
		lab,
		plant,
		job: jobSuffix,
	};

	let newExcelName: string;
	if (pattern.excel) {
		newExcelName = renderTemplate(pattern.excel, values);
	} else if (pattern.code === "X") {
		// An Unknown (X) job has no type word, so two such reports on the same
		// day would claim one destination; the job suffix keeps them apart,
		// the same way the PDF name already ends in J<suffix>.
		newExcelName =
			`${dateStr} (${pattern.code}) Lab Report ${lab} ${plant} J${jobSuffix}.xlsx`;
	} else {
		newExcelName =
			`${dateStr} (${pattern.code}) Lab Report ${lab} ${plant}.xlsx`;
	}

	let newPdfName: string | undefined = undefined;
	if (hasPdf) {
		if (pattern.pdf) {
			newPdfName = renderTemplate(pattern.pdf, values);
		} else {
			const pdfMiddlePart = pattern.code === "D" || pattern.code === "S"
				? dayOfWeek
				: pattern.code === "Q"
				? `Q${quarter}`
				: typeWord;
			newPdfName =
				`${dateStr} Lab ${lab} ${pdfMiddlePart} J${jobSuffix}.pdf`;
		}
	}

	return {
		newExcelName,
		typeCode: pattern.code,
		typeWord,
		reason: `Matched pattern: ${pattern.name}`,
		...(hasPdf && newPdfName ? { newPdfName } : {}),
	};
}
