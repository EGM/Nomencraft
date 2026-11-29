// src/utils/cli.ts
import { Command } from "@cliffy/command";
import { configDir } from "./configDir.ts";
import { configureLogger, LoggerOptions } from "../utils/logger.ts";
import { ControllerService } from "../services/ControllerService.ts";
import {
	PatternService,
	PatternServiceOptions,
} from "../services/PatternService.ts";
import { resolveMode } from "./cliMode.ts";

await configDir.init();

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
	.option("-v, --validate <name>", "Validate pattern config")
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
		if (
			!options.list && !options.add && !options.info && !options.validate
		) {
			patternCli.showHelp();
			return;
		}

		const loggerOptions = {
			json: options.json,
			quiet: options.quiet,
			logFilename: options.log,
		} as const satisfies LoggerOptions;

		const patternOptions: PatternServiceOptions = {
			action: null,
			name: options.info || options.validate,
			file: options.add,
			force: options.force || false,
		};
		if (options.list) patternOptions.action = "list";
		else if (options.add) patternOptions.action = "add";
		else if (options.info) patternOptions.action = "info";
		else if (options.validate) patternOptions.action = "validate";

		configureLogger(loggerOptions);
		const patternService = new PatternService(patternOptions);
		const result = await patternService.run();
		if (!result.success) {
			console.error("❌ Failed:", result.error);
		} else {
			console.log(result.value);
			console.log("✅ Action completed successfully");
		}
	});

// Dumb thing I added:
const DenoDocLint = "\u{1F6C7}";
/** todo */
// deno-lint-ignore no-explicit-any
export type DenoDocLintIsDumb = any;
// Main command line interface

/** todo */
export const cli: DenoDocLintIsDumb = new Command()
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
		"Destination directory for --copy and --move",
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
	.command("pattern", patternCli);
