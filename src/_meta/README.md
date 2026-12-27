# src/_meta — API docs generator

A small tool that turns `deno doc --json <src>` output into one Markdown file.

## Use

From the project root:

```sh
deno task docs:md
```

It writes `docs-md/API.md` (ignored by git). You can also pass another folder:

```sh
deno run -P=docsmd src/_meta/gen_docs.ts <srcDir> [outDir]
```

## What it renders

- Files as `## <path>`, symbols as `### <name> (<kind>)`.
- Classes and interfaces: declaration line, constructors, properties, methods.
- Functions and variables: signature.
- Type aliases: `type Name = ...`.
- JSDoc text, standard tags (`@param`, `@see`, `@example`, ...) and custom
  tags (`@intent`, `@ai`, `@future`).
- Tests, benches, `_meta` itself and `declare global` blocks are skipped.

## Contained on purpose

Nothing in this folder imports project code outside `src/_meta`. To move it to
its own project, copy this folder and keep these two JSR packages:
`@std/fs`, `@std/path`. The task in `deno.jsonc` is `docs:md`.

## Layout

- `gen_docs.ts` — entry point: runs `deno doc`, writes `API.md`.
- `lib/parse-helpers.ts` — parse and filter doc JSON.
- `lib/doc-helpers.ts` — pure Markdown renderers and tests.
- `lib/types.ts` — the doc JSON shapes this tool reads.
