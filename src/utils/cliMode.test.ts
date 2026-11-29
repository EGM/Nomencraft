// src/utils/cliMode.test.ts
import { assertEquals } from "@std/assert";
import { resolveMode } from "./cliMode.ts";

Deno.test("resolveMode: no action flag means a dry run", () => {
	assertEquals(resolveMode([]), "dry-run");
	assertEquals(resolveMode(["."]), "dry-run");
	assertEquals(resolveMode([".", "-p", "patterns", "-o", "out"]), "dry-run");
});

Deno.test("resolveMode: --copy and --move select their own mode", () => {
	assertEquals(resolveMode(["--copy"]), "copy");
	assertEquals(resolveMode(["-c"]), "copy");
	assertEquals(resolveMode(["--move"]), "move");
	assertEquals(resolveMode(["-m"]), "move");
});

Deno.test("resolveMode: the last action flag wins", () => {
	assertEquals(resolveMode(["--copy", "--move"]), "move");
	assertEquals(resolveMode(["--move", "--copy"]), "copy");
	assertEquals(
		resolveMode(["filesIN", "-p", "patterns", "-c", "-o", "out", "-m"]),
		"move",
	);
});

Deno.test("resolveMode: values and '--' are not action flags", () => {
	assertEquals(resolveMode(["--pattern=copy"]), "dry-run");
	assertEquals(resolveMode(["--log=move.log"]), "dry-run");
	assertEquals(resolveMode(["--", "--move"]), "dry-run");
});
