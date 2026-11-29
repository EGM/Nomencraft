// src/utils/movePath.ts
/** The filesystem operations a move needs, injectable for tests. */
export type MoveOps = {
	rename: (source: string, dest: string) => Promise<void>;
	copy: (source: string, dest: string) => Promise<void>;
	remove: (path: string) => Promise<void>;
};

const defaultOps: MoveOps = {
	rename: (source, dest) => Deno.rename(source, dest),
	copy: (source, dest) => Deno.copyFile(source, dest),
	remove: (path) => Deno.remove(path),
};

/**
 * @description Detects the OS error a rename raises when source and
 * destination live on different volumes (`EXDEV` / ERROR_NOT_SAME_DEVICE).
 * @intent Keeps the cross-device fallback from swallowing unrelated failures.
 */
export function isCrossDeviceError(err: unknown): boolean {
	if (!(err instanceof Error)) return false;

	const code = (err as { code?: unknown }).code;
	if (code === "EXDEV") return true;

	return /cross-device link|not same device|different disk drive|EXDEV/i
		.test(err.message);
}

/**
 * @description Moves a file, using an atomic rename on the same volume and
 * copy-then-delete when the destination is on another drive.
 * @intent `Deno.rename` cannot cross volumes (Windows raises
 * ERROR_NOT_SAME_DEVICE), but lab archives may live on a different drive.
 * @example
 * await movePath("C:/in/report.pdf", "D:/out/report.pdf");
 */
export async function movePath(
	source: string,
	dest: string,
	ops: MoveOps = defaultOps,
): Promise<void> {
	try {
		await ops.rename(source, dest);
		return;
	} catch (err) {
		if (!isCrossDeviceError(err)) throw err;
	}

	// Cross-device: copy first, then delete the source. The destination is
	// overwritten, matching same-volume rename semantics. If the copy fails,
	// the source is untouched; if the delete fails, both files remain.
	await ops.copy(source, dest);
	await ops.remove(source);
}
