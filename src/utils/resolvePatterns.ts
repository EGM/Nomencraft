// src/utils/resolvePatterns.ts
import { extname, globToRegExp, join } from "@std/path";

/** @description File extensions Nomencraft treats as pattern files. */
const PATTERN_EXTENSIONS = [".yaml", ".yml", ".json"];

/**
 * @description Expands a pattern spec into the pattern files it names.
 * @intent Lets `-p wwtp1_*` load `WWTP1_Plant.yaml` and `WWTP1_Outfall.yaml`
 * together, so one plant's patterns can be grouped by a shared name prefix.
 * @param {string} patternsDir Directory holding the pattern files.
 * @param {string} spec A pattern file name (`weekly`) or a glob (`wwtp1_*`).
 * @returns {Promise<string[]>} Matching files, sorted by path for stable order.
 * @example
 * await resolvePatternFiles(configDir.patterns, "wwtp1_*");
 */
export async function resolvePatternFiles(
	patternsDir: string,
	spec: string,
): Promise<string[]> {
	// A spec may or may not spell out the extension; both forms match.
	const specExt = extname(spec);
	const logicalSpec = PATTERN_EXTENSIONS.includes(specExt.toLowerCase())
		? spec.slice(0, spec.length - specExt.length)
		: spec;

	const matcher = globToRegExp(logicalSpec, { caseInsensitive: true });
	const matches: string[] = [];

	for await (const entry of Deno.readDir(patternsDir)) {
		if (!entry.isFile) continue;

		const fileExt = extname(entry.name);
		if (!PATTERN_EXTENSIONS.includes(fileExt.toLowerCase())) continue;

		const logical = entry.name.slice(0, entry.name.length - fileExt.length);
		if (!matcher.test(logical)) continue;

		matches.push(join(patternsDir, entry.name));
	}

	matches.sort((a, b) => a.localeCompare(b));
	return matches;
}
