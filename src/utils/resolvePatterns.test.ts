// src/utils/resolvePatterns.test.ts
import { assertEquals } from "@std/assert";
import { basename } from "@std/path";
import { resolvePatternFiles } from "./resolvePatterns.ts";

/**
 * @description Creates a temporary patterns directory holding the given files.
 */
function makePatternsDir(files: string[]): string {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_patterns" });
	for (const file of files) {
		Deno.writeTextFileSync(
			`${dir}/${file}`,
			'- name: "Test"\n  code: "T"\n',
		);
	}
	return dir;
}

Deno.test("resolvePatternFiles: exact name finds one file", async () => {
	const dir = makePatternsDir(["weekly.yaml", "WWTP1_Plant.yaml"]);

	const matches = await resolvePatternFiles(dir, "weekly");

	assertEquals(matches.map((path) => basename(path)), ["weekly.yaml"]);
});

Deno.test("resolvePatternFiles: glob finds every plant file, sorted", async () => {
	const dir = makePatternsDir([
		"WWTP1_Plant.yaml",
		"WWTP1_Outfall.yaml",
		"weekly.yaml",
		"notes.txt",
	]);

	const matches = await resolvePatternFiles(dir, "wwtp1_*");

	assertEquals(matches.map((path) => basename(path)), [
		"WWTP1_Outfall.yaml",
		"WWTP1_Plant.yaml",
	]);
});

Deno.test("resolvePatternFiles: glob may include the extension", async () => {
	const dir = makePatternsDir(["WWTP1_Plant.yml", "weekly.yaml"]);

	const matches = await resolvePatternFiles(dir, "wwtp1_*.YML");

	assertEquals(matches.map((path) => basename(path)), ["WWTP1_Plant.yml"]);
});

Deno.test("resolvePatternFiles: no match returns an empty list", async () => {
	const dir = makePatternsDir(["weekly.yaml"]);

	assertEquals(await resolvePatternFiles(dir, "wwtp2_*"), []);
});
