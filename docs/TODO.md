# TODO List

Shorter ideas that don't require pages of documentation, notes, rituals, and/or human sacrifices to achieve at a later date.

## In Progress

## Pinned

- [ ] Two jobs 11 minutes apart. `670-106800-1_FLPivot.xlsx` and `670-106797-1_FLPivot.xlsx` both hold TSS at EFA-2, sampled 12/12/2026 09:49 and 10:00. Cause is not proven. Do not assume a double submission or a resample. Facts to find: who ordered each job, why two jobs exist, and what the lab received. Until then the tool only warns (`findDuplicateSubmissions`, 60-minute window).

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

## Someday

- [ ] Holiday calendar as pattern data (G9). A closure still moves a weekday job into the Weekend bucket by hand.
- [ ] Multi-sheet workbooks and matrix rules (G11). See `docs/PLAN.md`, "Worksheet and matrix rules".

## Hidden
