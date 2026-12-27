# How a Pattern Matches a Job

This document explains how Nomencraft chooses a pattern for a lab job.
It is written from the code in `src/components/GenerateNames.ts` and
`src/utils/resolvePatterns.ts`.

Short answer to the question that started this page: **yes, order
matters.** The engine walks the pattern list from top to bottom and stops
at the first pattern that fits. That rule is called *first match wins*.
Two patterns can share one trigger, and then the one higher in the list
always wins. The one below it never gets a chance.

But order is only the workaround. A pattern lists items the engine
*tests for*. It does not list items a job *requires*. The test is "at
least one item is present", not "all items are present". So two
different patterns, such as `(D)` and `(S)`, can fit the same job. Then
position is the only thing that separates them.

`(D)` and `(S)` are **not** the same pattern. `(D)` has 3 required
items. `(S)` has 1. Section 5 gives the count rule that makes the engine
see the difference without help from order.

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
  usually the 5x/week samples and Weekend tests are usually the
  7x/week samples.
- **Hold time drives the split.** A TSS sample has a 7-day hold time
  (it can wait before the lab picks it up). A fecal sample has a 6-hour
  hold time. CBOD has a 48-hour hold time. Pickup follows the shortest
  hold time in the chain.
- The old scheme named chains after pickup days: `Mon`, `Tue`, ...,
  `SatSun`. Thursday held both Daily and Weekly samples in one chain.
  `SatSun` held two dates in one chain. The new scheme splits those
  chains by frequency, so each chain is one atomic object and can occur
  on any date.

What this means for matching:

- Fit a chain by its **content** (the parameters and sites from the
  permit), not by the day of week.
- One date can produce several jobs. Each job is matched on its own.
  Rules for Daily, Weekly and Monthly never meet in one job.
- Pattern order and `weekdays` do not identify a type. In the new
  scheme, the weekday is a hint about when a chain usually arrives. It
  is not part of the chain's identity.
- The same parameter can appear in more than one frequency chain (for
  example TSS). The full panel or the score picks the chain. If two
  chains have exactly the same parameter-site panel, content alone
  cannot tell them apart. That case needs another signal from the
  chain.

### Worksheets and matrix

- One workbook is one job, because it comes from one chain of custody.
  All sheets share the same job number. The job date is the earliest
  sample date across the sheets.
- Each worksheet is one matrix. Keep the worksheet name as the matrix
  name (`water`, `sludge`, ...) on each sample. One job can hold samples
  from two matrices, so the matrix belongs to the sample.
- Matrix is not a match key. If two measurements have the same parameter
  and site, they will be in the same matrix. A pattern tests only
  `parameter` and `sites`.
- Normalize all match text before compare: ignore case, trim leading and
  trailing spaces, and collapse repeated spaces. `EFA-2` equals `efa-2`.
  This applies to sites, parameters and matrix names. Sites also keep
  identifier canonicalization.
- Each sheet parses its own header block. Do not use one sheet's row
  numbers, label column or optional rows for another sheet. A sheet can
  start on a different row and carry different labels or extra rows.
- A non-empty sheet that cannot be parsed is not dropped. Drop would
  mean discard the workbook before naming. Instead, flag the job as type
  `(X)`. In a real run (`--copy` or `--move`), rename the X files in the
  input folder and do not copy or move them to the output folder. If the
  rename fails, report the error and leave the files untouched.

---

## 1. What a pattern is

A pattern file is a YAML list of patterns. Each pattern has these keys:

| Key | Meaning |
|-----|---------|
| `name` | Human name. Shows in logs and in `reason`. Should be unique. |
| `code` | Short code, written into the file name, for example `2026-04-22 (D) ...`. |
| `type_word` | Long name, used in PDF names and in the `typeWord` field. |
| `triggers` | A list of "parameter at site" tests. See below. |
| `date_format` | How the date shapes the name: `day_of_week`, `fixed`, or `quarter`. |
| `weekdays` | Optional. Days the pattern may apply on, for example `["Sat", "Sun"]`. Not in the schema yet. See section 6. |

A **trigger** has two parts:

- `parameter`: the measurement name, for example `Total Suspended Solids`.
- `sites`: one or more sample sites, for example `["EFA-2"]`.

---

## 2. How the patterns are loaded into one list

One run can load several pattern files, for example with `-p "wwtp1_*"`
or `-p "*"`. The loader does this:

1. It finds every matching file in the `Nomencraft/patterns` folder.
2. It sorts the files by their full path, using `localeCompare`.
3. It reads each file in that order.
4. It adds the patterns of each file in the order they appear in the YAML
   list.

So the final list order is: **file (sorted by name), then position in
the file.** The glob case is worth remembering. A new file called
`aa_extra.yaml` is loaded before `patterns.yaml`, and its patterns sit
higher in the list. Its name decides that, not its content.

When two files define a pattern with the same `name`, the loader prints a
warning and keeps both. The first one wins when matching, so the second
is dead weight.

---

## 3. How one job is matched

For each job, `findMatchedPattern` does this, in order:

1. Read the job's `sample_date` and turn it into a short day name
   (`Mon`, `Tue`, ...).
2. Walk the pattern list from the top.
3. For each pattern, check `weekdays` first. If the pattern lists days
   and the job's day is not one of them, skip the pattern.
4. For each trigger of the pattern, test every sample in the job. A
   trigger fits when **one sample** has both:
   - a site in `trigger.sites`, and
   - a measurement whose `parameter` equals `trigger.parameter`.
5. If any one trigger fits, **return this pattern and stop.**
6. If the list ends with no hit, the job becomes `Unknown (X)`.
   `ActuateFiles` leaves such files in the input folder and does not
   copy or move them.

Two details in step 4:

- **Sites are normalized.** Both sides go through
  `canonicalizeIdentifier`, so case, spacing and punctuation do not
  matter (`EFA-2` and `efa 2` count as the same site).
- **Parameters are not normalized.** The test is
  `m.parameter.toLowerCase() === trigger.parameter.toLowerCase()`. It
  compares the whole value and does not trim spaces. A comma, a hyphen
  or a trailing space must match exactly.

Also note: triggers inside one pattern are joined with **or**. There is
no "and". A pattern applies if *one* trigger fits, not all of them. So
a pattern fits a job that carries only one of its items. A daily job
can fit a weekend pattern by its solids item alone.

---

## 4. Where order bites

### 4.1 `Daily` above `Weekend` (`(D)` before `(S)`)

`examples/patterns.yaml` puts `Daily` first, then `Weekend`. Remember
this order.

`Weekend` (`(S)`) lists one item: `Total Suspended Solids` at `EFA-2`.
`Daily` (`(D)`) lists `Coliform, Fecal` and `Carbonaceous Biochemical
Oxygen Demand` at `EFA-2`. A daily job also carries `Total Suspended
Solids` in its data.

Put `Weekend` above `Daily`, and the engine sees the daily job's solids
item first. The daily job becomes `(S)`. Put `Daily` above, and the
daily job matches on coliform or CBOD and stays `(D)`.

The example file is in the correct order. The danger is that only order
protects it. `Daily` has no trigger that says "not on a weekend job".
So the rule "solids alone means weekend" lives in the position of the
list, not in the pattern. This is the trap you remembered.

### 4.2 `OutfallMonthly` above `OutfallDaily`

`examples/outfall.yaml` lists Monthly, then Weekly, then Daily, then
Mercury. The file comment records the fix: `OutfallMonthly` does **not**
list `Nitrogen, Kjeldahl`, because `OutfallDaily` owns that parameter.

Read that as an order rule, not a pattern rule. Because Monthly is
tested first, any trigger placed in Monthly becomes a trap: a daily
outfall job that carries that parameter would match Monthly before
Daily is even looked at. The comment describes the fix as a content
change, but the reason is position.

### 4.3 The duplicate `Daily` in `examples/patterns.yaml`

`Daily` appears twice, with the same triggers. The first one wins every
time. The second one is unreachable. If someone edits only the second
copy, the change does nothing. This is also a direct result of first
match wins.

### 4.4 What order may do for `Monthly` vs `Weekly`

`Weekly` has `Carbonaceous Biochemical Oxygen Demand` at `INF-1`.
`Monthly` has many nutrient parameters at `INF-1` and `EFA-2`. A full
monthly job often carries weekly parameters too. Because `Weekly` is
listed above `Monthly`, the weekly job wins. Put `Monthly` above and
the same job becomes a monthly report. The data did not change. Only
the list order did.

---

## 5. The recommended shape: `require`, `any`, `forbid`

The Futurenomicon draft already has the right words: `require` and
`forbid`. Add one more: `any`. Three keys, one meaning each:

| Key | The job must... | Plain words |
|-----|-----------------|-------------|
| `require` | hold **every** item in the list | "I need all of these." |
| `any` | hold **at least one** item in the list | "I need one of these." |
| `forbid` | hold **no** item in the list | "None of these may be here." |

An **item** is the same shape as today's trigger: a `parameter` and its
`sites`. Creators learn no new item format. Drop `optional` from
matching: it does not change the answer, so it only adds a key to learn.

Normalize match text before compare. Ignore case, trim leading and
trailing spaces, and collapse repeated spaces. `EFA-2` equals `efa-2`.
This applies to sites, parameters and matrix names.

### The site wildcard: `parameter: "*"`

Set `parameter` to `"*"` to mean "any parameter at these sites". Use it
for a chain, such as `Annual`, that lists many tests at one site.

- The item shape stays the same. Both `parameter` and `sites` are still
  present.
- Write `"*"` in quotes. An unquoted `*` is a YAML alias and fails to
  parse.
- Only the full value `"*"` is a wildcard. There are no partial patterns
  such as `Total*`.
- The wildcard works in all three keys. In `require`, some measurement
  at one of the sites must exist. In `any`, it is one more alternative.
  In `forbid`, no measurement may exist at those sites.
- It counts once in the score when the job has any measurement at one of
  the sites. Ten or a hundred analytes do not raise the score.
- It tests only the site. A job with measurements at other sites still
  fits a `require` wildcard item.

### Extras under `require`

`require` sets a minimum, not an exact list. The job must hold every
listed item. Measurements that no item names are ignored:

- they do not stop the rule from fitting;
- they do not add to the score.

The score counts declared items only. In the `Daily` example, a job with
`TSS`, `CBOD`, `Fecal` and a fourth test at `EFA-2` still fits `Daily`
with score 3. A rule that must reject a known extra item uses `forbid`.
There is no `exact` or `+` modifier.

### The matching rule

1. A rule fits when all `require` items are in the job, at least one
   `any` item is in the job (if `any` is given), and no `forbid` item is
   in the job.
2. Score the rule: count the items in `require` and `any` that the job
   holds. Each item counts once, even if the job has more than one
   sample at that site.
3. The fitting rule with the highest score wins.
4. A tie for the top score is ambiguous, not an order win. Class the job
   as type `(X)`, rename it in place in the input folder, and do not copy
   or move it. If the rename fails, report the error and leave the files
   untouched.

### How the three patterns look

```yaml
- name: Daily
  code: D
  type_word: Daily
  require:
    - parameter: Total Suspended Solids
      sites: [EFA-2]
    - parameter: Carbonaceous Biochemical Oxygen Demand
      sites: [EFA-2]
    - parameter: Coliform, Fecal
      sites: [EFA-2]
  date_format: day_of_week

- name: Weekend
  code: S
  type_word: Daily
  require:
    - parameter: Total Suspended Solids
      sites: [EFA-2]
  date_format: day_of_week

- name: Weekly
  code: W
  type_word: Weekly
  any:
    - parameter: Total Suspended Solids
      sites: [INF-1, EFA-1]
    - parameter: Coliform, Fecal
      sites: [EFA-1 CCC #1, EFA-1 CCC #2]
    - parameter: Carbonaceous Biochemical Oxygen Demand
      sites: [INF-1]
  date_format: fixed

- name: Annual
  code: A
  type_word: Annual DW
  require:
    - parameter: "*"
      sites: [RWS-A]
  date_format: fixed
```

### What the engine sees

| Job has at `EFA-2` | `Daily` | `Weekend` | Winner |
|--------------------|---------|-----------|--------|
| `TSS` | fails `require` (1 of 3) | fits, score 1 | `(S)` |
| `TSS`, `CBOD`, `Fecal` | fits, score 3 | fits, score 1 | `(D)` |

The daily job fits both rules. `Daily` wins because it explains 3 items,
not 1. Move the rules anywhere in the file and the answer stays the
same.

`Annual` uses the site wildcard. `RWS-A` has more than 100 analytes in
its permit chain. The wildcard item fits when the job has any measurement
at `RWS-A`, and it scores 1. The 100 analytes do not make the score 100.
This works because `RWS-A` belongs only to `Annual`. If two rules share a
site, list one or two named anchor tests instead, so the score shows
which rule explains more of the job. Remember that a `require` wildcard
item allows other sites in the job too. To reject a site, use `forbid`
with `parameter: "*"`.

`Weekly` uses `any` because a weekly job carries one of several panels.
`Monthly` and the outfall rules can start on `any` as well, then move to
`require` once you know the lab always sends the full panel.

### Why this is easy to write

- Most rules need only `require`: list what the report always has.
- For a chain with many tests at a site that belongs to one type, use
  `parameter: "*"` with that site.
- `any` is for a list of alternatives, such as the weekly panels.
- `forbid` is rare. Use it for a real exception, such as "not when
  nitrate is present".
- No rule has to know where it sits in the file.

### Version change: v1 is retired

v1 is retired. Do not keep a v1 loader, a `triggers` fallback or a
two-format schema. After the plan is done and the file tree is clean, v2
is the only pattern format. The v2 file uses `version: 2`, the
`patterns:` envelope, `require` / `any` / `forbid` and the site wildcard
described above.

---

## 6. Quirks found while writing this page

1. **`weekdays` is in the code but not in the schema.**
   `GenerateNames` reads an optional `weekdays` list and filters by day.
   `schemas/patterns.schema.json` does not list `weekdays` and sets
   `additionalProperties: false`. In VS Code, a pattern that uses
   `weekdays` shows as an error, even though the engine accepts it.
2. **`weekdays` does not pick the holiday rule.** The check only looks
   at the day name. A lab closure on a Wednesday still lands in the
   daily bucket. `patterns.yaml` says those few jobs a year are fixed by
   hand. `weekdays` is a leftover of the old `Mon` ... `SatSun` scheme;
   section 0 explains the frequency scheme that replaced it.
3. **Day name depends on the machine clock.**
   `weekday()` does `new Date(date).toLocaleDateString(...)`. If
   `sample_date` has no time zone, the date is read in local time. A
   string with a time zone and a late hour can roll to the next day in
   some zones.
4. **No trim on parameter names.** A space at the end of the cell makes
   the trigger miss. The job then falls to `Unknown (X)`. v2 must
   normalize match text: ignore case, trim ends, and collapse repeated
   spaces.

---

## 7. What this means for the plan

This reading sets the direction for `docs/PLAN.md`:

- **Step 2 (`validate`):** the schema must match the engine. Do not add
  `weekdays` as a match gate. It belonged to the old pickup schedule.
  v1 is retiring, so do not carry a v1-only key forward.
- **Step 3 (`pattern lint`):** lint should report what order hides. At
  minimum:
  - the same `name` in more than one place;
  - two rules whose items can appear in the same job, with a note of
    which one wins by order today (for example `Daily` and `Weekend` on
    `EFA-2` solids);
  - a rule that can never win, because an earlier rule always matches
    its items first.
- **Step 5 (extract the matcher):** move the current rule to
  `src/core/patternEngine.ts` unchanged, so tests pin the behaviour.
  Do not hide the problem. Test it as it is.
- **Step 8 (DSL v2):** v1 is retired; v2 is the only format. A pattern
  uses `require` (all), `any` (one or more) and `forbid` (none), plus
  the `parameter: "*"` site wildcard. The engine scores each fitting
  pattern by how many of its `require` and `any` items are in the job.
  The highest score wins. A tie is classed as `(X)`, not settled by
  order. Step 8 writes this choice in the Futurenomicon.
