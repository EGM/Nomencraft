// src/utils/patternLint.ts
import {
	isWildcard,
	itemKey,
	normalizeSite,
	type Pattern,
	type PatternItem,
} from "../core/patternEngine.ts";

/** @description One pattern loaded from one file. */
export interface LintedPattern {
	pattern: Pattern;
	file: string;
	/** 1-based position in the file's `patterns` list. */
	index: number;
}

/** @description Findings from a lint pass. Errors fail; notes only warn. */
export interface LintResult {
	errors: string[];
	notes: string[];
}

type ItemSet = {
	require: Set<string>;
	any: Set<string>;
	forbid: Set<string>;
	display: Map<string, string>;
};

function itemSets(pattern: Pattern): ItemSet {
	const display = new Map<string, string>();
	const collect = (items: PatternItem[] | undefined) => {
		const set = new Set<string>();
		for (const item of items ?? []) {
			const key = itemKey(item);
			set.add(key);
			if (!display.has(key)) {
				display.set(
					key,
					`'${item.parameter}' at ${item.sites.join(", ")}`,
				);
			}
		}
		return set;
	};
	const require = collect(pattern.require);
	const any = collect(pattern.any);
	const forbid = collect(pattern.forbid);
	return { require, any, forbid, display };
}

function scoreKeys(set: ItemSet): Set<string> {
	return new Set([...set.require, ...set.any]);
}

function isSubset(a: Set<string>, b: Set<string>): boolean {
	for (const value of a) if (!b.has(value)) return false;
	return true;
}

function intersects(a: Set<string>, b: Set<string>): boolean {
	for (const value of a) if (b.has(value)) return true;
	return false;
}

/**
 * @description True when every job that fits `b` also fits `a` and scores at
 * least as high on `a`. Then `b` can never win a match.
 */
function dominates(a: ItemSet, b: ItemSet): boolean {
	const scoreA = scoreKeys(a);
	const scoreB = scoreKeys(b);

	// Every item that can score for b can also score for a.
	if (!isSubset(scoreB, scoreA)) return false;

	// A fit for b is a fit for a.
	if (!isSubset(a.require, b.require)) return false;
	if (!isSubset(a.forbid, b.forbid)) return false;

	if (a.any.size === 0) return true;
	// A guaranteed held item: either b requires one of a's any items, or every
	// alternative b allows is also allowed by a.
	if (intersects(a.any, b.require)) return true;
	if (b.any.size > 0 && isSubset(b.any, a.any)) return true;

	return false;
}

function sameRules(a: ItemSet, b: ItemSet): boolean {
	return a.require.size === b.require.size &&
		a.any.size === b.any.size &&
		a.forbid.size === b.forbid.size &&
		isSubset(a.require, b.require) &&
		isSubset(a.any, b.any) &&
		isSubset(a.forbid, b.forbid);
}

function label(entry: LintedPattern): string {
	return `'${entry.pattern.name}' (${entry.file} #${entry.index})`;
}

/**
 * @description Lints loaded v2 patterns. It is read-only and never edits a
 * file.
 *
 * Errors: duplicate names, rules that always tie another rule, rules that can
 * never fit, and rules that can never win. Notes: pairs that share an item
 * (both can fit one job; score decides and a tie becomes (X)), wildcard items
 * on sites another pattern also tests, and repeated or redundant items inside
 * one pattern. The last group is the "trigger combination" warning: a
 * combination that adds nothing or is written twice.
 */
export function lintPatterns(entries: LintedPattern[]): LintResult {
	const errors: string[] = [];
	const notes: string[] = [];

	// 1. Duplicate names across all loaded files.
	const byName = new Map<string, LintedPattern[]>();
	for (const entry of entries) {
		const list = byName.get(entry.pattern.name) ?? [];
		list.push(entry);
		byName.set(entry.pattern.name, list);
	}
	for (const [name, list] of byName) {
		if (list.length > 1) {
			errors.push(
				`duplicate pattern name '${name}': ${
					list.map((entry) => `${entry.file} #${entry.index}`).join(
						", ",
					)
				}`,
			);
		}
	}

	const sets = entries.map((entry) => itemSets(entry.pattern));
	// Every normalized site each pattern tests, for the wildcard note.
	const testedSites = entries.map((entry) => {
		const sites = new Set<string>();
		for (const key of ["require", "any", "forbid"] as const) {
			for (const item of entry.pattern[key] ?? []) {
				for (const site of item.sites) sites.add(normalizeSite(site));
			}
		}
		return sites;
	});

	// 2. Problems inside one pattern.
	for (let i = 0; i < entries.length; i++) {
		const entry = entries[i];
		const set = sets[i];
		const name = `'${entry.pattern.name}' (${entry.file} #${entry.index})`;

		const conflict = [...set.require].filter((key) => set.forbid.has(key));
		for (const key of conflict) {
			errors.push(
				`${name}: item ${
					set.display.get(key)
				} is in both 'require' and 'forbid', so the pattern can never fit`,
			);
		}

		if (set.any.size > 0 && isSubset(set.any, set.forbid)) {
			errors.push(
				`${name}: every 'any' item is also in 'forbid', so the pattern can never fit`,
			);
		}

		// Repeated or redundant items: warn only.
		for (const key of ["require", "any", "forbid"] as const) {
			const seen = new Set<string>();
			for (const item of entry.pattern[key] ?? []) {
				const k = itemKey(item);
				if (seen.has(k)) {
					notes.push(
						`${name}: item ${
							set.display.get(k)
						} is listed more than once in '${key}'; it counts once`,
					);
				}
				seen.add(k);
			}
		}
		for (const key of set.require) {
			if (set.any.has(key)) {
				notes.push(
					`${name}: item ${
						set.display.get(key)
					} is in both 'require' and 'any'; it adds nothing to 'any' and scores once`,
				);
			}
		}
	}

	// 3. Problems and notes across pairs of patterns.
	for (let i = 0; i < entries.length; i++) {
		for (let j = i + 1; j < entries.length; j++) {
			const a = entries[i];
			const b = entries[j];
			const setA = sets[i];
			const setB = sets[j];

			if (sameRules(setA, setB)) {
				errors.push(
					`${label(a)} and ${
						label(b)
					} always tie: they declare the same items, so a job that fits one fits both with the same score and becomes (X)`,
				);
				continue;
			}

			if (dominates(setA, setB)) {
				errors.push(
					`${label(b)} can never win: whenever it fits, ${
						label(a)
					} also fits and scores at least as high`,
				);
			} else if (dominates(setB, setA)) {
				errors.push(
					`${label(a)} can never win: whenever it fits, ${
						label(b)
					} also fits and scores at least as high`,
				);
			}

			// Shared items: both rules can fit the same job.
			const keysA = scoreKeys(setA);
			const keysB = scoreKeys(setB);
			const shared = [...keysA].filter((key) => keysB.has(key));
			if (shared.length > 0) {
				const shown = shared.slice(0, 3).map((key) =>
					setA.display.get(key) ?? key
				).join("; ");
				const more = shared.length > 3
					? ` and ${shared.length - 3} more`
					: "";
				notes.push(
					`${label(a)} and ${label(b)} both declare ${
						shown + more
					}. A job can fit both; score decides, and a tie becomes (X)`,
				);
			}

			// Wildcard items on sites another pattern also tests.
			for (
				const [wildEntry, wildIndex, otherEntry, otherIndex] of [
					[a, i, b, j],
					[b, j, a, i],
				] as const
			) {
				const otherSites = testedSites[otherIndex];
				for (const key of ["require", "any", "forbid"] as const) {
					for (const item of wildEntry.pattern[key] ?? []) {
						if (!isWildcard(item)) continue;
						for (const site of item.sites) {
							if (!otherSites.has(normalizeSite(site))) continue;
							notes.push(
								`${
									label(wildEntry)
								} uses the wildcard '*' at site '${site}'; ${
									label(otherEntry)
								} also tests that site. The wildcard scores 1 no matter how many parameters are present`,
							);
						}
					}
				}
			}
		}
	}

	return { errors, notes };
}
