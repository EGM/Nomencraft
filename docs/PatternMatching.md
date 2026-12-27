# How a Pattern Matches a Job

This document explains how Nomencraft chooses a pattern for a lab job in the
v2 pattern language. The code lives in `src/core/patternEngine.ts`. The
loader is in `src/components/GenerateNames.ts`.

Earlier notes described v1 (a YAML list of `triggers`, first match wins).
v1 is retired. List order in a v2 file does not decide a match.

---

## 0. How chains are organized

This context comes from the process owner. It explains why pattern names
look like calendar days and why matching must not depend on them.

- A **chain of custody** is one lab report type for one sampling
  frequency. The permit lists every sample by parameter, site and
  frequency.
- The current scheme groups chains by **frequency**: `7x`, `5x`,
  `weekly`, `bi-monthly`, `monthly`, and so on. Each day and each week
  is one unit that can be combined with others. It is normal for one
  date to hold several chains. On the first Thursday of a month, the
  team can send three separate chains: Daily (5x), Weekly and Monthly.
  Each chain is a separate job with its own panel.
- **Pattern names are labels.** `Daily` and `Weekend` are named for the
  day each is *most likely* to arrive. They are not calendar tests. A
  holiday such as Thanksgiving or Christmas can move a chain to another
  day. Better names could be `D5` and `D7`, because Daily tests are
  usually the 5x/week samples and Weekend tests are usually the 7x/week
  samples.
- **Hold time drives the split.** A TSS sample has a 7-day hold time. A
  fecal sample has a 6-hour hold time. CBOD has a 48-hour hold time.
  Pickup follows the shortest hold time in the chain.
- The old scheme named chains after pickup days: `Mon`, `Tue`, ...,
  `SatSun`. The new scheme splits those chains by frequency, so each
  chain is one atomic object and can occur on any date.

What this means for matching:

- Fit a chain by its **content** (the parameters and sites from the
  permit), not by the day of week.
- One date can produce several jobs. Each job is matched on its own.
- Pattern order and `weekdays` do not identify a type. The weekday is
  only used in built-in PDF names for codes D and S.

### Worksheets and matrix

These rules are decided but not built yet (G11):

- One workbook is one job. All sheets share one job number. The job date
  is the earliest sample date across the sheets.
- Each worksheet is one matrix. Keep the sheet name as `matrix` on each
  sample (`water`, `sludge`, ...). Matrix is not a match key.
- Normalize all match text before compare. This is built: ignore case,
  trim leading and trailing spaces, collapse repeated spaces. Sites also
  keep identifier canonicalization, so `EFA -2` equals `EFA-2`.
- Each sheet parses its own header block. Do not share row numbers,
  label columns or optional rows between sheets.
- A non-empty sheet that fails to parse is not dropped. Flag the job as
  type `(X)`. In a real run (`--copy` or `--move`), rename the X files
  in the input folder and do not copy or move them. If the rename fails,
  report the error and leave the files untouched.

---

## 1. What a pattern file is

A v2 pattern file has an envelope:

```yaml
version: 2

patterns:
  - name: Daily
    code: D
    type_word: Daily
    require:
      - parameter: Total Suspended Solids
        sites: [EFA-2]
    date_format: day_of_week
```

Top-level keys are `version` (must be 2) and `patterns` (a non-empty
list). Unknown keys are errors, in the schema and at load time.

A pattern has these keys:

| Key | Meaning |
|-----|---------|
| `name` | Human name. Shows in logs and in `reason`. Must be unique across loaded files. |
| `code` | Short code, written into the file name, for example `2026-04-22 (D) ...`. |
| `type_word` | Long name, used in PDF names and in the `typeWord` field. |
| `require` | Every listed item must be present. |
| `any` | At least one listed item must be present. |
| `forbid` | No listed item may be present. |
| `date_format` | How the date shapes the name: `day_of_week`, `fixed`, or `quarter`. |
| `excel` | Optional Excel name template, for example `{{date}} ({{code}}).xlsx`. |
| `pdf` | Optional PDF name template. |

At least one of `require` or `any` is required.

An **item** has two keys:

- `parameter`: the measurement name, for example `Total Suspended Solids`.
- `sites`: one or more sample sites, for example `["EFA-2"]`.

`parameter: "*"` is the site wildcard: any parameter at those sites. Only
the full value `"*"` is a wildcard. Write it in quotes.

---

## 2. How patterns are loaded into one list

One run can load several pattern files, for example with `-p "wwtp1_*"`
or `-p "*"`. The loader does this:

1. It finds every matching file in the `Nomencraft/patterns` folder.
2. It sorts the files by their full path, using `localeCompare`.
3. It validates each file with the v2 schema rules. A broken file stops
   the run and names the file, the pattern and the key.
4. It adds the patterns of each file in the order they appear.

When two files define a pattern with the same `name`, the loader prints a
warning and keeps the first copy only. Matching is by score, so a duplicate
rule would add another competitor that can tie it. Use `pattern validate`
and `pattern lint` to catch duplicates.

---

## 3. How one job is matched

For each job, `findMatchedPattern` does this:

1. A pattern **fits** when every `require` item is in the job, at least
   one `any` item is in the job (if `any` is given), and no `forbid` item
   is in the job.
2. Score the pattern: count the distinct items declared in `require` and
   `any` that the job holds. An item counts once, even if the job has
   several samples at that site. A `"*"` item scores 1 when the job has
   any measurement at those sites. Idle items in `forbid` do not score.
3. The fitting pattern with the highest score wins.
4. A tie for the top score is ambiguous: the job becomes `(X)` with the
   reason `Ambiguous tie between 'A', 'B' (Unknown)`. Order does not
   break a tie.
5. If no pattern fits, the job becomes `Unknown (X)`.

Two details:

- **Items are normalized.** Parameters and sites are compared after
  trimming ends, collapsing repeated spaces and ignoring case. Sites keep
  `canonicalizeIdentifier`, so case, spacing and punctuation do not
  matter (`EFA-2` and `efa 2` count as the same site).
- **Extras are ignored.** `require` sets a minimum, not an exact list.
  Measurements no item names do not stop a fit and do not add to the
  score. To reject a known extra item, use `forbid`.

For one job, `require` items must be in the job together (within one
sample or across samples at the item's sites). All items test the job as
a whole, not one sample.

---

## 4. How score replaces order

`examples/patterns.yaml` has `Daily` (three `require` items at `EFA-2`)
and `Weekend` (one `require` item: `Total Suspended Solids` at `EFA-2`).

The engine sees:

| Job has at `EFA-2` | `Daily` | `Weekend` | Winner |
|--------------------|---------|-----------|--------|
| `TSS` | fails `require` (1 of 3) | fits, score 1 | `(S)` |
| `TSS`, `CBOD`, `Fecal` | fits, score 3 | fits, score 1 | `(D)` |

Move the rules anywhere in the file and the answer stays the same.

`Annual` uses the site wildcard: `require` with `parameter: "*"` at
`RWS-A`. It scores 1 no matter how many parameters the job has at that
site. `ScrewpressQuarterly` requires the ten-metal panel at `Screwpress`
(score 10) so it beats `ScrewpressSolids` (score 1) on the quarterly job,
which also holds Total Solids. `Weekly` and the outfall rules use `any`
because a job carries one of several panels.

A tie is a real answer: two rules explain the same number of items. Fix
the patterns, or add a named anchor item, rather than leaning on order.
`pattern lint` reports rules that always tie, rules that can never fit,
and rules that can never win.

---

## 5. Names

Without a template, the built-in names are used:

- Excel: `<date> (<code>) Lab Report EF WWTP1 J<job>.xlsx`. The job
  suffix keeps two jobs of one type on the same day apart, for example two
  TSS jobs on one date. They get different destinations and do not collide.
- PDF: `<date> Lab EF <middle> J<job>.pdf`. `<middle>` is the short
  weekday for codes `D` and `S`, `Q1`..`Q4` for code `Q`, and `type_word`
  for other codes.

A pattern may set `excel:` and `pdf:` templates with these variables:
`{{date}}`, `{{code}}`, `{{type_word}}`, `{{lab}}`, `{{plant}}`,
`{{job}}`. No functions and no default syntax yet. A missing or unknown
variable is an error; there is no silent fallback. `{{lab}}` defaults to
`EF` and `{{plant}}` to `WWTP1`.

For `date_format: quarter`, `Q1` in `type_word` is replaced by the quarter
of the sample date before templates are filled.

---

## 6. Possible duplicate submissions

A job name is not proof that two files are two real samples. Two jobs can
hold the same parameter at the same site, sampled minutes apart. Why such a pair exists is an open question; the check does not guess a
cause.

`findDuplicateSubmissions` in `src/core/duplicateCheck.ts` compares every
pair of jobs. It reports a hit when the normalized site and parameter are
the same and the sample times are at most 60 minutes apart. The check runs
in `GenerateNames` and prints one warning per hit. It lists the parameter,
the site, both times, both job numbers and the time between them. The run
continues: the jobs still get their own names, with the `J<job>` suffix.

A job is never compared with itself. A hit is a warning, not a verdict.
The user checks the jobs and decides if one is extra.

## 7. Quirks found while writing the first version

Fixed in v2:

1. `weekdays` was read by the engine but not allowed by the schema. It is
   gone: weekday is not a match gate.
2. Parameter names were compared with only a lowercase step. They are now
   trimmed and repeated spaces collapse, so a trailing space no longer
   makes a trigger miss.
3. Order decided and hid conflicts. Score decides now, and `pattern lint`
   reports what order used to hide.

Still true:

4. The day name in built-in PDF names depends on the machine clock.
   `weekday()` does `new Date(date).toLocaleDateString(...)`. If
   `sample_date` has no time zone, the date is read in local time.
5. Holidays are handled by hand. A closure can move a weekday job into
   the Weekend bucket; the pattern only sees content.
