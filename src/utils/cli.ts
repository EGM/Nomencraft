// src/utils/cli.ts
import { Command } from "@cliffy/command";
import { configDir } from "./configDir.ts";
import { configureLogger, LoggerOptions } from "../utils/logger.ts";
import { ControllerService } from "../services/ControllerService.ts";
import {
	PatternService,
	PatternServiceOptions,
} from "../services/PatternService.ts";
import { ConfigService } from "../services/ConfigService.ts";
import { UndoService } from "../services/UndoService.ts";
import { resolveMode } from "./cliMode.ts";

await configDir.init();

/** Prints a service result and sets the exit code on failure. */
function printResult(
	result: { success: true; value: Map<string, unknown> } | {
		success: false;
		error: string;
	},
) {
	if (!result.success) {
		console.error("❌ Failed:", result.error);
		Deno.exitCode = 1;
		return;
	}

	const message = result.value.get("message");
	const patterns = result.value.get("patterns");
	if (typeof message === "string") {
		console.log(message);
	} else if (Array.isArray(patterns)) {
		for (const name of patterns) console.log(name);
	} else {
		console.log(result.value);
	}
	console.log("✅ Action completed successfully");
}

// Sub command line interface for handling patterns
const patternCli = new Command()
	.description("The pattern subcommand to manage patterns")
	.option("-l, --list", "List all patterns")
	.option("-a, --add <file>", "Add a new pattern")
	.option(
		"-f, --force",
		"Force overwrite when adding a pattern with an existing name",
	)
	.option("-i, --info <name>", "Show pattern info")
	.option("-v, --validate <name>", "Validate a pattern file (v2 rules)")
	.option(
		"-L, --lint <name>",
		"Lint a pattern file or a glob like '*' (read-only)",
	)
	.globalOption(
		"--json",
		"Output logs in JSON format, otherwise simple format.",
		{ default: false },
	)
	.globalOption("-q, --quiet", "Only show errors", { default: false })
	.globalOption(
		"--log <log-filename:string>",
		"File to capture logging output to instead of console",
	)
	.action(async (options) => {
		const chosen = options.list
			? "list"
			: options.add
			? "add"
			: options.info
			? "info"
			: options.validate
			? "validate"
			: options.lint
			? "lint"
			: null;

		if (!chosen) {
			patternCli.showHelp();
			return;
		}

		const loggerOptions = {
			json: options.json,
			quiet: options.quiet,
			logFilename: options.log,
		} as const satisfies LoggerOptions;

		const patternOptions: PatternServiceOptions = {
			action: chosen,
			name: options.info || options.validate || options.lint,
			file: options.add,
			force: options.force || false,
		};

		configureLogger(loggerOptions);
		const patternService = new PatternService(patternOptions);
		const result = await patternService.run();
		printResult(result);
	});

// Sub command for undo
const undoCli = new Command()
	.description("Undo the last --copy or --move run (reads undo.json)")
	.option(
		"-y, --yes",
		"Apply the undo. Without it, show what would happen (dry run).",
		{ default: false },
	)
	.option("--dry-run", "Show what would happen (the default).", {
		default: false,
	})
	.globalOption(
		"--json",
		"Output logs in JSON format, otherwise simple format.",
		{ default: false },
	)
	.globalOption("-q, --quiet", "Only show errors", { default: false })
	.globalOption(
		"--log <log-filename:string>",
		"File to capture logging output to instead of console",
	)
	.action(async (options) => {
		const loggerOptions = {
			json: options.json,
			quiet: options.quiet,
			logFilename: options.log,
		} as const satisfies LoggerOptions;

		configureLogger(loggerOptions);
		const service = new UndoService({ yes: options.yes });
		const result = await service.run();
		printResult(result);
	});

// Sub command for named path values
const configSetCli = new Command()
	.description("Store a named path value")
	.arguments("<name:string> <value:string>")
	.action(async (_options, name, value) => {
		const service = new ConfigService({ action: "set", name, value });
		printResult(await service.run());
	});

const configGetCli = new Command()
	.description("Show one stored value")
	.arguments("<name:string>")
	.action(async (_options, name) => {
		const service = new ConfigService({ action: "get", name });
		printResult(await service.run());
	});

const configListCli = new Command()
	.description("List stored values")
	.action(async () => {
		const service = new ConfigService({ action: "list" });
		printResult(await service.run());
	});

const configCli = new Command()
	.description("Manage config values used as @name path shortcuts")
	.command("set", configSetCli)
	.command("get", configGetCli)
	.command("list", configListCli);

// Main command line interface

/**
 * @description The Nomencraft command tree: the main rename command, plus the
 * `pattern`, `undo` and `config` subcommands.
 * @example
 * await cli.parse(Deno.args);
 */
export const cli = new Command()
	.name("nomencraft")
	.description("Batch rename files based on lab data")
	.argument("<path:string>", "Directory to scan for files (default: .)", {
		default: ".",
	})
	.option(
		"-c, --copy",
		"Copy renamed files to --output-dir (last of --copy/--move wins)",
	)
	.option(
		"-m, --move",
		"Move renamed files to --output-dir (last of --copy/--move wins)",
	)
	.option(
		"-p, --pattern <pattern-name:string>",
		"Pattern name, or a glob like 'wwtp1_*' that loads every matching pattern file",
	)
	.option(
		"-o, --output-dir <path:string>",
		"Destination directory for --copy and --move, or @name from `nomencraft config set`",
	)
	.option(
		"--json",
		"Output logs in JSON format, otherwise simple format.",
		{ default: false },
	)
	.option("-q, --quiet", "Only show errors", { default: false })
	.option(
		"--log <log-filename:string>",
		"File to capture logging output to instead of console",
	)
	.action(async (options, path) => {
		if (Deno.args.length === 0) {
			cli.showHelp();
			return;
		}

		const mode = resolveMode(Deno.args);

		const loggerOptions = {
			json: options.json,
			quiet: options.quiet,
			logFilename: options.log,
		} as const satisfies LoggerOptions;

		configureLogger(loggerOptions);
		const controller = new ControllerService(
			{
				mode,
				pattern: options.pattern,
				outputDir: options.outputDir,
				logFilename: options.log,
			},
			path,
		);
		const result = await controller.run();
		if (!result.success) Deno.exitCode = 1;
	})
	.command("pattern", patternCli)
	.command("undo", undoCli)
	.command("config", configCli);
