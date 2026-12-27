// src/services/ConfigService.ts
import { BaseService } from "../core/BaseService.ts";
import type { InputMap, OutputMap, Result } from "../core/types.ts";
import { configDir } from "../utils/configDir.ts";
import { readConfigFile, writeConfigFile } from "../utils/configFile.ts";

export interface ConfigServiceOptions {
	action: "set" | "get" | "list";
	name?: string;
	value?: string;
	/** Override the config file path (used by tests). */
	configFile?: string;
}

/**
 * @description Manages named values stored in `Nomencraft/config.yaml`. The
 * values are used as `@name` path shortcuts, for example `-o @out`.
 */
export class ConfigService extends BaseService {
	constructor(private options: ConfigServiceOptions) {
		super("ConfigService");
	}

	protected override async execute(): Promise<Result<InputMap, OutputMap>> {
		const path = this.options.configFile ?? configDir.configFile;
		const { action, name, value } = this.options;

		try {
			if (action === "set") {
				if (!name) return this.fail("Missing config name", new Map());
				if (value === undefined) {
					return this.fail(
						`Missing value for config '${name}'`,
						new Map(),
					);
				}
				if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
					return this.fail(
						`Invalid config name '${name}': use letters, digits, dot, underscore or hyphen (no '@')`,
						new Map(),
					);
				}
				const values = await readConfigFile(path);
				values[name] = value;
				await writeConfigFile(path, values);
				return this.ok(new Map([["message", `${name} = ${value}`]]));
			}

			const values = await readConfigFile(path);

			if (action === "get") {
				if (!name) return this.fail("Missing config name", new Map());
				if (!(name in values)) {
					return this.fail(
						`Config value '${name}' is not set. Set it with: nomencraft config set ${name} <path>`,
						new Map(),
					);
				}
				return this.ok(new Map([["message", values[name]]]));
			}

			if (action === "list") {
				const names = Object.keys(values).sort();
				const message = names.length === 0
					? "No config values set."
					: names.map((key) => `${key} = ${values[key]}`).join("\n");
				return this.ok(new Map([["message", message]]));
			}

			return this.fail(`Unknown action: ${action}`, new Map());
		} catch (err) {
			return this.fail(
				err instanceof Error ? err.message : String(err),
				new Map(),
			);
		}
	}
}
