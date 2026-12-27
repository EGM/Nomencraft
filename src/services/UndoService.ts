// src/services/UndoService.ts
import { join } from "@std/path";
import { exists } from "@std/fs";
import { BaseService } from "../core/BaseService.ts";
import type { InputMap, OutputMap, Result } from "../core/types.ts";
import { configDir } from "../utils/configDir.ts";
import {
	applyUndoPlan,
	describeUndoOperation,
	planUndo,
	type UndoEntry,
} from "../utils/undo.ts";

export interface UndoServiceOptions {
	/** Apply the undo. Without it, only show the plan. */
	yes: boolean;
	/** Override the undo folder (used by tests). */
	undoDir?: string;
}

/**
 * @description Reverses the last real run. It reads `undo.json` from
 * `Nomencraft/whoops`, shows the plan, and only changes files when `yes` is
 * true. After a successful undo the file is renamed to `undo.done.json`, so a
 * second undo fails with a clear message instead of guessing.
 */
export class UndoService extends BaseService {
	constructor(private options: UndoServiceOptions) {
		super("UndoService");
	}

	protected override async execute(): Promise<Result<InputMap, OutputMap>> {
		const dir = this.options.undoDir ?? configDir.whoops;
		const undoPath = join(dir, "undo.json");
		const donePath = join(dir, "undo.done.json");

		if (!(await exists(undoPath))) {
			return this.fail(
				`No undo file found: ${undoPath}. Nothing to undo. (A real --copy or --move run writes it; a finished undo moves it to undo.done.json.)`,
				new Map(),
			);
		}

		let entries: UndoEntry[];
		try {
			const text = await Deno.readTextFile(undoPath);
			const parsed = JSON.parse(text);
			if (!Array.isArray(parsed)) {
				return this.fail(
					`Undo file is not a list: ${undoPath}`,
					new Map(),
				);
			}
			entries = parsed as UndoEntry[];
		} catch (err) {
			return this.fail(
				`Cannot read undo file ${undoPath}: ${
					err instanceof Error ? err.message : String(err)
				}`,
				new Map(),
			);
		}

		let plan;
		try {
			plan = await planUndo(entries);
		} catch (err) {
			return this.fail(
				err instanceof Error ? err.message : String(err),
				new Map(),
			);
		}

		if (plan.problems.length > 0) {
			return this.fail(
				[
					"Cannot undo; no files were changed:",
					...plan.problems.map((p) => `  - ${p}`),
				].join("\n"),
				new Map(),
			);
		}

		const lines = plan.operations.map((op) =>
			`UNDO ${describeUndoOperation(op)}`
		);
		if (plan.skipped > 0) {
			lines.push(`Skipped ${plan.skipped} noop entry(ies).`);
		}

		if (!this.options.yes) {
			lines.push(
				`Dry run: ${plan.operations.length} operation(s) would be undone. Run with --yes to apply.`,
			);
			return this.ok(new Map([["message", lines.join("\n")]]));
		}

		try {
			await applyUndoPlan(plan);
		} catch (err) {
			return this.fail(
				`Undo failed partway: ${
					err instanceof Error ? err.message : String(err)
				}. Check the files in ${undoPath}.`,
				new Map(),
			);
		}

		try {
			await Deno.rename(undoPath, donePath);
		} catch (err) {
			return this.fail(
				`Undo finished, but the undo file could not be marked done: ${
					err instanceof Error ? err.message : String(err)
				}`,
				new Map(),
			);
		}

		lines.push(`Undid ${plan.operations.length} operation(s).`);
		lines.push(`Marked the undo file done: ${donePath}`);
		return this.ok(new Map([["message", lines.join("\n")]]));
	}
}
