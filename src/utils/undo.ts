// src/utils/undo.ts
import { dirname } from "@std/path";
import { exists } from "@std/fs";
import { movePath } from "./movePath.ts";

/** @description One path pair in an undo entry. */
export interface UndoPath {
	from: string;
	to?: string;
}

/** @description One entry written to `undo.json` by FileService. */
export interface UndoEntry {
	action: string;
	excel: UndoPath;
	pdf?: UndoPath;
	file?: {
		excelSource?: string;
		pdfSource?: string;
		[key: string]: unknown;
	};
}

/** @description One planned filesystem operation. */
export interface UndoOperation {
	entryIndex: number;
	kind: "move" | "delete";
	from: string;
	to?: string;
}

/** @description Result of checking an undo file before touching the disk. */
export interface UndoPlan {
	operations: UndoOperation[];
	problems: string[];
	skipped: number;
}

/**
 * @description Checks every undo entry and builds the plan. Nothing is changed
 * here. If any entry has a problem, `problems` lists it and the caller must
 * stop. Operations run in reverse entry order, so the last change is undone
 * first.
 * @intent Undo never guesses: a missing file or an occupied destination stops
 * the whole undo before any file moves.
 */
export async function planUndo(entries: UndoEntry[]): Promise<UndoPlan> {
	const operations: UndoOperation[] = [];
	const problems: string[] = [];
	let skipped = 0;

	// Check in reverse order so the plan matches the apply order.
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		const index = i + 1;

		if (entry.action === "noop") {
			skipped++;
			continue;
		}

		const pairs: Array<[string, UndoPath]> = [["Excel", entry.excel]];
		if (entry.pdf) pairs.push(["PDF", entry.pdf]);

		if (entry.action === "move") {
			for (const [label, pair] of pairs) {
				if (!pair?.from) {
					problems.push(
						`entry #${index} (${label}): missing source path`,
					);
					continue;
				}
				if (!pair.to) {
					problems.push(
						`entry #${index} (${label}): missing destination path for ${pair.from}`,
					);
					continue;
				}
				if (!(await exists(pair.from))) {
					problems.push(
						`entry #${index} (${label}): file to undo is missing: ${pair.from}`,
					);
					continue;
				}
				if (await exists(pair.to)) {
					problems.push(
						`entry #${index} (${label}): original path is occupied: ${pair.to}`,
					);
					continue;
				}
				if (!(await exists(dirname(pair.to)))) {
					problems.push(
						`entry #${index} (${label}): original folder is missing: ${pair.to}`,
					);
					continue;
				}
				operations.push({
					entryIndex: index,
					kind: "move",
					from: pair.from,
					to: pair.to,
				});
			}
		} else if (entry.action === "delete") {
			for (const [label, pair] of pairs) {
				if (!pair?.from) {
					problems.push(
						`entry #${index} (${label}): missing copy path`,
					);
					continue;
				}
				if (!(await exists(pair.from))) {
					problems.push(
						`entry #${index} (${label}): copy to remove is missing: ${pair.from}`,
					);
					continue;
				}
				const original = label === "Excel"
					? entry.file?.excelSource
					: entry.file?.pdfSource;
				if (!original) {
					problems.push(
						`entry #${index} (${label}): original path is not recorded in the undo entry`,
					);
					continue;
				}
				if (!(await exists(original))) {
					problems.push(
						`entry #${index} (${label}): original file is missing, so the copy is kept: ${original}`,
					);
					continue;
				}
				operations.push({
					entryIndex: index,
					kind: "delete",
					from: pair.from,
				});
			}
		} else {
			problems.push(
				`entry #${index}: unknown undo action '${entry.action}'`,
			);
		}
	}

	return { operations, problems, skipped };
}

/**
 * @description Applies a checked undo plan. Call only when `plan.problems` is
 * empty.
 */
export async function applyUndoPlan(plan: UndoPlan): Promise<void> {
	for (const op of plan.operations) {
		if (op.kind === "move") {
			await movePath(op.from, op.to!);
		} else {
			await Deno.remove(op.from);
		}
	}
}

/**
 * @description One-line text for an undo operation, used in the preview.
 */
export function describeUndoOperation(op: UndoOperation): string {
	return op.kind === "move"
		? `move ${op.from} -> ${op.to}`
		: `delete copy ${op.from} (original kept)`;
}
