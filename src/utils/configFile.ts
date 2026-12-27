// src/utils/configFile.ts
import { parse, stringify } from "@std/yaml";

/**
 * @description Reads the user config file (`Nomencraft/config.yaml`) as a
 * flat map of name to text value. A missing file is an empty map.
 */
export async function readConfigFile(
	path: string,
): Promise<Record<string, string>> {
	let text: string;
	try {
		text = await Deno.readTextFile(path);
	} catch (err) {
		if (err instanceof Deno.errors.NotFound) return {};
		throw err;
	}

	if (text.trim() === "") return {};

	const data = parse(text);
	if (typeof data !== "object" || data === null || Array.isArray(data)) {
		throw new Error(
			`Config file must be a mapping of names to values: ${path}`,
		);
	}

	const values: Record<string, string> = {};
	for (const [key, value] of Object.entries(data)) {
		if (typeof value !== "string") {
			throw new Error(
				`Config value '${key}' must be text in ${path}`,
			);
		}
		values[key] = value;
	}
	return values;
}

/**
 * @description Writes the user config file as a YAML mapping.
 */
export async function writeConfigFile(
	path: string,
	values: Record<string, string>,
): Promise<void> {
	const sorted: Record<string, string> = {};
	for (const key of Object.keys(values).sort()) {
		sorted[key] = values[key];
	}
	await Deno.writeTextFile(path, stringify(sorted));
}

/**
 * @description Expands an `@name` path value with the stored config values.
 * Any value that does not start with `@` is returned as is. An unknown name
 * throws an error that names it.
 * @example
 * expandPathAlias("@out", { out: "." }); // "."
 * expandPathAlias("@out", {}); // throws: Unknown path variable '@out'
 */
export function expandPathAlias(
	raw: string,
	values: Record<string, string>,
): string {
	if (!raw.startsWith("@")) return raw;

	const name = raw.slice(1);
	if (name === "" || !(name in values)) {
		throw new Error(
			`Unknown path variable '@${name}': no config value '${name}' is set. Set it with: nomencraft config set ${name} <path>`,
		);
	}
	return values[name];
}
