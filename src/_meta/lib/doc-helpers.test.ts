// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertStringIncludes } from "@std/assert";
import { renderApi, renderSymbol, renderType } from "./doc-helpers.ts";
import type { DocSymbol } from "./types.ts";

function sym(name: string, decl: any): DocSymbol {
	return { name, declarations: [decl] } as DocSymbol;
}

Deno.test("renderType: uses repr when present", () => {
	assertEquals(renderType({ repr: "string", kind: "keyword" }), "string");
});

Deno.test("renderType: typeRef keeps its type arguments", () => {
	const t = {
		repr: "Promise",
		kind: "typeRef",
		value: {
			typeName: "Promise",
			typeParams: [{
				repr: "Result",
				kind: "typeRef",
				value: { typeName: "Result" },
			}],
		},
	};
	assertEquals(renderType(t), "Promise<Result>");
});

Deno.test("renderType: rebuilds array and union without repr", () => {
	const array = {
		kind: "array",
		value: { repr: "ParsedData", kind: "typeRef" },
	};
	assertEquals(renderType(array), "ParsedData[]");
	const union = {
		kind: "union",
		value: [{ repr: "string" }, { repr: "number" }],
	};
	assertEquals(renderType(union), "string | number");
});

Deno.test("function: doc, custom tag, signature", () => {
	const md = renderSymbol(sym("findHit", {
		kind: "function",
		jsDoc: {
			doc: "Find a hit.",
			tags: [
				{ kind: "unsupported", value: "@intent Keep the match pure." },
				{ kind: "unsupported", value: "@ai Do not guess." },
			],
		},
		def: {
			params: [
				{
					kind: "identifier",
					name: "jobs",
					tsType: { kind: "array", value: { repr: "ParsedData" } },
				},
				{
					kind: "identifier",
					name: "window",
					optional: true,
					tsType: { repr: "number" },
				},
			],
			returnType: { repr: "DuplicateHit[]" },
		},
	}));

	assertStringIncludes(md, "### findHit (function)");
	assertStringIncludes(md, "Find a hit.");
	assertStringIncludes(md, "- **@intent** – Keep the match pure.");
	assertStringIncludes(md, "- **@ai** – Do not guess.");
	assertStringIncludes(
		md,
		"function findHit(jobs: ParsedData[], window: number): DuplicateHit[]",
	);
});

Deno.test("class: header, properties, methods", () => {
	const md = renderSymbol(sym("Worker", {
		kind: "class",
		jsDoc: { doc: "Does work." },
		def: {
			isAbstract: true,
			extends: "Base",
			properties: [
				{
					name: "count",
					tsType: { repr: "number" },
					jsDoc: { doc: "How many." },
				},
			],
			methods: [
				{
					name: "run",
					functionDef: {
						params: [{
							kind: "identifier",
							name: "x",
							tsType: { repr: "number" },
						}],
						returnType: { repr: "Promise<boolean>" },
					},
					jsDoc: { doc: "Runs once." },
				},
			],
		},
	}));

	assertStringIncludes(md, "### Worker (class)");
	assertStringIncludes(md, "abstract class Worker extends Base");
	assertStringIncludes(md, "- **count**: `number` – How many.");
	assertStringIncludes(
		md,
		"- **run(x: number): Promise<boolean>** – Runs once.",
	);
});

Deno.test("type alias and variable", () => {
	const alias = renderSymbol(sym("Mode", {
		kind: "typeAlias",
		def: { tsType: { repr: '"copy" | "move"' } },
	}));
	assertStringIncludes(alias, 'type Mode = "copy" | "move";');

	const variable = renderSymbol(sym("WINDOW", {
		kind: "variable",
		def: { kind: "const", tsType: { repr: "number" } },
	}));
	assertStringIncludes(variable, "const WINDOW: number");
});

Deno.test("standard tag with doc and empty tag", () => {
	const md = renderSymbol(sym("Thing", {
		kind: "function",
		jsDoc: {
			tags: [
				{ kind: "param", name: "x", doc: "The input." },
				{ kind: "see" },
			],
		},
		def: { params: [] },
	}));
	assertStringIncludes(md, "- **@param x** – The input.");
	assertStringIncludes(md, "- **@see**\n");
});

Deno.test("renderApi: filters files, sorts, skips global block", () => {
	const doc = {
		version: 1,
		nodes: {
			"file:///p/src/b.ts": {
				symbols: [
					sym("zeta", { kind: "variable", def: { kind: "const" } }),
					sym("global", {
						kind: "namespace",
						def: { elements: [{ name: "G" }] },
					}),
					sym("alpha", { kind: "variable", def: { kind: "const" } }),
				],
			},
			"file:///p/src/a.test.ts": {
				symbols: [sym("ignored", { kind: "variable" })],
			},
			"file:///p/src/_meta/gen_docs.ts": {
				symbols: [sym("ignored", { kind: "variable" })],
			},
		},
	};

	const { markdown, count } = renderApi(doc as any, {
		include: (p) =>
			p.endsWith(".ts") && !p.includes("/_meta/") &&
			!p.includes(".test."),
		label: (url) => new URL(url).pathname.replace("/p/", ""),
	});

	assertEquals(count, 2);
	assertStringIncludes(markdown, "## src/b.ts");
	assertEquals(markdown.includes("a.test.ts"), false);
	assertEquals(markdown.includes("ignored"), false);
	assertEquals(markdown.includes("global"), false);
	const first = markdown.indexOf("### alpha");
	const second = markdown.indexOf("### zeta");
	assertEquals(first >= 0 && first < second, true);
});
