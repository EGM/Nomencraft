// Self-contained API docs generator. See src/_meta/README.md.
// Usage: deno task docs:md
import { ensureDir } from "@std/fs";
import { fromFileUrl, relative, resolve } from "@std/path";
import { parseDoc, shouldInclude } from "./lib/parse-helpers.ts";
import { renderApi } from "./lib/doc-helpers.ts";

function displayPath(fileUrl: string): string {
	const filePath = fromFileUrl(fileUrl);
	const rel = relative(Deno.cwd(), filePath);
	return (rel.startsWith("..") ? filePath : rel).replace(/\\/g, "/");
}

async function main() {
	const [srcDir, outDir = "docs-md"] = Deno.args;
	if (!srcDir) {
		console.error(
			"Usage: deno run -P=docsmd src/_meta/gen_docs.ts <srcDir> [outDir]",
		);
		Deno.exit(1);
	}

	const cmd = new Deno.Command("deno", {
		args: ["doc", "--json", srcDir],
		stdin: "null",
		stdout: "piped",
		stderr: "inherit",
	});
	const { code, stdout } = await cmd.output();
	if (code !== 0) {
		console.error("deno doc failed");
		Deno.exit(1);
	}

	const doc = parseDoc(new TextDecoder().decode(stdout));
	const { markdown, count } = renderApi(doc, {
		include: shouldInclude,
		label: displayPath,
	});

	await ensureDir(outDir);
	const docPath = resolve(outDir, "API.md");
	await Deno.writeTextFile(docPath, markdown);
	console.info(`${count} symbols written to ${docPath}`);
}

if (import.meta.main) {
	await main().catch((e) => {
		console.error("Error:", e);
		Deno.exit(1);
	});
}
