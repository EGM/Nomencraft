import { dir } from "@cross/dir";
import { ensureDir } from "@std/fs";
import { join } from "@std/path";

/**
 * @description Ensures a value is not null or undefined, throwing with the given message otherwise.
 */
function ensure<T>(value: T | null | undefined, msg: string): T {
	if (value == null) throw new Error(msg);
	return value;
}

/**
 * @description Manages the application's configuration and pattern directories.
 * @intent Provides a centralized, OS-safe location for storing configuration and pattern files.
 * @see {@link createConfigDir}
 * @internal
 * @example
 * await configDir.init();
 * console.log(configDir.config);
 */
class ConfigDir {
	/** Absolute path to the config directory after initialization. */
	private _configDir: string | null = null;

	/** Absolute path to the patterns directory after initialization. */
	private _patternDir: string | null = null;

	private _whoopsDir: string | null = null;

	get config(): string {
		return ensure(
			this._configDir,
			"Config directory is not set. You must run `await configDir.init()`",
		);
	}

	get patterns(): string {
		return ensure(
			this._patternDir,
			"Pattern directory is not set. You must run `await configDir.init()`",
		);
	}

	get whoops(): string {
		return ensure(
			this._whoopsDir,
			"Undo directory is not set. You must run `await configDir.init()`",
		);
	}

	/** Path to the user config file that holds `@name` path values. */
	get configFile(): string {
		return join(this.config, "config.yaml");
	}

	/**
	 * @description Initializes the config and pattern directories, creating them if necessary.
	 */
	async init(): Promise<void> {
		const home = await dir("config");
		this._configDir = join(home, "Nomencraft");
		this._patternDir = join(this._configDir, "patterns");
		this._whoopsDir = join(this._configDir, "whoops");

		// Creating the patterns directory automatically creates the config directory
		await ensureDir(this._patternDir);
		await ensureDir(this._whoopsDir);
	}
}

// The real singleton used by the CLI. Call `await configDir.init()` first.
export const configDir = new ConfigDir();

/**
 * @description Creates a new isolated ConfigDir instance, primarily for testing.
 */
export function createConfigDir(): ConfigDir {
	return new ConfigDir();
}
