// src/services/ConfigService.test.ts
import { assert, assertEquals, assertThrows } from "@std/assert";
import { join } from "@std/path";
import { ConfigService } from "./ConfigService.ts";
import { expandPathAlias } from "../utils/configFile.ts";

Deno.test("ConfigService: set, get and list values", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_cfg" });
	const configFile = join(dir, "config.yaml");

	const set = await new ConfigService({
		action: "set",
		name: "out",
		value: ".",
		configFile,
	}).run();
	assert(set.success);
	assertEquals(set.value.get("message"), "out = .");

	const set2 = await new ConfigService({
		action: "set",
		name: "archive",
		value: "D:/Lab Archive",
		configFile,
	}).run();
	assert(set2.success);

	const get = await new ConfigService({
		action: "get",
		name: "out",
		configFile,
	})
		.run();
	assert(get.success);
	assertEquals(get.value.get("message"), ".");

	const list = await new ConfigService({ action: "list", configFile }).run();
	assert(list.success);
	assertEquals(
		list.value.get("message"),
		"archive = D:/Lab Archive\nout = .",
	);

	const missing = await new ConfigService({
		action: "get",
		name: "nope",
		configFile,
	}).run();
	assert(!missing.success);
	assert(missing.error.includes("'nope'"));
});

Deno.test("ConfigService: a name cannot hold '@' or spaces", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_cfg" });
	const configFile = join(dir, "config.yaml");
	const result = await new ConfigService({
		action: "set",
		name: "@bad name",
		value: ".",
		configFile,
	}).run();
	assert(!result.success);
	assert(result.error.includes("Invalid config name"));
});

Deno.test("expandPathAlias: @name expands, unknown names throw", () => {
	assertEquals(expandPathAlias("@out", { out: "." }), ".");
	assertEquals(expandPathAlias("plain/path", {}), "plain/path");
	assertThrows(
		() => expandPathAlias("@nope", { out: "." }),
		Error,
		"Unknown path variable '@nope'",
	);
	assertThrows(
		() => expandPathAlias("@", {}),
		Error,
		"Unknown path variable",
	);
});
