// src/services/ControllerService.ts
import { basename } from "@std/path";
import { GenerateNames } from "../components/GenerateNames.ts";
import { GenerateUndoFile } from "../components/GenerateUndoFile.ts";
import { ParseExcelFiles } from "../components/ParseExcelFiles.ts";
import { ReadFilePairs } from "../components/ReadFilePairs.ts";
import { BaseComponent } from "../core/BaseComponent.ts";
import { BaseService } from "../core/BaseService.ts";
import { createPipeline } from "../core/createPipeline.ts";
import {
	ControllerOptions,
	InputMap,
	OutputMap,
	Result,
} from "../core/types.ts";
import { configDir } from "../utils/configDir.ts";
import { resolvePatternFiles } from "../utils/resolvePatterns.ts";
import { ShowData } from "../components/ShowData.ts";
import { ActuateFiles } from "../components/ActuateFiles.ts";
import { Preflight } from "../components/Preflight.ts";
import { expandPathAlias, readConfigFile } from "../utils/configFile.ts";

/**
 * @name ControllerService
 * @class
 * @description Coordinates the full end‑to‑end processing workflow by constructing
 * the blackboard, assembling the pipeline, wiring component observers, and
 * executing the pipeline to completion.
 * @intent Acts as the top‑level orchestration layer for the system, ensuring that
 * components run in deterministic order, emit structured events, and produce a
 * unified Result for callers.
 * @see {@link createPipeline}
 * @example
 * ```ts
 * const svc = new ControllerService(options, "/path/to/dir");
 * const result = await svc.run();
 * ```
 */
export class ControllerService extends BaseService {
	/**
	 * @name constructor
	 * @constructor
	 * @param {ControllerOptions} options
	 * @param {string} path
	 * @access public
	 * @description Initializes ControllerService with the options provided to it.
	 */
	constructor(private options: ControllerOptions, private path: string) {
		super("ControllerService");
		configDir.init();
	}

	/**
	 * @name observeComponent
	 * @method
	 * @param {BaseComponent} component
	 * @access public
	 * @description Subscribes to lifecycle and diagnostic events emitted by a
	 * pipeline component and forwards them to the service’s logging system.
	 * @intent Provides centralized, consistent logging for every component in the
	 * pipeline, enabling traceability, debugging, and structured diagnostics.
	 */
	observeComponent(component: BaseComponent) {
		component.addEventListener("debug", (e: Event) => {
			const detail = (e as CustomEvent).detail;
			this.log("debug", JSON.stringify(detail));
		});

		component.addEventListener("info", (e: Event) => {
			const detail = (e as CustomEvent).detail;
			this.log("info", JSON.stringify(detail));
		});

		component.addEventListener("warning", (e: Event) => {
			const detail = (e as CustomEvent).detail;
			this.log("warn", JSON.stringify(detail));
		});

		component.addEventListener("error", (e: Event) => {
			const detail = (e as CustomEvent).detail;
			this.log("error", JSON.stringify(detail));
		});
	}

	/**
	 * @name execute
	 * @method
	 * @returns {Promise<Result<InputMap, OutputMap>>}
	 * @access protected
	 * @description Builds the blackboard, constructs the pipeline, attaches
	 * observers, executes the pipeline, and interprets the final Result.
	 * @intent Serves as the service’s main execution entry point, ensuring that
	 * pipeline results are normalized into the standard Result type and that
	 * failures propagate cleanly to callers.
	 */
	protected override async execute(): Promise<Result<InputMap, OutputMap>> {
		const board: InputMap = new Map();
		board.set("inputDir", this.path); //changed from "dirPath", to input
		board.set("mode", this.options.mode);

		let outputDir = this.options.outputDir ?? this.path;

		// `-o @name` expands to a folder stored with `nomencraft config set`.
		if (outputDir.startsWith("@")) {
			try {
				const values = await readConfigFile(configDir.configFile);
				outputDir = expandPathAlias(outputDir, values);
			} catch (err) {
				const message = err instanceof Error
					? err.message
					: String(err);
				this.log("error", message);
				return this.fail(message, board);
			}
		}

		board.set("outputDir", outputDir);

		if (!this.options.pattern) {
			const message = "No pattern given: use -p <pattern-name>";
			this.log("error", message);
			return this.fail(message, board);
		}

		const patternPaths = await resolvePatternFiles(
			configDir.patterns,
			this.options.pattern,
		);

		if (patternPaths.length === 0) {
			const message =
				`No pattern file matches '${this.options.pattern}' in ${configDir.patterns}`;
			this.log("error", message);
			return this.fail(message, board);
		}

		this.log(
			"debug",
			`Loading ${patternPaths.length} pattern file(s): ${
				patternPaths.map((path) => basename(path)).join(", ")
			}`,
		);

		board.set("patternPaths", patternPaths);

		const pipeline = createPipeline(
			new Preflight(),
			new ReadFilePairs(),
			new ParseExcelFiles(),
			new GenerateNames(),
			new GenerateUndoFile(),
			new ShowData(),
			new ActuateFiles(this.options.mode), //<-- Why does this have a parameter, when none of the other ones do?
		);

		pipeline.observeWith(this);

		const result = await pipeline.run(board);

		if (!result.success) {
			// propagate the blackboard state from the pipeline failure
			return this.fail(result.error, result.input);
		}

		return this.ok(result.value);
	}
}
