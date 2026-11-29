// src/components/Preflight.test.ts
import { assert, assertEquals } from "@std/assert";
import type { InputMap } from "../core/types.ts";
import { Preflight } from "./Preflight.ts";

function makeBoard(
	inputDir: string,
	outputDir: string,
	patternPath: string,
): InputMap {
	return new Map<string, unknown>([
		["inputDir", inputDir],
		["outputDir", outputDir],
		["patternPaths", [patternPath]],
	]);
}

function makeWorkspace() {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_tests" });
	const inputDir = `${dir}/in`;
	const outputDir = `${dir}/out`;
	Deno.mkdirSync(inputDir);
	Deno.mkdirSync(outputDir);
	const patternPath = `${dir}/patterns.yaml`;
	Deno.writeTextFileSync(patternPath, '- name: "Test"\n  code: "T"\n');
	return { dir, inputDir, outputDir, patternPath };
}

Deno.test("Preflight: passes when directories and pattern exist", async () => {
	const { inputDir, outputDir, patternPath } = makeWorkspace();
	const board = makeBoard(inputDir, outputDir, patternPath);

	const result = await new Preflight().process(board);

	assertEquals(result.success, true);
	if (result.success) {
		assertEquals(result.value, board);
	}
});

Deno.test("Preflight: fails before reading when input dir is missing", async () => {
	const { dir, outputDir, patternPath } = makeWorkspace();
	const errors: unknown[] = [];
	const component = new Preflight();
	component.addEventListener("error", (e) => {
		errors.push((e as CustomEvent).detail);
	});

	const result = await component.process(
		makeBoard(`${dir}/nope`, outputDir, patternPath),
	);

	assertEquals(result.success, false);
	if (!result.success) {
		assert(result.error.includes("Input directory does not exist"));
	}
	assertEquals(errors.length, 1);
});

Deno.test("Preflight: fails when output dir is missing", async () => {
	const { dir, inputDir, patternPath } = makeWorkspace();

	const result = await new Preflight().process(
		makeBoard(inputDir, `${dir}/nope`, patternPath),
	);

	assertEquals(result.success, false);
	if (!result.success) {
		assert(result.error.includes("Output directory does not exist"));
		assert(result.error.includes("does not create folders"));
	}
});

Deno.test("Preflight: fails when output path is a file", async () => {
	const { dir, inputDir, patternPath } = makeWorkspace();
	const filePath = `${dir}/out.txt`;
	Deno.writeTextFileSync(filePath, "not a folder");

	const result = await new Preflight().process(
		makeBoard(inputDir, filePath, patternPath),
	);

	assertEquals(result.success, false);
	if (!result.success) {
		assert(result.error.includes("Output directory is not a directory"));
	}
});

Deno.test("Preflight: fails when the pattern file is missing", async () => {
	const { dir, inputDir, outputDir } = makeWorkspace();

	const result = await new Preflight().process(
		makeBoard(inputDir, outputDir, `${dir}/nope.yaml`),
	);

	assertEquals(result.success, false);
	if (!result.success) {
		assert(result.error.includes("Pattern file does not exist"));
	}
});
