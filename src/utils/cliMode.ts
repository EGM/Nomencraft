// src/utils/cliMode.ts
import type { ControllerMode } from "../core/types.ts";

/** The flags that choose an actuation mode, mapped to the mode they choose. */
const MODE_FLAGS: Readonly<Record<string, ControllerMode>> = {
	"-c": "copy",
	"--copy": "copy",
	"-m": "move",
	"--move": "move",
};

/**
 * @description Picks the actuation mode from the raw CLI arguments.
 * @intent Lets `--copy` and `--move` override each other in the order they were
 * typed, which the parsed options object cannot express, and keeps dry-run as
 * the default when neither flag is given.
 * @example
 * resolveMode(["--move", "--copy"]); // "copy"
 * resolveMode(["--pattern", "patterns"]); // "dry-run"
 */
export function resolveMode(args: readonly string[]): ControllerMode {
	let mode: ControllerMode = "dry-run";

	for (const arg of args) {
		// Everything after a bare `--` is a positional argument, not a flag.
		if (arg === "--") break;
		mode = MODE_FLAGS[arg] ?? mode;
	}

	return mode;
}
