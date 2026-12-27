// src/services/PatternService.ts
import { basename, join } from "@std/path";
import { BaseService } from "../core/BaseService.ts";
import type { InputMap, OutputMap, Result } from "../core/types.ts";
import { configDir } from "../utils/configDir.ts";
import { exists } from "@std/fs";
import {
	parsePatternDocument,
	readPatternFile,
	validatePatternFile,
} from "../utils/validPattern.ts";
import { resolvePatternFiles } from "../utils/resolvePatterns.ts";
import { type LintedPattern, lintPatterns } from "../utils/patternLint.ts";

export interface PatternServiceOptions {
	action: "list" | "info" | "validate" | "lint" | "add" | null;
	name?: string;
	file?: string;
	force: boolean;
}

export class PatternService extends BaseService {
	private patternsDir!: string;

	constructor(private options: PatternServiceOptions) {
		super("PatternService");
	}

	protected override async execute(): Promise<Result<InputMap, OutputMap>> {
		this.patternsDir = configDir.patterns;

		const { action, name, file, force } = this.options;

		switch (action) {
			case "list":
				return await this.listPatterns();

			case "info":
				if (!name) return this.fail("Missing pattern name", new Map());
				return await this.getPatternInfo(name);

			case "validate":
				if (!name) return this.fail("Missing pattern name", new Map());
				return await this.validatePattern(name);

			case "lint":
				if (!name) {
					return this.fail(
						"Missing pattern name or glob for lint (use '*' for every file)",
						new Map(),
					);
				}
				return await this.lintPatternFiles(name);

			case "add":
				if (!file) return this.fail("Missing file path", new Map());
				return await this.addPattern(file, force);

			default:
				return this.fail(`Unknown action: ${action}`, new Map());
		}
	}

	private async findAllPatternFiles(name: string): Promise<string[]> {
		const candidates = [`${name}.yaml`, `${name}.yml`, `${name}.json`];
		const results: string[] = [];

		for (const file of candidates) {
			const full = join(this.patternsDir, file);
			if (await exists(full)) {
				results.push(full);
			}
		}

		return results;
	}

	/**
	 * @description Finds the one pattern file for a name. Returns an error
	 * message when the name is missing or matches more than one file.
	 */
	private async singlePatternFile(
		name: string,
	): Promise<{ path: string } | { error: string }> {
		const matches = await this.findAllPatternFiles(name);

		if (matches.length === 0) {
			return { error: `Pattern '${name}' not found` };
		}

		if (matches.length > 1) {
			return {
				error: [
					`Multiple pattern files found for '${name}':`,
					...matches.map((m) => `  - ${basename(m)}`),
					"",
					"Clean up duplicates and try again.",
				].join("\n"),
			};
		}

		return { path: matches[0] };
	}

	private async listPatterns(): Promise<Result<InputMap, OutputMap>> {
		try {
			const names: string[] = [];

			for await (const entry of Deno.readDir(this.patternsDir)) {
				if (!entry.isFile) continue;

				if (
					entry.name.endsWith(".yaml") ||
					entry.name.endsWith(".yml") ||
					entry.name.endsWith(".json")
				) {
					const logical = basename(
						entry.name,
						entry.name.endsWith(".yaml")
							? ".yaml"
							: entry.name.endsWith(".yml")
							? ".yml"
							: ".json",
					);
					names.push(logical);
				}
			}

			const unique = [...new Set(names)];
			return this.ok(new Map([["patterns", unique]]));
		} catch (err) {
			return this.fail(
				err instanceof Error ? err.message : String(err),
				new Map(),
			);
		}
	}

	private async getPatternInfo(
		name: string,
	): Promise<Result<InputMap, OutputMap>> {
		const found = await this.singlePatternFile(name);
		if ("error" in found) return this.fail(found.error, new Map());

		try {
			const parsed = await readPatternFile(found.path);
			return this.ok(new Map([["pattern", parsed]]));
		} catch (err) {
			return this.fail(
				err instanceof Error ? err.message : String(err),
				new Map(),
			);
		}
	}

	private async validatePattern(
		name: string,
	): Promise<Result<InputMap, OutputMap>> {
		const found = await this.singlePatternFile(name);
		if ("error" in found) return this.fail(found.error, new Map());

		// A duplicate pattern name is an error here. The loader only warns and
		// keeps the first copy, because a run should not stop over it.
		const result = await validatePatternFile(found.path);
		if (!result.ok) {
			return this.fail(
				`Invalid pattern file:\n${result.error}`,
				new Map(),
			);
		}

		return this.ok(new Map([["message", "Pattern is valid"]]));
	}

	/**
	 * @description Lints one pattern file name or a glob of files. Read-only:
	 * it never edits a file.
	 */
	private async lintPatternFiles(
		spec: string,
	): Promise<Result<InputMap, OutputMap>> {
		let files: string[];
		try {
			files = await resolvePatternFiles(this.patternsDir, spec);
		} catch (err) {
			return this.fail(
				err instanceof Error ? err.message : String(err),
				new Map(),
			);
		}

		if (files.length === 0) {
			return this.fail(
				`No pattern file matches '${spec}' in ${this.patternsDir}`,
				new Map(),
			);
		}

		const entries: LintedPattern[] = [];
		const invalid: string[] = [];

		for (const file of files) {
			const label = basename(file);
			let data: unknown;
			try {
				data = await readPatternFile(file);
			} catch (err) {
				invalid.push(
					`Failed to parse '${label}': ${
						err instanceof Error ? err.message : String(err)
					}`,
				);
				continue;
			}

			const parsed = parsePatternDocument(data, label);
			if (!parsed.ok || !parsed.patterns) {
				invalid.push(parsed.error ?? `${label}: invalid`);
				continue;
			}

			parsed.patterns.forEach((pattern, i) => {
				entries.push({ pattern, file: label, index: i + 1 });
			});
		}

		if (invalid.length > 0) {
			return this.fail(
				`Invalid pattern file(s):\n${invalid.join("\n")}`,
				new Map(),
			);
		}

		const { errors, notes } = lintPatterns(entries);

		if (errors.length > 0) {
			return this.fail(
				[
					`Pattern lint found ${errors.length} error(s) in ${files.length} file(s):`,
					...errors.map((e) => `  - ${e}`),
					...(notes.length > 0
						? [
							`Notes (warnings only, ${notes.length}):`,
							...notes.map((n) => `  - ${n}`),
						]
						: []),
				].join("\n"),
				new Map(),
			);
		}

		const lines = [
			`Pattern lint: no errors in ${files.length} file(s), ${entries.length} pattern(s).`,
			...(notes.length > 0
				? [
					`Notes (warnings only, ${notes.length}):`,
					...notes.map((n) => `  - ${n}`),
				]
				: ["No problems found."]),
		];
		return this.ok(new Map([["message", lines.join("\n")]]));
	}

	private async addPattern(
		file: string,
		force: boolean,
	): Promise<Result<InputMap, OutputMap>> {
		try {
			const base = basename(file);
			const dest = join(this.patternsDir, base);

			const existsAlready = await exists(dest);

			if (!force && existsAlready) {
				return this.fail(
					`Pattern '${base}' already exists. Use --force to overwrite.`,
					new Map(),
				);
			}

			if (force && existsAlready) {
				await Deno.remove(dest);
			}

			await Deno.copyFile(file, dest);

			const message = existsAlready && force
				? `Pattern '${base}' overwritten`
				: `Pattern '${base}' added`;

			return this.ok(new Map([["message", message]]));
		} catch (err) {
			return this.fail(
				err instanceof Error ? err.message : String(err),
				new Map(),
			);
		}
	}
}
