import type { DocFileMap } from "./types.ts";

/** Parse `deno doc --json` output and check its basic shape. */
export function parseDoc(raw: string): DocFileMap {
	const parsed = JSON.parse(raw);
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		typeof parsed.version !== "number" ||
		typeof parsed.nodes !== "object" ||
		parsed.nodes === null
	) {
		throw new Error("Unexpected deno doc JSON");
	}
	return parsed as DocFileMap;
}

/** True for project source files: `.ts`, no `_meta`, no tests or benches. */
export function shouldInclude(filePath: string): boolean {
	const p = filePath.replace(/\\/g, "/").toLowerCase();
	if (!p.endsWith(".ts")) return false;
	if (p.includes("/_meta/")) return false;
	if (p.includes(".test.") || p.includes(".bench.")) return false;
	return true;
}
