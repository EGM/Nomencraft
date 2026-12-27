// src/components/GenerateNames.ts
import { basename } from "@std/path";
import { BaseComponent } from "../core/BaseComponent.ts";
import {
	findMatchedPattern,
	generateNames,
	type Pattern,
	UNKNOWN_PATTERN,
} from "../core/patternEngine.ts";
import type {
	FilePair,
	InputMap,
	NamedFile,
	OutputMap,
	ParsedData,
	Result,
} from "../core/types.ts";
import {
	parsePatternDocument,
	readPatternFile,
} from "../utils/validPattern.ts";
import {
	describeDuplicate,
	findDuplicateSubmissions,
} from "../core/duplicateCheck.ts";

/**
 * @description Applies naming patterns to parsed job data and generates standardized filenames.
 * @intent Pipeline glue only. Matching and naming live in `patternEngine.ts`.
 */
export class GenerateNames extends BaseComponent {
	constructor() {
		super("GenerateNames");
	}

	override async process(
		input: InputMap,
	): Promise<Result<InputMap, OutputMap>> {
		this.started();

		try {
			const parsedList = input.get("parsedData");

			const patternPaths = input.get("patternPaths") as
				| string[]
				| undefined;
			const filePairs = input.get("filePairs") as FilePair[] | undefined;

			// Validate inputs
			if (!parsedList || !Array.isArray(parsedList)) {
				this.failed(
					"Missing or invalid 'parsedData' (must be ParsedData[])",
				);
			}

			if (parsedList.length === 0) {
				this.emitWarning(
					"No parsed data found. Skipping GenerateNames.",
				);
				input.set("namedFiles", []); // <-- valid output, not garbage
				this.finished();
				return { success: true, value: input };
			}

			if (
				!Array.isArray(patternPaths) || patternPaths.length === 0 ||
				patternPaths.some((path) => typeof path !== "string")
			) {
				this.failed(
					"Missing or invalid 'patternPaths' (must be string[])",
				);
			}

			if (
				!filePairs || !Array.isArray(filePairs) ||
				filePairs.length === 0
			) {
				this.failed(
					"Missing or invalid 'filePairs' (must be FilePair[])",
				);
			}

			if (filePairs.length !== parsedList.length) {
				this.failed(
					`Invariant broken: filePairs (${filePairs.length}) and parsedData (${parsedList.length}) must match 1:1`,
				);
			}

			this.emitDebug(
				`Received ${parsedList.length} ParsedData entries and ${filePairs.length} filePairs`,
			);

			const patterns = await this.loadPatterns(patternPaths as string[]);
			if (patterns.length === 0) {
				this.failed("No patterns loaded. Check pattern path.");
			}

			this.emitDebug(`Loaded ${patterns.length} patterns`);

			// Two jobs with one analyte at one site, sampled close in time: warn
			// so the user can check. The cause is not assumed.
			for (
				const hit of findDuplicateSubmissions(
					parsedList as ParsedData[],
				)
			) {
				this.emitWarning(describeDuplicate(hit));
			}

			const allNamedFiles: NamedFile[] = [];

			for (let i = 0; i < parsedList.length; i++) {
				const job = parsedList[i];
				const filePair = filePairs[i];

				// Hard invariant: job IDs must match
				if (filePair.jobId !== job.job_id) {
					this.failed(
						`Invariant broken: filePair.jobId (${filePair.jobId}) does not match parsed.job_id (${job.job_id})`,
					);
				}

				this.emitDebug(`Processing job ${job.job_id}`);

				const outcome = findMatchedPattern(job, patterns);
				let named: NamedFile;

				if (outcome.pattern) {
					const pattern = outcome.pattern;
					this.emitDebug(
						`Matched pattern '${pattern.name}' (${pattern.code}) for job ${job.job_id} with score ${outcome.score}`,
					);
					named = generateNames(job, pattern, filePair);
				} else {
					const winners = outcome.fitted
						.filter((f) => f.score === outcome.score)
						.map((f) => f.pattern.name);
					let reason: string;
					if (winners.length > 1) {
						const list = winners.map((name) => `'${name}'`).join(
							", ",
						);
						reason = `Ambiguous tie between ${list} (Unknown)`;
						this.emitWarning(
							`Ambiguous tie for job ${job.job_id} between ${list}. Using Unknown (X).`,
						);
					} else {
						reason = "No pattern matched (Unknown)";
						this.emitWarning(
							`No pattern matched for job ${job.job_id}. Using Unknown (X).`,
						);
					}
					named = {
						...generateNames(job, UNKNOWN_PATTERN, filePair),
						reason,
					};
				}

				allNamedFiles.push(named);
			}

			input.set("namedFiles", allNamedFiles);

			this.finished();
			return { success: true, value: input };
		} catch (err) {
			this.emitError({ failed: this.name, error: err });
			return { success: false, input, error: String(err) };
		}
	}

	/**
	 * @description Loads every pattern file in the given order and checks it
	 * with the v2 schema rules. A duplicate name is reported, and the loader
	 * keeps the first copy. A broken file stops the run.
	 */
	private async loadPatterns(
		patternPaths: string[],
	): Promise<Pattern[]> {
		const patterns: Pattern[] = [];
		const definedIn = new Map<string, string>();

		for (const patternPath of patternPaths) {
			for (const pattern of await this.loadPatternFile(patternPath)) {
				const previous = definedIn.get(pattern.name);
				if (previous) {
					this.emitWarning(
						`Pattern '${pattern.name}' is defined in both ${previous} and ${patternPath}; the first one wins.`,
					);
					continue;
				}
				definedIn.set(pattern.name, patternPath);
				patterns.push(pattern);
			}
		}

		return patterns;
	}

	private async loadPatternFile(
		patternPath: string,
	): Promise<Pattern[]> {
		let parsed: unknown;
		try {
			const stat = await Deno.stat(patternPath);
			if (!stat.isFile) {
				this.failed(`Pattern path is not a file: ${patternPath}`);
			}

			parsed = await readPatternFile(patternPath);
		} catch (err) {
			this.failed(
				`Failed to load patterns: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}

		const result = parsePatternDocument(parsed, basename(patternPath));
		if (!result.ok || !result.patterns) {
			this.failed(
				`Invalid pattern file:\n${result.error}`,
			);
		}

		return result.patterns;
	}
}
