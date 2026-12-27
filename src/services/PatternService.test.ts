// src/services/PatternService.test.ts
// deno-lint-ignore-file
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createConfigDir } from "../utils/configDir.ts";
import { ensureDir } from "@std/fs/ensure-dir";
import { join } from "@std/path";
import { writeFileSync } from "node:fs";
import { PatternServiceOptions } from "./PatternService.ts";

/**
 * @description Writes a file synchronously for test setup.
 */
function write(file: string, content: string) {
	writeFileSync(file, content);
}

Deno.test("PatternService: list, info, validate, add", async (t) => {
	// ------------------------------------------------------------
	// 1. Create isolated temp config directory (BRF_..._tests)
	// ------------------------------------------------------------
	const tempRoot = Deno.makeTempDirSync({
		prefix: "BRF_",
		suffix: "_tests",
	});

	// Create an isolated configDir instance
	const cfg = createConfigDir();
	cfg["_configDir"] = tempRoot;
	cfg["_patternDir"] = join(tempRoot, "patterns");
	await ensureDir(cfg.patterns);

	// ------------------------------------------------------------
	// 2. Patch the REAL configDir singleton BEFORE importing PatternService
	// ------------------------------------------------------------
	const realConfig = await import("../utils/configDir.ts");
	realConfig.configDir["_configDir"] = cfg["_configDir"];
	realConfig.configDir["_patternDir"] = cfg["_patternDir"];

	// ------------------------------------------------------------
	// 3. NOW import PatternService (so it sees the patched configDir)
	// ------------------------------------------------------------
	const { PatternService } = await import("./PatternService.ts");

	// Helper to create service instances
	function makeService(opts: PatternServiceOptions) {
		return new PatternService(opts);
	}

	// ------------------------------------------------------------
	// 4. Create sample patterns
	// ------------------------------------------------------------
	const yamlPath = join(cfg.patterns, "invoice.yaml");
	const ymlPath = join(cfg.patterns, "invoice.yml");
	const jsonPath = join(cfg.patterns, "invoice.json");

	write(yamlPath, `name: invoice\nversion: 1`);
	write(ymlPath, `name: invoice-yml\nversion: 2`);
	write(jsonPath, `{"name": "invoice-json", "version": 3}`);

	// ------------------------------------------------------------
	// 5. list()
	// ------------------------------------------------------------
	await t.step("list() returns deduplicated pattern names", async () => {
		const svc = makeService({ action: "list", force: false });
		const result = await svc.run();

		assert(result.success);
		assertEquals(result.value.get("patterns"), ["invoice"]);
	});

	// ------------------------------------------------------------
	// 6. info() fails when duplicates exist
	// ------------------------------------------------------------
	await t.step("info() fails when multiple pattern files exist", async () => {
		const svc = makeService({
			action: "info",
			name: "invoice",
			force: false,
		});
		const result = await svc.run();

		assert(!result.success);
		assertStringIncludes(result.error, "Multiple pattern files found");
		assertStringIncludes(result.error, "invoice.yaml");
		assertStringIncludes(result.error, "invoice.yml");
		assertStringIncludes(result.error, "invoice.json");
	});

	// ------------------------------------------------------------
	// 7. validate() fails when duplicates exist
	// ------------------------------------------------------------
	await t.step(
		"validate() fails when multiple pattern files exist",
		async () => {
			const svc = makeService({
				action: "validate",
				name: "invoice",
				force: false,
			});
			const result = await svc.run();

			assert(!result.success);
			assertStringIncludes(result.error, "Multiple pattern files found");
			assertStringIncludes(
				result.error,
				"Clean up duplicates and try again.",
			);
		},
	);

	// ------------------------------------------------------------
	// 8. add() copies a pattern file into patterns directory
	// ------------------------------------------------------------
	await t.step(
		"add() copies a pattern file into patterns directory",
		async () => {
			const tempFile = join(tempRoot, "newPattern.yaml");
			write(tempFile, `name: newPattern\nversion: 1`);

			const svc = makeService({
				action: "add",
				file: tempFile,
				force: false,
			});
			const result = await svc.run();

			assert(result.success);

			// Verify file exists in patterns dir
			const added = join(cfg.patterns, "newPattern.yaml");
			const stat = await Deno.stat(added);
			assert(stat.isFile);
		},
	);
});

Deno.test("PatternService: validate checks the v2 schema", async (t) => {
	const tempRoot = Deno.makeTempDirSync({
		prefix: "BRF_",
		suffix: "_tests",
	});

	const realConfig = await import("../utils/configDir.ts");
	realConfig.configDir["_configDir"] = tempRoot;
	realConfig.configDir["_patternDir"] = join(tempRoot, "patterns");
	await ensureDir(realConfig.configDir.patterns);

	const { PatternService } = await import("./PatternService.ts");

	function validate(name: string) {
		return new PatternService({ action: "validate", name, force: false })
			.run();
	}

	const good = `version: 2

patterns:
  - name: Daily
    code: D
    type_word: Daily
    require:
      - parameter: Coliform, Fecal
        sites: [EFA-2]
    date_format: day_of_week
`;
	write(join(realConfig.configDir.patterns, "good.yaml"), good);

	await t.step("a good v2 file passes", async () => {
		const result = await validate("good");
		assert(result.success);
		assertEquals(result.value.get("message"), "Pattern is valid");
	});

	await t.step("a misspelled key fails and names it", async () => {
		write(
			join(realConfig.configDir.patterns, "typo.yaml"),
			good.replace("date_format", "weekday"),
		);
		const result = await validate("typo");
		assert(!result.success);
		assertStringIncludes(result.error, "typo.yaml");
		assertStringIncludes(result.error, "pattern 'Daily'");
		assertStringIncludes(result.error, "key 'weekday'");
		assertStringIncludes(result.error, "unknown key");
		assertStringIncludes(result.error, "key 'date_format'");
		assertStringIncludes(result.error, "missing required key");
	});

	await t.step("a missing required key fails and names it", async () => {
		write(
			join(realConfig.configDir.patterns, "missing.yaml"),
			good.replace("    code: D\n", ""),
		);
		const result = await validate("missing");
		assert(!result.success);
		assertStringIncludes(result.error, "missing.yaml");
		assertStringIncludes(result.error, "pattern 'Daily'");
		assertStringIncludes(result.error, "key 'code'");
		assertStringIncludes(result.error, "missing required key");
	});

	await t.step("a bad item key and partial wildcard fail", async () => {
		write(
			join(realConfig.configDir.patterns, "bad.yaml"),
			good
				.replace("sites: [EFA-2]", "site: [EFA-2]")
				.replace("Coliform, Fecal", "Total*"),
		);
		const result = await validate("bad");
		assert(!result.success);
		assertStringIncludes(result.error, "bad.yaml");
		assertStringIncludes(result.error, "key 'require[0].site'");
		assertStringIncludes(result.error, "key 'require[0].sites'");
		assertStringIncludes(result.error, "key 'require[0].parameter'");
		assertStringIncludes(result.error, "partial wildcards");
	});

	await t.step("a template with an unknown variable fails", async () => {
		write(
			join(realConfig.configDir.patterns, "template.yaml"),
			good + `    excel: "{{date}} {{typo}}.xlsx"\n`,
		);
		const result = await validate("template");
		assert(!result.success);
		assertStringIncludes(result.error, "template.yaml");
		assertStringIncludes(result.error, "key 'excel'");
		assertStringIncludes(result.error, "{{typo}}");
	});

	await t.step("a duplicate name fails", async () => {
		write(
			join(realConfig.configDir.patterns, "dupe.yaml"),
			good.replace(
				"    date_format: day_of_week\n",
				"    date_format: day_of_week\n  - name: Daily\n    code: S\n    type_word: Daily\n    require:\n      - parameter: Total Suspended Solids\n        sites: [EFA-2]\n    date_format: day_of_week\n",
			),
		);
		const result = await validate("dupe");
		assert(!result.success);
		assertStringIncludes(result.error, "dupe.yaml");
		assertStringIncludes(result.error, "key 'name'");
		assertStringIncludes(result.error, "duplicate pattern name");
		assertStringIncludes(result.error, "pattern #1");
	});

	await t.step("a v1 list file fails with a clear message", async () => {
		write(
			join(realConfig.configDir.patterns, "old.yaml"),
			`- name: Daily\n  code: D\n`,
		);
		const result = await validate("old");
		assert(!result.success);
		assertStringIncludes(result.error, "old.yaml");
		assertStringIncludes(result.error, "the v1 list format is retired");
	});

	await t.step(
		"a require item in forbid fails lint as never fitting",
		async () => {
			write(
				join(realConfig.configDir.patterns, "conflict.yaml"),
				good +
					`    forbid:\n      - parameter: Coliform, Fecal\n        sites: [EFA-2]\n`,
			);
			const result = await new PatternService({
				action: "lint",
				name: "conflict",
				force: false,
			}).run();
			assert(!result.success);
			assertStringIncludes(result.error, "can never fit");
		},
	);
});

Deno.test("PatternService: lint reports names from both files and shadowed rules", async (t) => {
	const tempRoot = Deno.makeTempDirSync({
		prefix: "BRF_",
		suffix: "_tests",
	});

	const realConfig = await import("../utils/configDir.ts");
	realConfig.configDir["_configDir"] = tempRoot;
	realConfig.configDir["_patternDir"] = join(tempRoot, "patterns");
	await ensureDir(realConfig.configDir.patterns);

	const { PatternService } = await import("./PatternService.ts");

	const shadow = `version: 2

patterns:
  - name: Daily
    code: D
    type_word: Daily
    require:
      - parameter: Total Suspended Solids
        sites: [EFA-2]
    date_format: fixed
  - name: Week
    code: S
    type_word: Daily
    require:
      - parameter: Total Suspended Solids
        sites: [EFA-2]
    forbid:
      - parameter: Coliform, Fecal
        sites: [EFA-2]
    date_format: fixed
`;
	write(join(realConfig.configDir.patterns, "shadow.yaml"), shadow);

	await t.step("a shadowed rule names both rules", async () => {
		const result = await new PatternService({
			action: "lint",
			name: "shadow",
			force: false,
		}).run();
		assert(!result.success);
		assertStringIncludes(result.error, "'Week'");
		assertStringIncludes(result.error, "can never win");
		assertStringIncludes(result.error, "'Daily'");
	});

	await t.step(
		"duplicate names across files are reported with both files",
		async () => {
			write(
				join(realConfig.configDir.patterns, "other.yaml"),
				`version: 2\n\npatterns:\n  - name: Daily\n    code: D\n    type_word: Daily\n    require:\n      - parameter: Total Suspended Solids\n        sites: [EFA-2]\n    date_format: fixed\n`,
			);
			const result = await new PatternService({
				action: "lint",
				name: "*",
				force: false,
			}).run();
			assert(!result.success);
			assertStringIncludes(
				result.error,
				"duplicate pattern name 'Daily'",
			);
			assertStringIncludes(result.error, "shadow.yaml");
			assertStringIncludes(result.error, "other.yaml");
		},
	);
});
