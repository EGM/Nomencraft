# TODO List

Shorter ideas that don't require pages of documentation, notes, rituals, and/or human sacrifices to achieve at a later date.

## In Progress

## Complete

- [x] Step 0 — clean workshop. Surprise: three old `(X)` jobs were real screwpress jobs; they match once `outfall.yaml` and `screwpress.yaml` also load (`-p "*"`).
- [x] Step 1 — README getting started. Surprise: a dry run hid its planned names at `debug` level, so `ActuateFiles` now prints them at `info`.
- [x] Step 2 — real `pattern validate`. Surprise: `examples/patterns.yaml` now fails `validate` on its duplicate `Daily` entry; Step 3 removes it. Duplicates fail `validate`, while the loader still warns and keeps the first copy.
- [x] Step 3 — fix `examples/patterns.yaml`, add `pattern lint`. Surprise: the only clean-example note is `Daily` and `Weekend` sharing solids at EFA-2; score decides it (3 against 1). Lint is v2-only now and never edits files.
- [x] Step 4 — `nomencraft undo`. Surprise: undo has to check every entry before the first rename or delete, or a missing file halfway leaves a half-undone mess. A finished undo renames `undo.json` to `undo.done.json`, so a second undo says `No undo file found`.
- [x] Step 5 — extract `src/core/patternEngine.ts`. Surprise: `appliesOn` became a no-op; `weekday` now lives only in naming, never in matching.
- [x] Step 6 — name templates in patterns. Surprise: the built-in PDF name uses the weekday for codes D and S, which the six fixed template variables do not hold. A custom `pdf:` template gets `{{type_word}}` instead; built-ins stay the default.
- [x] Step 7 — `nomencraft config` and `@path`. Surprise: storing values in `Nomencraft/config.yaml` made the unknown-name error easy to make clear (`Unknown path variable '@nope'`). The config file is created on the first `config set`.
- [x] Step 8 — Pattern DSL v2. Surprise: converting `ScrewpressQuarterly` to one-item `any` made it tie with `ScrewpressSolids` (the quarterly job also holds Total Solids), so it requires the ten-metal panel and scores 10 against 1. The example typo `QuaterlyPFOS` became `QuarterlyPFOS`. Real dry run stays 394 jobs with the same 220/90/47/19/11/4/1/1/1 counts.
- [x] Step 9 — docs cleanup. Surprise: `src/_meta` has many stubs; it is marked experimental in one line and stays on the later list. The three `todo` doc strings on core and CLI files are filled.
- [x] G10 — docs generator. `src/_meta` now has one entry (`gen_docs.ts`), renders every symbol kind, and extracts `@intent` / `@ai` / `@future` tags. It imports no project code outside `src/_meta`, so it moved to its own project: https://github.com/EGM/lanternarius.
- [x] G9 — dropped. Names come from the pattern match (sampling frequency), not from dates. On a holiday Thursday only TSS (7x/week) is sampled, so the match picks the right name with no calendar.

## Someday

- [ ] Multi-sheet workbooks and matrix rules (G11). See `docs/PLAN.md`, "Worksheet and matrix rules".

## Hidden
