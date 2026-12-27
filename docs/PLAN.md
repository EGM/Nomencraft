# Nomencraft — Back on the Horse Plan

*A short map of where the project is, where it wants to go, and how to
tell when the next step is finished.*

This plan is written for Present‑Me, returning after a break, and for
Future‑Me, who will forget. It is built only from what is in this folder
today, not from memory or hope.

---

## 1. What we have

**The shape of the tool**

- A Deno command‑line tool called `nomencraft` (`deno.jsonc`, `src/main.ts`).
- One main command: scan a folder of lab Excel/PDF files, read the
  workbooks, match each job to a naming pattern, and write new names.
- Three modes: dry‑run (default, touches nothing), `--copy`, `--move`.
- A `pattern` subcommand: `list`, `add`, `info`, `validate`
  (`src/services/PatternService.ts`).
- Pattern files live in the OS config folder, under `Nomencraft/patterns`
  (`src/utils/configDir.ts`). `-p name` or `-p "wwtp1_*"` selects them.

**The pipeline** (`src/services/ControllerService.ts`)

1. `Preflight` — checks input folder, output folder and pattern files exist.
2. `ReadFilePairs` — pairs each Excel file with its PDF.
3. `ParseExcelFiles` — reads the workbooks into `ParsedData`.
4. `GenerateNames` — matches the job to a pattern, builds new names.
5. `GenerateUndoFile` — builds a pure undo description.
6. `ShowData` — small debug summary of the blackboard.
7. `ActuateFiles` — the only step that touches the disk.

**Safety rails that already exist**

- Dry‑run is the default.
- Unknown jobs (`X`) are left in the input folder, not renamed.
- Destination name collisions abort before anything is written.
- `FileService` writes `undo.json` into `Nomencraft/whoops` after a real run.
- Patterns are checked by a JSON schema in VS Code
  (`schemas/patterns.schema.json`).
- A PowerShell script (`Fetch-LabAttachments.ps1`) pulls lab `.xlsx`/`.pdf`
  mail attachments from Outlook into `filesIN`.

**Docs and notes**

- `README.md` — idea and tone. No usage instructions yet.
- `docs/PrincipiaFerarum.md` — principles and the JSDoc tag system.
- `docs/Futurenomicon.md` — big idea box: templates, config file,
  pattern DSL v2, Fresh web UI, Rust port, plugins.
- `docs/TODO.md` — almost empty. One "Someday" item (pattern DSL v2).
- `examples/` — `patterns.yaml`, `outfall.yaml`, `screwpress.yaml`,
  `Book1.xlsx`, a sample source workbook, `undo.json`.

**Tests**

- Unit and integration tests sit next to the code (`*.test.ts`), and CI
  runs `deno fmt --check`, `deno lint`, `deno test -A src`.

---

## 2. What we need

The tool works for its proving ground (EF WWTP1 lab files). What it does
not have yet, and what will hurt soonest:

| # | Gap | Where it shows |
|---|-----|----------------|
| G1 | No instructions to install, set up, and run the tool. | `README.md` |
| G2 | `pattern validate` only parses YAML. It does not check the schema, so a typo like `weekday:` passes. | `PatternService.ts` |
| G3 | `undo.json` is written but nothing reads it. There is no `undo` command. | `FileService.ts`, `cli.ts` |
| G4 | File names are hard‑coded in `GenerateNames` (`"EF"`, `"WWTP1"`, `"Lab Report"`). A second plant needs code edits. | `GenerateNames.ts` |
| G5 | No `nomencraft config` command and no `@path` variables. The Futurenomicon describes both. | `configDir.ts`, `cli.ts` |
| G6 | The matcher lives inside `GenerateNames`. It cannot be shared with tests, a linter, or a future UI. | `GenerateNames.ts` |
| G7 | No `pattern lint`: duplicate names, shadowed rules and dead rules are not reported. | — |
| G8 | `examples/patterns.yaml` contains the `Daily` pattern twice, with the same triggers. The second copy is dead and makes the loader warn. | `examples/patterns.yaml` |
| G9 | Holiday closures are handled by hand. `Daily`/`Weekend` only look at the weekday. | `patterns.yaml`, Futurenomicon |
| G10 | The docs generator in `src/_meta` is a sketch full of `todo` stubs. `@intent` / `@ai` / `@future` tags are defined but not extracted. | `src/_meta/**` |
| G11 | Only the first worksheet is read, and samples carry no matrix. Multi-sheet workbooks (water + sludge in one job), per-sheet header parsing and failed-sheet handling are missing. | `src/utils/sheet.ts`, `ParseExcelFiles.ts` |

### Worksheet and matrix rules

These rules are decided but not built yet (G11):

- One workbook is one job, because it comes from one chain of custody.
  All sheets share one job number. The job date is the earliest sample
  date across the sheets.
- Each worksheet is one matrix. Keep the sheet name as `matrix` on each
  sample (`water`, `sludge`, ...). A job can hold both matrices. Matrix
  is not a match key: the same parameter and site will be in the same
  matrix. Patterns test only `parameter` and `sites`.
- Normalize match text before compare: ignore case, trim leading and
  trailing spaces, and collapse repeated spaces. `EFA-2` equals `efa-2`.
- Each sheet parses its own header block. Do not share row numbers,
  label columns or optional rows between sheets.
- A non-empty sheet that fails to parse is not dropped. Drop would mean
  discard the workbook before naming. Instead, flag the job as type `(X)`.
  In a real run (`--copy` or `--move`), rename the X files in the input
  folder and do not copy or move them. If the rename fails, report the
  error and leave the files untouched.

### Near goals (the proof of worth)

1. **Make the tool easy to pick up again.** One honest README section
   that says how to run it on the example folder and what it prints.
2. **Make patterns trustworthy.** Invalid pattern files fail loudly,
   and dead or duplicate rules are reported before a run.
3. **Make a bad run reversible.** A real `nomencraft undo` that reads
   the last `undo.json` and reverses it.
4. **Make the tool not care which plant it serves.** Names come from
   patterns, not from TypeScript strings.
5. **Keep moving the pattern language forward slowly.** Move the matcher
   out of `GenerateNames` first. Only then consider DSL v2.

### Later goals (boxed, not now)

- Fresh web UI and API (Futurenomicon: "Fresh CLI Replacement").
- Rust core port, Rhai/WASM plugins (Futurenomicon: "Incremental Rust
  Port Strategy").
- Holiday calendar as pattern data.
- A finished `_meta` documentation pipeline.

None of these start until the near goals are done.

---

## 3. Steps

Each step lists what to do and **Done when** — the check that proves it
is finished. Do not start a step until the check for the previous one
passes. Each step ends with `deno task check` green (fmt, lint, tests).

### Step 0 — Get the workshop clean

**Why:** You have been away. Know the floor is solid before you build.

- Install Deno 2.7.x (CI pins `v2.7.12`).
- From the project root run `deno task check`.
- Fix whatever fails before anything else.
- Make sure the patterns this project actually uses are copied into
  `%APPDATA%\Nomencraft\patterns` with `deno task run -- pattern -a`.

**Done when:** `deno task check` passes with no failures, and a dry run
on a folder of real lab files prints the same names as a hand check.

### Step 1 — Write the lost manual

**Why:** Every return to this project starts with "how do I run it?".

- Add a "Getting started" section to `README.md`: install Deno, install
  the tool (`deno task install:local`), add patterns, run a dry run.
- Show one real command and its real output, from the `examples/`
  folder or a copy of it.
- Say plainly that `--copy` and `--move` need an existing output folder.

**Done when:** Someone who has never seen the repo can go from clone
to a dry‑run result using only the README, with no questions.

### Step 2 — Make `pattern validate` real

**Why:** G2. The schema exists but only the editor reads it.

- Make `pattern validate` check every pattern against
  `schemas/patterns.schema.json` (or the same rules in code, if using
  the file is too awkward).
- Report the file, the pattern name and the key that is wrong.
- Decide what a duplicate name does: today it warns, and the first one
  wins. Either keep the warning or make `validate` fail on it. Write
  the choice down in a comment.

**Done when:** A pattern file with a misspelled key or a missing key
fails `nomencraft pattern validate` with a clear message, and a good
file passes.

### Step 3 — Fix the example patterns and add `pattern lint`

**Why:** G7 and G8. The example file is the first thing a newcomer copies.

- Remove the duplicate `Daily` entry from `examples/patterns.yaml`.
- Add `nomencraft pattern lint <file>` (or a `--lint` flag) that reports:
  - duplicate pattern names across the loaded files;
  - two rules whose items can appear in the same job, with a note of
    which one wins by order today (for example `Daily` and `Weekend` on
    `EFA-2` solids);
  - a rule that can never win because an earlier rule always matches its
    triggers first;
  - trigger combinations no example file uses (warn only).
- Keep it read‑only. It never edits files.

**Done when:** `pattern lint` on the fixed examples is clean, and on a
copy with a shadowed rule it names both rules.

### Step 4 — Add `nomencraft undo`

**Why:** G3. An undo file nobody can use is a diary, not a tool.

- Add a command that reads the last `undo.json` from `Nomencraft/whoops`.
- Support `--dry-run` (default) and `--yes` or a confirm flag for real.
- For `move` entries, move files back. For `delete` entries (from
  `--copy`), delete the copies, but only after checking the target
  exists now and the original still exists.
- If a file is missing, stop and report; do not guess.
- Show what would happen before it happens.

**Done when:** A `--move` run followed by `undo --yes` puts every file
back where it was, and `undo` a second time fails cleanly with a clear
message.

### Step 5 — Lift the matcher out of `GenerateNames`

**Why:** G6. This is the gate for every pattern change and every UI.

- Create `src/core/patternEngine.ts` with pure functions:
  `appliesOn`, `weekday`, `findMatchedPattern`, `generateNames`.
- `GenerateNames` calls the engine. It keeps only the pipeline glue.
- Move or add tests next to the engine so the rules are tested without
  the pipeline.
- No behaviour change. Same names for the same inputs.

**Done when:** `GenerateNames.ts` contains no matching logic, the engine
has its own tests, and the existing pipeline tests pass unchanged.

### Step 6 — Move names out of the code

**Why:** G4. A second plant should be a pattern file, not a code change.

- Let a pattern declare its name templates (the Futurenomicon shape:
  `excel:` and `pdf:` strings with `{{...}}` parts).
- Start small: a fixed set of variables (`date`, `code`, `type_word`,
  `lab`, `plant`, `job`) and no functions yet.
- A missing variable is an error. No silent fallback.
- Keep today's built‑in names as the default when a pattern gives no
  template, so a pattern without a template still works.

**Done when:** A pattern without a template produces the same names as
before, and a new pattern file with templates produces the names a hand
check expects, with no edits to TypeScript.

### Step 7 — Add `nomencraft config` and `@path` variables

**Why:** G5. Typing full folder paths every run is friction.

- Add `nomencraft config set <name> <value>` and `get` / `list`.
- Store values in a simple file in `Nomencraft/` (key=value or YAML).
- Let `-o @name` expand to the stored folder. Reject unknown names.
- `-o` on the command line still wins over the config file.
- Do not use `$`, because shells eat it. Use `@`.

**Done when:** `config set out .` then `-o @out` writes to the current
folder, and an unknown `@name` fails with a message that names it.

### Step 8 — Only now: decide on the Pattern DSL

**Why:** G9. The Futurenomicon chapter "The Pattern DSL" is the design
scratchpad. It waits on Steps 2, 3, 5 and 6.

- Direction: a pattern states its items with `require` (all), `any`
  (one or more) and `forbid` (none), and may use the `parameter: "*"`
  site wildcard. Extra measurements are ignored under `require`. The
  fitting pattern that matches the most declared items wins, so list
  order stops deciding. A tie is classed as `(X)`, not settled by order.
- Re‑read the open questions at the end of that chapter.
- Answer them in the chapter before writing code.
- Retire v1. Build v2 as the only format. Do not keep a dual loader or
  a two-format schema. Convert the example files to v2.
- An ambiguous tie is classed as `(X)`. In a real run (`--copy` or
  `--move`), rename it in place in the input folder and do not copy or
  move it. If the rename fails, report the error and leave the files
  untouched.
- Keep the DSL declarative: no loops, no user functions, unknown keys
  are errors.

**Done when:** A v2 file with `require` / `any` / `forbid`, the
`parameter: "*"` site wildcard and score-based matching loads and names
the example jobs correctly, v1 files are gone or converted, and
`pattern lint` understands v2 only.

### Step 9 — Documentation that earns its keep

**Why:** G10. The tags in PrincipiaFerarum are promises the code does
not keep yet.

- Decide what "done" means for `src/_meta`: either finish it enough to
  generate readable API docs, or mark it experimental in one line and
  move it to the later list.
- Fill the `todo` doc strings in `src/core/createPipeline.ts`,
  `src/utils/cli.ts` and `src/utils/configDir.ts` — those are the files
  a newcomer opens first.
- Update `docs/TODO.md` as steps finish. Keep it short.

**Done when:** No `/** todo */` remains on public core or CLI functions,
and TODO.md reflects this plan's actual state.

---

## 4. How to use this file

- Work top to bottom. One step at a time.
- A step is done only when its **Done when** line is true and you can
  show it. A green test or a pasted output counts.
- When a step is done, tick it in `docs/TODO.md` and write one line
  about what surprised you. Future‑you will want it.
- If a step fights back, put the reason in the Futurenomicon and move
  to the next step. Do not force it. This is a hobby project.

## 5. Small running list

- [ ] Step 0 — clean workshop
- [ ] Step 1 — README getting started
- [ ] Step 2 — real `pattern validate`
- [ ] Step 3 — fix example patterns, add `pattern lint`
- [ ] Step 4 — `nomencraft undo`
- [ ] Step 5 — extract `patternEngine`
- [ ] Step 6 — name templates in patterns
- [ ] Step 7 — `config` and `@path` variables
- [ ] Step 8 — Pattern DSL v2 decision
- [ ] Step 9 — docs cleanup
