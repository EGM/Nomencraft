// src/utils/movePath.test.ts
import { assert, assertEquals, assertRejects } from "@std/assert";
import { isCrossDeviceError, movePath } from "./movePath.ts";

function crossDevice(): Promise<never> {
	return Promise.reject(
		Object.assign(new Error("Cross-device link (os error 18)"), {
			code: "EXDEV",
		}),
	);
}

function sameDevice(): Promise<void> {
	return Promise.resolve();
}

Deno.test("movePath: renames when source and destination share a volume", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_tests" });
	const source = `${dir}/source.txt`;
	const dest = `${dir}/moved.txt`;
	await Deno.writeTextFile(source, "hello");

	await movePath(source, dest);

	assertEquals(await Deno.readTextFile(dest), "hello");
	assertEquals(await pathExists(source), false);
});

Deno.test("movePath: falls back to copy-then-delete across devices", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_tests" });
	const source = `${dir}/source.txt`;
	const dest = `${dir}/moved.txt`;
	await Deno.writeTextFile(source, "new contents");
	await Deno.writeTextFile(dest, "stale contents");

	await movePath(source, dest, {
		rename: crossDevice,
		copy: (s, d) => Deno.copyFile(s, d),
		remove: (p) => Deno.remove(p),
	});

	assertEquals(await Deno.readTextFile(dest), "new contents");
	assertEquals(await pathExists(source), false);
});

Deno.test("movePath: does not copy when rename fails for another reason", async () => {
	const dir = Deno.makeTempDirSync({ prefix: "BRF_", suffix: "_tests" });
	const source = `${dir}/source.txt`;
	const dest = `${dir}/moved.txt`;
	await Deno.writeTextFile(source, "hello");

	const denied = () =>
		Promise.reject(
			Object.assign(new Error("Permission denied (os error 13)"), {
				code: "EACCES",
			}),
		);

	await assertRejects(
		() =>
			movePath(source, dest, {
				rename: denied,
				copy: () => Promise.reject(new Error("copy must not run")),
				remove: () => Promise.reject(new Error("remove must not run")),
			}),
		Error,
		"Permission denied",
	);

	assert(await pathExists(source));
	assertEquals(await pathExists(dest), false);
});

Deno.test("movePath: only same-volume success avoids the fallback", async () => {
	let copied = 0;
	await movePath("/tmp/whatever-a", "/tmp/whatever-b", {
		rename: sameDevice,
		copy: () => {
			copied++;
			return Promise.resolve();
		},
		remove: () => {
			copied++;
			return Promise.resolve();
		},
	});
	assertEquals(copied, 0);
});

Deno.test("isCrossDeviceError: recognises EXDEV in code and message", () => {
	assert(
		isCrossDeviceError(
			Object.assign(new Error("whatever"), { code: "EXDEV" }),
		),
	);
	assert(isCrossDeviceError(new Error("Cross-device link (os error 18)")));
	assert(
		isCrossDeviceError(
			new Error(
				"The system cannot move the file to a different disk drive. (os error 17)",
			),
		),
	);
	assertEquals(
		isCrossDeviceError(
			Object.assign(new Error("Permission denied"), { code: "EACCES" }),
		),
		false,
	);
	assertEquals(isCrossDeviceError("not an error"), false);
});

async function pathExists(path: string): Promise<boolean> {
	try {
		await Deno.stat(path);
		return true;
	} catch {
		return false;
	}
}
