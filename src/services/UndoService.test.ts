// src/services/UndoService.test.ts
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { exists } from "@std/fs";
import { join } from "@std/path";
import { UndoService } from "./UndoService.ts";
import type { UndoEntry } from "../utils/undo.ts";

async function setup(entries: UndoEntry[]) {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_undo" });
	await Deno.writeTextFile(
		join(dir, "undo.json"),
		JSON.stringify(entries, null, 2),
	);
	return dir;
}

Deno.test("UndoService: dry run shows the plan and changes nothing", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_undo" });
	const inFile = join(dir, "in", "a.xlsx");
	const outFile = join(dir, "out", "new.xlsx");
	await Deno.mkdir(join(dir, "in"));
	await Deno.mkdir(join(dir, "out"));
	await Deno.writeTextFile(outFile, "moved");

	const undoDir = await setup([{
		action: "move",
		excel: { from: outFile, to: inFile },
		file: { excelSource: inFile },
	}]);

	const result = await new UndoService({ yes: false, undoDir }).run();
	assert(result.success);
	const message = result.value.get("message") as string;
	assertStringIncludes(message, "UNDO move");
	assertStringIncludes(message, "Dry run");
	assert(await exists(outFile));
	assertEquals(await exists(inFile), false);
	assert(await exists(join(undoDir, "undo.json")));
});

Deno.test("UndoService: --yes moves files back and a second undo fails cleanly", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_undo" });
	const inA = join(dir, "in", "a.xlsx");
	const inB = join(dir, "in", "b.pdf");
	const outA = join(dir, "out", "new.xlsx");
	const outB = join(dir, "out", "new.pdf");
	await Deno.mkdir(join(dir, "in"));
	await Deno.mkdir(join(dir, "out"));
	await Deno.writeTextFile(outA, "excel");
	await Deno.writeTextFile(outB, "pdf");

	const undoDir = await setup([
		{
			action: "move",
			excel: { from: outA, to: inA },
			pdf: { from: outB, to: inB },
			file: { excelSource: inA, pdfSource: inB },
		},
	]);

	const result = await new UndoService({ yes: true, undoDir }).run();
	assert(result.success);
	assert(await exists(inA));
	assert(await exists(inB));
	assertEquals(await exists(outA), false);
	assertEquals(await exists(outB), false);
	assertEquals(await exists(join(undoDir, "undo.json")), false);
	assert(await exists(join(undoDir, "undo.done.json")));

	const second = await new UndoService({ yes: true, undoDir }).run();
	assert(!second.success);
	assertStringIncludes(second.error, "No undo file found");
});

Deno.test("UndoService: --yes deletes copies when the original still exists", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_undo" });
	const original = join(dir, "in", "a.xlsx");
	const copy = join(dir, "out", "new.xlsx");
	await Deno.mkdir(join(dir, "in"));
	await Deno.mkdir(join(dir, "out"));
	await Deno.writeTextFile(original, "original");
	await Deno.writeTextFile(copy, "copy");

	const undoDir = await setup([{
		action: "delete",
		excel: { from: copy },
		file: { excelSource: original },
	}]);

	const result = await new UndoService({ yes: true, undoDir }).run();
	assert(result.success);
	assertEquals(await exists(copy), false);
	assert(await exists(original));
});

Deno.test("UndoService: a missing file stops every change and names it", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_undo" });
	const inB = join(dir, "in", "b.xlsx");
	const outB = join(dir, "out", "b.xlsx");
	await Deno.mkdir(join(dir, "in"));
	await Deno.mkdir(join(dir, "out"));
	await Deno.writeTextFile(outB, "b");
	const missing = join(dir, "out", "gone.xlsx");

	const undoDir = await setup([
		{
			action: "move",
			excel: { from: outB, to: inB },
			file: { excelSource: inB },
		},
		{
			action: "move",
			excel: { from: missing, to: join(dir, "in", "gone.xlsx") },
			file: { excelSource: join(dir, "in", "gone.xlsx") },
		},
	]);

	const result = await new UndoService({ yes: true, undoDir }).run();
	assert(!result.success);
	assertStringIncludes(result.error, "no files were changed");
	assertStringIncludes(result.error, "missing");
	assert(await exists(outB));
	assertEquals(await exists(inB), false);
	assert(await exists(join(undoDir, "undo.json")));
});
