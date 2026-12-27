// src/utils/validPattern.ts
import { parse } from "@std/yaml";
import { basename } from "@std/path";
import type {
	DateFormat,
	Pattern,
	PatternItem,
} from "../core/patternEngine.ts";
import { templateError } from "../core/nameTemplate.ts";

/**
 * @description Keys a pattern may have in a v2 pattern file. Mirrors
 * `schemas/patterns.schema.json`; unknown keys are errors.
 */
const PATTERN_KEYS = [
	"name",
	"code",
	"type_word",
	"require",
	"any",
	"forbid",
	"date_format",
	"excel",
	"pdf",
] as const;

/**
 * @description Keys an item may have. Mirrors `schemas/patterns.schema.json`.
 */
const ITEM_KEYS = ["parameter", "sites"] as const;

/**
 * @description Allowed values for `date_format`.
 */
const DATE_FORMATS: readonly DateFormat[] = [
	"day_of_week",
	"fixed",
	"quarter",
];

/**
 * @description Checks one pattern file against the v2 rules in
 * `schemas/patterns.schema.json`.
 *
 * Duplicate pattern names are an error here. The loader also refuses a broken
 * file, so `validate`, `lint` and a real run all apply one set of rules.
 *
 * @intent Report every problem in one pass, with the file, the pattern and the
 * key that is wrong.
 * @param {unknown} data Parsed pattern file (a YAML or JSON value).
 * @param {string} fileLabel File name shown in each message.
 * @returns {string[]} One message per problem. Empty means the file is valid.
 */
export function validatePatternDocument(
	data: unknown,
	fileLabel: string,
): string[] {
	const errors: string[] = [];

	if (!isRecord(data)) {
		errors.push(
			`${fileLabel}: the file must be a mapping with version: 2 and a patterns: list (the v1 list format is retired)`,
		);
		return errors;
	}

	for (const key of Object.keys(data)) {
		if (key !== "version" && key !== "patterns") {
			errors.push(
				`${fileLabel}: top-level key '${key}': unknown key. Allowed keys: version, patterns`,
			);
		}
	}

	if (!("version" in data)) {
		errors.push(
			`${fileLabel}: top-level key 'version': missing required key`,
		);
	} else if (data.version !== 2) {
		errors.push(
			`${fileLabel}: top-level key 'version': must be 2 (v1 is retired)`,
		);
	}

	if (!("patterns" in data)) {
		errors.push(
			`${fileLabel}: top-level key 'patterns': missing required key`,
		);
		return errors;
	}

	if (!Array.isArray(data.patterns)) {
		errors.push(`${fileLabel}: top-level key 'patterns': must be a list`);
		return errors;
	}

	if (data.patterns.length === 0) {
		errors.push(
			`${fileLabel}: top-level key 'patterns': the list is empty`,
		);
		return errors;
	}

	const seenNames = new Map<string, number>();

	for (let i = 0; i < data.patterns.length; i++) {
		const entry = data.patterns[i];
		const index = i + 1;

		if (!isRecord(entry)) {
			errors.push(
				`${fileLabel}: pattern #${index}: must be a mapping with keys`,
			);
			continue;
		}

		const name = typeof entry.name === "string" && entry.name.trim() !== ""
			? entry.name
			: undefined;
		const where = name ? `pattern '${name}'` : `pattern #${index}`;
		const fail = (key: string, message: string) => {
			errors.push(`${fileLabel}: ${where}, key '${key}': ${message}`);
		};

		// Unknown keys first: a typo is the most common mistake.
		for (const key of Object.keys(entry)) {
			if (!PATTERN_KEYS.includes(key as typeof PATTERN_KEYS[number])) {
				fail(
					key,
					`unknown key. Allowed keys: ${PATTERN_KEYS.join(", ")}`,
				);
			}
		}

		if (!("name" in entry)) {
			fail("name", "missing required key");
		} else if (name === undefined) {
			fail("name", "must be a non-empty string");
		} else {
			const first = seenNames.get(name);
			if (first !== undefined) {
				fail("name", `duplicate pattern name (also pattern #${first})`);
			} else {
				seenNames.set(name, index);
			}
		}

		if (!("code" in entry)) {
			fail("code", "missing required key");
		} else if (typeof entry.code !== "string" || entry.code === "") {
			fail("code", "must be a non-empty string");
		} else if (/\s/.test(entry.code)) {
			fail("code", "must not contain whitespace");
		}

		if (!("type_word" in entry)) {
			fail("type_word", "missing required key");
		} else if (
			typeof entry.type_word !== "string" || entry.type_word === ""
		) {
			fail("type_word", "must be a non-empty string");
		}

		if (!("date_format" in entry)) {
			fail("date_format", "missing required key");
		} else if (
			typeof entry.date_format !== "string" ||
			!DATE_FORMATS.includes(entry.date_format as DateFormat)
		) {
			fail(
				"date_format",
				`must be one of: ${DATE_FORMATS.join(", ")}`,
			);
		}

		if (!("require" in entry) && !("any" in entry)) {
			fail(
				"require",
				"a pattern needs at least one of 'require' or 'any'",
			);
		}

		for (const key of ["require", "any", "forbid"] as const) {
			if (!(key in entry)) continue;
			validateItemList(entry[key], key, fail);
		}

		for (const key of ["excel", "pdf"] as const) {
			if (!(key in entry)) continue;
			const value = entry[key];
			if (typeof value !== "string" || value.trim() === "") {
				fail(key, "must be a non-empty template string");
				continue;
			}
			const error = templateError(value);
			if (error) fail(key, error);
		}
	}

	return errors;
}

/**
 * @description Checks one `require`, `any` or `forbid` list.
 */
function validateItemList(
	value: unknown,
	key: string,
	fail: (key: string, message: string) => void,
): void {
	if (!Array.isArray(value)) {
		fail(key, "must be a list of items");
		return;
	}
	if (value.length === 0) {
		fail(key, "must hold at least one item");
		return;
	}

	for (let i = 0; i < value.length; i++) {
		const prefix = `${key}[${i}]`;
		const item = value[i];

		if (!isRecord(item)) {
			fail(prefix, "must be a mapping with keys parameter and sites");
			continue;
		}

		for (const itemKey of Object.keys(item)) {
			if (!ITEM_KEYS.includes(itemKey as typeof ITEM_KEYS[number])) {
				fail(
					`${prefix}.${itemKey}`,
					"unknown key. Allowed keys: parameter, sites",
				);
			}
		}

		if (!("parameter" in item)) {
			fail(`${prefix}.parameter`, "missing required key");
		} else if (
			typeof item.parameter !== "string" || item.parameter.trim() === ""
		) {
			fail(`${prefix}.parameter`, "must be a non-empty string");
		} else if (
			item.parameter.includes("*") && item.parameter.trim() !== "*"
		) {
			fail(
				`${prefix}.parameter`,
				"only the full value '*' is allowed as a wildcard; partial wildcards are not",
			);
		}

		if (!("sites" in item)) {
			fail(`${prefix}.sites`, "missing required key");
		} else if (!Array.isArray(item.sites)) {
			fail(`${prefix}.sites`, "must be a list of site names");
		} else if (item.sites.length === 0) {
			fail(`${prefix}.sites`, "must hold at least one site");
		} else {
			const seen = new Set<string>();
			for (let s = 0; s < item.sites.length; s++) {
				const site = item.sites[s];
				if (typeof site !== "string" || site.trim() === "") {
					fail(`${prefix}.sites[${s}]`, "must be a non-empty string");
					continue;
				}
				const normalized = site.replace(/\s+/g, " ").trim()
					.toLowerCase();
				if (seen.has(normalized)) {
					fail(`${prefix}.sites[${s}]`, `duplicate site '${site}'`);
				}
				seen.add(normalized);
			}
		}
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @description Result of parsing and validating a pattern file.
 */
export interface PatternParseResult {
	ok: boolean;
	patterns?: Pattern[];
	error?: string;
}

/**
 * @description Validates and converts a parsed pattern file into `Pattern`
 * objects. Returns every error in one message when the file is invalid.
 */
export function parsePatternDocument(
	data: unknown,
	fileLabel: string,
): PatternParseResult {
	const errors = validatePatternDocument(data, fileLabel);
	if (errors.length > 0) {
		return { ok: false, error: errors.join("\n") };
	}

	const doc = data as { version: number; patterns: Pattern[] };
	return { ok: true, patterns: doc.patterns };
}

/**
 * @description Reads and parses a YAML or JSON pattern file on disk.
 */
export async function readPatternFile(filePath: string): Promise<unknown> {
	const text = await Deno.readTextFile(filePath);
	return filePath.toLowerCase().endsWith(".json")
		? JSON.parse(text)
		: parse(text);
}

/**
 * @description Result of validating a pattern file on disk.
 */
export interface PatternValidationResult {
	/** Whether the pattern file is valid. */
	ok: boolean;

	/** Error message if validation failed. */
	error?: string;
}

/**
 * @description Validates a YAML or JSON pattern file on disk against the v2
 * pattern rules.
 */
export async function validatePatternFile(
	filePath: string,
): Promise<PatternValidationResult> {
	let data: unknown;
	try {
		data = await readPatternFile(filePath);
	} catch (err) {
		return {
			ok: false,
			error: `Failed to parse '${basename(filePath)}': ${
				err instanceof Error ? err.message : String(err)
			}`,
		};
	}

	const result = parsePatternDocument(data, basename(filePath));
	return result.ok ? { ok: true } : { ok: false, error: result.error };
}
