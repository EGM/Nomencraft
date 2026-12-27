# Futurenomicon

## 🜁 Chapter: The Day I Found the Doc Gods (and Chose Not to Become One)

*Document first uncovered and deciphered on the 12th of April, 2026*

### Overview

This chapter records a moment of accidental enlightenment: the day Present‑Me spent eight hours hunting for the structures that define the shape of Deno’s documentation output — and actually found them.  
Not in the CLI.  
Not in the TypeScript.  
Not in the docs.

But in the **Rust** source code of `deno_doc`.

This is the chronicle of that discovery, and the wise decision to put the idea in a box before it consumed the rest of the week.

### The Revelation

After hours of searching, Present‑Me uncovered the full, canonical schema for Deno’s documentation output.
Not a partial schema.  
Not a guess.  
Not a reverse‑engineered JSON sample.  
The **actual structs** that define:

- every `DocNode`
- every function signature
- every class, interface, enum, typedef
- every decorator
- every parameter
- every return type
- every location span
- every JSDoc tag Deno recognizes

All of it lives in the deno_doc repository on GitHub, implemented in Rust with absolute clarity.

The pipeline is:

1. deno_parse — parses TypeScript/JavaScript into AST
2. deno_doc — walks the AST and constructs semantic documentation nodes
3. deno_doc::json — serializes those nodes into the JSON returned by deno doc --json

This is the real source of truth.  
Everything else is downstream formatting.

### What This Means (In Theory)

With this knowledge, Present‑Me could:

- build a custom documentation generator
- build a Nomencraft‑native dialect renderer
- build a docblock validator
- build a linter for missing `@intent` and `@ai`
- build a full documentation pipeline that bypasses the CLI entirely

In other words:  
I now understand the documentation layer of Deno better than most of the internet.

### What This Means (In Practice)

I am **not** doing any of that today.

This idea is being placed gently into a box, sealed with ceremonial wax, and filed under:

> “Future‑Me can decide whether this becomes a tool, a library, or a cautionary tale.”

Present‑Me has already spent a full workday spelunking through Rust internals and VS Code extension quirks.  
Present‑Me is tired.  
Present‑Me has earned rest.  
But the knowledge is preserved here, in this chapter, so Future‑Me doesn’t have to rediscover it.

### Notes for Future‑Me

If you ever decide to revisit this:

- The structs you want are in `deno_doc/src/lib.rs` and `deno_doc/src/json.rs`.
- The JSON output is a direct serialization of those structs — no hidden transformations.
- The entire doc pipeline is deterministic and surprisingly clean.
- You could absolutely build a Nomencraft documentation engine on top of this.
- But only if you want to.
- And only when you have the energy.

Until then, this chapter stands as a record of the day Present‑Me found the doc gods and chose not to ascend.

## 🜁 Chapter: Considering `BaseServiceWithFailProtection`

This note records the architectural fork encountered on April 25, 2026, regarding catastrophic‑failure semantics in the service layer.

## Context

`FileService` is the first subsystem that mutates the world (filesystem).  
It therefore needs to distinguish between:

- **validation failures** (safe, pre‑operation)
- **operational failures** (catastrophic, mid‑operation)
- **fatal failures** (system‑level explosions)

Other services currently inheriting from `BaseService` do **not** mutate the world and therefore do **not** need catastrophic semantics today.

## Problem

If catastrophic‑failure logic is added directly to `BaseService`, then:

- all existing services inherit semantics they do not need
- all callers must adapt to a new result shape
- all tests must be updated
- error classification becomes mandatory everywhere
- BaseService becomes opinionated in a way that violates the project’s “clarity beats cleverness” principle

## Third Option™: `BaseServiceWithFailProtection`

Instead of modifying `BaseService`, introduce a subclass:

```ts
class BaseServiceWithFailProtection extends BaseService {
  // Adds:
  // - catastrophic failure detection
  // - operational vs validation error classification
  // - consistent undo semantics
  // - expanded result shape
}
```

`FileService` (and any future world‑mutating services) can inherit from this class:

```ts
export class FileService extends BaseServiceWithFailProtection { ... }
```

## Benefits

- No breaking changes to existing services
- No ripple effects through the codebase
- BaseService remains minimal and clear
- Catastrophic semantics are opt‑in
- Future services can migrate when needed
- Architecture evolves safely and intentionally

## Decision Status

**Deferred.**  
Present‑Me has chosen to implement `BaseServiceWithFailProtection` as an opt‑in layer.  
Future‑Me may later merge it into `BaseService` if/when more subsystems require catastrophic semantics

---

## 🜁 Chapter: Three Hour Car Ride

This was a discussion of "what ifs" I had with Cope on April 28, 2026.

The following are **summaries** of ideas and nonsense I had during a three hour car ride.
Basically, it's a burst of "Future-me" ideas to think about

### Future-me: remember the “env idea”?  

It wasn’t really about environment variables.  
It was about giving Nomencraft a memory.

#### Design goal

> Let the user set a persistent per-user output directory
without admin rights, without editing files manually,
and without relying on OS-level environment variables.

#### Proposed mechanism

> A user-local config file at ~/.nomencraft/config
    managed entirely by Nomencraft itself.

#### Example

> nomencraft config output .

#### Config file contents

> output_dir=/absolute/path

#### Resolution order

1. CLI flag -o
2. ~/.nomencraft/config
3. fallback behavior

#### Notes

    This keeps the UX lazy, predictable, and portable.
    No secrets, no admin rights, no OS-specific setup.

### Idea: Nomencraft user-defined path variables

#### Goal

    Allow users to define named folder shortcuts (e.g., $wwtp1, $wwtp2)
    and use them in CLI flags like -o $wwtp1.

#### Mechanism

    Store variables in ~/.nomencraft/config under a [paths] section.
    Nomencraft performs variable expansion before processing paths.

#### Example

    nomencraft config set wwtp1 .
    nomencraft -o $wwtp1

#### Notes

    - Not OS env vars; Nomencraft-specific.
    - Per-user, no admin rights needed.
    - Keeps CLI short and ergonomic for repetitive workflows.

### Idea: Nomencraft path variables

#### Prefix: use '@' instead of '$' to avoid shell expansion and folder-name collisions

#### Example

> nomencraft config set wwtp1 .
    nomencraft -o @wwtp1

#### Config

> [paths]  
    wwtp1 = "C:\\Data\\WWTP1"

#### Reasoning

> '$' conflicts with shell expansion and valid folder names.  
    '@' is visually distinct, rarely used in paths, and safe to parse.

### Nomencraft Path Variables (Prefix Decision)

#### Prefix: '@'

#### Reasoning

    '$' conflicts with shell expansion and is valid in folder names.
    ':' looks like a drive letter and confuses parsing.
    '@' is visually distinct, rarely used in paths, and safe to parse.

#### Usage

    nomencraft config set wwtp1 .
    nomencraft -o @wwtp1

#### Notes

    Future-me: if you ever wonder why '@' and not '$', 
    remember that shells eat '$', and Past-me was a dumbass.

#### Idea: Template-driven naming with variable substitution

#### Goal

    Support multiple facilities (WWTP1, WWTP2) with different naming conventions
    without hardcoding logic into the naming engine.

#### Mechanism

    Add variable substitution using '@' prefix.
    Add template syntax using {{@var}}.
    Allow naming templates to be defined in pattern files.

#### Example template

    "{{@date}} ({{@typeCode}}) EF Report for {{@location}}.xlsx"

#### Variables

    @date       → sample date
    @typeCode   → D/W/M/S
    @location   → WWTP1 or WWTP2 (user-defined)

#### Benefits

    - No brittle coupling between naming engine and facility logic
    - Patterns become self-contained
    - Users can define their own naming conventions
    - Supports future facilities without code changes

### Idea: Template functions inside naming patterns

#### Goal

    Allow naming templates to include computed values, not just variables.
    Example: dayOfWeek(@date), formatDate(@date, "yyyy-MM-dd"), upper(@owner)

#### Syntax

    {{functionName(argument1, argument2)}}
    {{@variable}}
    {{function(@variable)}}

#### Example

    "{{@date}} ({{@typeCode}}) {{dayOfWeek(@date)}} EF {{@owner}}.xlsx"

#### Benefits

    - Supports facility-specific naming conventions
    - Avoids brittle hardcoded logic
    - Allows patterns to define their own naming rules
    - Future-proof: new functions can be added without breaking old templates

#### Notes

    This is the moment Nomencraft becomes a small templating engine.
    Future-me: don’t panic. This is a good thing.

### Nomencraft Naming Rules (Foundational)

1. Variables
   - Begin with '@'
   - Must be defined before use
   - Resolution order: pattern → config → built-in

2. Template Syntax
   - All expressions use {{ ... }}
   - Supports variables, functions, nested expressions
   - Whitespace inside braces is ignored

3. Functions
   - Pure and deterministic
   - Accept variables or literals
   - Unknown functions = error

4. Pattern-defined Naming
   - Patterns may define naming templates
   - Pattern template overrides global template
   - Global template used if none defined

5. Substitution Pipeline
   1. Parse template
   2. Resolve variables
   3. Evaluate functions
   4. Assemble string
   5. Validate filename

6. Error Handling
   - All errors explicit
   - Point to exact location in template

7. Extensibility
   - New functions must not break old templates
   - Pattern files should be versioned
   - User config may override global template

### Variable Defaults (Critical Rule)

#### Syntax

    {{@variable}}                → strict variable (must exist)
    {{@variable:defaultValue}}   → variable with fallback

#### Rules

    - If @variable is defined, use its value.
    - If @variable is not defined and a default is provided, use the default.
    - If @variable is not defined and no default is provided, throw an error.

#### Rationale

    Strict variables prevent silent corruption.
    Defaulted variables reduce boilerplate and support flexible naming.
    This rule keeps templates expressive but safe.

### Idea: Open Pipeline / Component Substitution

#### Goal

    Allow users to replace or extend pipeline components (e.g., custom Excel parser,
    custom ShowData, new pre/post-processing steps).

#### Rules

    1. Components must declare a contract (input, output, errors, config).
    2. Pipeline is defined as an ordered list of components.
    3. Components must be discoverable (built-in or user-provided).
    4. Components must be pure (no global state).
    5. Components must be deterministic.
    6. Components must be composable (output type of one matches input of next).
    7. Components must be versioned for compatibility.

#### Notes

    This transforms Nomencraft from a fixed tool into an extensible framework.
    Future-me: this is how you avoid brittle coupling and enable new workflows.

### Pipeline Caching Rules

#### Nomencraft may cache

    - Parsed templates (AST)
    - Parsed pattern files
    - Pipeline graph (ordered components)
    - Component metadata (version, contract)

#### Nomencraft must NOT cache

    - Input files
    - Excel contents
    - File system state
    - Output data

#### Invalidation rules

    - If template text changes → invalidate template cache
    - If pattern file changes → invalidate pattern cache
    - If pipeline definition changes → invalidate pipeline cache
    - If component code changes → invalidate component cache

#### Rationale

    Cache structure (stable), not data (volatile).
    Ensures speed without stale behavior.

### Compiled Template Storage

#### Goal

    Store parsed templates (AST) for fast reuse across runs.

#### Storage

    ~/.nomencraft/cache/templates/<hash>.json

#### Contents

    - templateHash (hash of original template text)
    - engineVersion (template engine version)
    - patternVersion (pattern file version)
    - ast (serialized template AST)

#### Invalidation

    - If template text changes → recompile
    - If engine version changes → recompile
    - If pattern version changes → recompile
    - If component version changes → recompile

#### Rationale

    Cache structure, not data.
    Ensures fast startup and zero stale behavior.

### Nomencraft Template AST

#### Node Types

    LiteralNode:
        type = "Literal"
        value = string

    VariableNode:
        type = "Variable"
        name = string
        default = optional string

    FunctionNode:
        type = "Function"
        name = string
        args = array of nodes

    TemplateNode:
        type = "Template"
        children = array of nodes

#### Rules

    - Variables and functions appear only inside {{ ... }}.
    - Arguments to functions are nodes (allowing nesting).
    - TemplateNode is the root container.
    - AST is deterministic and safe to serialize.

### Template Engine Decision

Do not embed Jinja, Liquid, or Handlebars directly.
They are too large, too web-focused, and assume HTML escaping,
string-only variables, and silent failure on missing variables.

#### Instead

    - Borrow their syntax ({{ ... }})
    - Borrow their AST concepts
    - Borrow their function-call grammar
    - Borrow their error-reporting style

#### But implement a micro-engine tailored to Nomencraft

    - Typed variables (dates, sample types, metadata)
    - Strict missing-variable errors
    - Pure deterministic functions
    - No escaping
    - No loops, blocks, or HTML features
    - Easy caching
    - Easy embedding in pattern files

#### Rationale

    Cannibalize the ideas, not the engines.

### Nomencraft Template Engine Architecture

#### Stages

    1. Tokenizer
        - Converts template text into tokens
        - Recognizes {{ }}, @var, defaults, functions, literals

    2. Parser
        - Converts tokens into an AST
        - Enforces grammar
        - Produces TemplateNode, VariableNode, FunctionNode, LiteralNode

    3. AST
        - Pure data structure
        - Safe to serialize and cache
        - Deterministic

    4. Evaluator
        - Walks the AST
        - Resolves variables
        - Applies defaults
        - Evaluates functions
        - Concatenates literals

    5. Output
        - Final filename string

#### Notes

    Variables are strings at the edges, but semantically typed internally.
    This architecture is simple, fast, and extensible.

### Alternative Reality Language Choice

#### Observation

    As Nomencraft evolves toward a templating engine, parser, AST, evaluator,
    and pluggable pipeline, the architecture resembles compiler engineering.

#### Implication

    Rust is a natural fit for this kind of system:
        - deterministic execution
        - strong typing
        - zero-cost abstractions
        - safe plugin boundaries
        - fast CLI startup
        - excellent parsing libraries
        - long-term maintainability

#### Reality

    TypeScript was the correct choice for early exploration and rapid iteration.
    Rust may be the correct choice for a future rewrite once the design stabilizes.

#### Conclusion

    Not a mistake — just a future possibility.

#### Language Reflection

#### Observation

    Nomencraft began as a fast-moving prototype. TypeScript was the right choice
    because I needed speed, flexibility, and familiarity.

#### Current Reality

    The project has evolved into a deterministic, AST-driven, pluggable pipeline
    with caching, parsing, and component contracts. This is compiler territory.

#### Implication

    Rust aligns naturally with the long-term architecture:
        - deterministic execution
        - strong typing
        - safe plugin boundaries
        - fast CLI startup
        - excellent parsing libraries
        - long-term maintainability

#### Conclusion

    TypeScript was the correct choice for exploration.
    Rust may be the correct choice for the stable, future version.
    Python and C# are less aligned with the emerging architecture.

### Incremental Rust Port Strategy

1. Port the core engine first:
    - template parser
    - AST
    - evaluator
    - pattern loader
    - cache system

2. Keep the TypeScript CLI and call into Rust via FFI or WASM.

3. Port the pipeline runtime next:
    - component contracts
    - deterministic execution

4. Keep plugins in TypeScript:
    - Rust hosts Deno for plugin execution
    - Plugins remain easy to write and maintain

5. Optional future:
    - Add WASM plugin support for multi-language extensibility

#### Rationale

    Rust provides correctness and performance.
    TypeScript provides ergonomics and extensibility.
    Incremental port avoids rewrites and preserves the ecosystem.

### Plugin Architecture Options

1. No Plugins (DSL-Only)
    - Patterns become expressive enough to replace scripting.
    - Simplest, safest, most deterministic architecture.

2. Rust Core + Embedded Scripting
    - Lua: tiny, fast, embeddable.
    - Rhai: Rust-native, safe, JS-like.
    - WASM: multi-language, sandboxed, future-proof.
    - Python: familiar but heavy.
    - TypeScript: powerful but heavy (via Deno embed).

3. Hybrid Model
    - Rust engine for performance and correctness.
    - TypeScript plugins for extensibility.
    - Most flexible, but highest complexity.

#### Conclusion

    Compiled patterns may eliminate the need for plugins entirely.
    If plugins remain desirable, Rhai or WASM are the most aligned with
    Nomencraft’s emerging architecture.

### Rhai Decision

#### Reason

    Rhai guarantees that any panic is a bug and will never panic the host.
    This aligns perfectly with Nomencraft’s deterministic, safety-first design.

#### Implications

    - Plugins cannot crash the engine.
    - Scripts run in a sandboxed, safe environment.
    - Rust integration is seamless.
    - Startup is instant.
    - Syntax is familiar (JavaScript-like).
    - No external runtime required (unlike Deno/Node/Python).

#### Conclusion

    Rhai is the ideal scripting layer for Nomencraft’s future architecture.
    It provides safety, determinism, and extensibility without runtime risk.

### Fresh CLI Replacement

#### Goal

    Replace the CLI with a Deno Fresh web interface and API layer.

#### Architecture

    - Keep the TypeScript engine unchanged.
    - Expose pipeline execution through Fresh API routes.
    - Build a UI in Fresh for selecting patterns, uploading files, and running jobs.
    - Optional: keep a thin CLI wrapper that calls the Fresh API.

#### Benefits

    - Modern UI for operators.
    - Zero-install usage.
    - API endpoints for automation.
    - Engine remains TypeScript.
    - Plugin system unaffected.

### Fresh Integration Concept

#### Goal

    Replace the CLI with a Deno Fresh web interface and API layer while keeping
    the TypeScript engine intact.

#### Architecture

    - Engine remains in TypeScript (tokenizer, parser, AST, evaluator, pipeline).
    - Fresh provides API routes that call the engine.
    - Fresh provides a UI for selecting patterns, uploading files, and running jobs.
    - Optional: CLI becomes a thin wrapper around Fresh API.
    - Plugin system remains flexible (TS, Rhai, or none).

#### Benefits

    - Operator-friendly UI.
    - Zero-install usage.
    - API endpoints for automation.
    - Engine remains unchanged.
    - Future Rust port remains possible.

### Fresh Communication Model

#### Preview

    Browser → POST /api/preview → Engine (preview mode)
    Engine returns proposed renames.
    Browser displays confirmation UI.

#### Confirm

    Browser → POST /api/execute → Engine (execute mode)
    Engine performs renames and returns results.

#### Notes

    - Engine remains pure TypeScript.
    - Fresh handles UI and API routing.
    - No state stored server-side.
    - Undo files and logs returned as JSON or downloadable blobs.

---

## 🜁 Chapter: The Pattern DSL (Require, Any, Forbid)

*Opened November 29, 2026. Revised December 27, 2026: the v2 draft now matches the settled match rule in `PatternMatching.md`. Implemented in Step 8: v2 is the only format, and `src/core/patternEngine.ts` is the one matcher.*

> Stale wording in earlier notes: `optional`, an explicit order key, and
> `weekday` as a match test. The settled draft uses `require`, `any`,
> `forbid`, a site wildcard and a score. List order is cosmetic. There is no
> `exact` or `+` modifier. v1 is retired: v2 is the only format.

### Where we are

A runtime pattern is six keys, written by hand, in an ordered YAML list. The schema
(`schemas/patterns.schema.json`) now keeps VS Code honest about spelling, types and
obvious nonsense. That is the whole safety net, and it is a good one — but it only
checks that a pattern is *well formed*, not that it can *express* what Future‑Me
wants to express.

### Where the current shape hurts

1. **Order is the only precedence.** `findMatchedPattern` walks the list and stops at
   the first hit. That is why `Daily` has to sit above `Weekend`, where it is easy to
   bump out of place and silently hand every daily job to the weekend pattern.
   Nothing in the file says "I am the specific one"; the reader has to infer it from
   taste.

2. **Triggers are only presence tests, joined with OR.** A trigger is `parameter` +
   `sites`, both required. There is no way to say "all of these", "one of these" or
   "none of these", and an extra test never raises the score. The match sees only
   "some trigger is present", not which report fits best.

3. **No negation.** You cannot say "weekly, except when nitrate is present". The only
   workaround is to put a narrower pattern first and rely on ordering, which brings us
   back to point 1.

4. **Sections do not exist.** The Ditch #3/#4/#5 list is repeated per trigger. The seven
   `MWC-*` sites are repeated three times. They are the same idea wearing three hats,
   and nothing in the file says so.

5. **Names live in the engine.** `EF WWTP1`, `Lab EF`, `J{job}` are string literals in
   `GenerateNames`. Adding WWTP2 means editing TypeScript, even though the Futurenomicon
   has been promising `{{@location}}` templates for a while now.

6. **The lab's calendar leaks into matching.** `Daily` and `Weekend` are labels for
   the days each chain is most likely to arrive; a holiday can move a chain. The old
   `weekdays` filter came from the old `Mon` ... `SatSun` pickup chains, where Thursday
   held Daily and Weekly together and `SatSun` held two dates. The new frequency
   scheme makes each chain one atomic job. v2 matches by content and drops `weekday`
   as a match gate. See `PatternMatching.md` section 0.

### Direction: `version: 2`

v1 is retired. After the plan is done and the file tree is clean, v2 is the only
format. Do not build a dual loader or a two-format schema. The new file uses an
envelope:

```yaml
version: 2

patterns:                       # the envelope holds patterns, not hard rules
  - name: Weekend
    code: S
    type_word: Daily
    require:                    # every item must be present
      - parameter: Total Suspended Solids
        sites: [EFA-2]
    date_format: day_of_week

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

  - name: Weekly
    code: W
    type_word: Weekly
    any:                        # at least one item must be present
      - parameter: Total Suspended Solids
        sites: [INF-1, EFA-1]
      - parameter: Carbonaceous Biochemical Oxygen Demand
        sites: [INF-1]
    date_format: fixed

  - name: Annual
    code: A
    type_word: Annual DW
    require:
      - parameter: "*"          # any parameter at this site
        sites: [RWS-A]
    date_format: fixed

  - name: ScrewpressSolids
    code: PS
    type_word: Screwpress % Solids
    require:
      - parameter: Total Solids
        sites: [Screwpress]
    forbid:                     # presence disqualifies the rule
      - parameter: Nitrate as N
        sites: [Screwpress]
    date_format: fixed
```

The top-level key is `patterns:`, not `rules:`. A pattern describes a
likely shape ("it looks like this"), not an exact, unchangeable rule.

`require`, `any` and `forbid` are the match keys. `optional` is dropped: it
would not change a fit, so it is only a key to learn.

- `require`: every listed item must be present.
- `any`: at least one listed item must be present, if the key is used.
- `forbid`: no listed item may be present.
- An item always has `parameter` and `sites`. The wildcard is
  `parameter: "*"`, meaning any parameter at those sites.

The earlier `sections` helper is left out of this draft. It can return later
as sugar only if it expands to items. The match engine sees only
`{parameter, sites}` items.

### Score and extras

A rule fits when all `require` items are in the job, at least one `any` item
is in the job (if `any` is given), and no `forbid` item is in the job. Each
fitting rule gets a score: the number of declared `require` and `any` items
present in the job. One item counts once, even if the job has several samples
at that site. The highest score wins. A tie is classed as type `(X)` and is
not moved; order does not break it.

`require` sets a minimum, not an exact list. Extra measurements that no item
names are ignored: they do not stop the rule from fitting and do not add to
the score. So `Daily` beats `Weekend` on a job with TSS, CBOD and Fecal
(score 3 against 1), even when a fourth test is present. To reject a known
extra item, use `forbid`.

There is no `exact` or `+` modifier. A rule that must reject a known test
uses `forbid`. A full-panel exact check is a different idea with an unclear
scope (whole job, one sample, or one site). Keep it out until a real need and
a tight definition exist.

### Site wildcard

`parameter: "*"` means any parameter at the item's sites. Write it in quotes;
an unquoted `*` is a YAML alias. Only the full value is a wildcard. The item
keeps the normal shape and works in `require`, `any` and `forbid`. It scores 1
when the job has any measurement at those sites, not 1 per analyte. It tests
only the site: a `require` wildcard still allows other sites in the job. The
`Annual` rule above uses it for a chain with more than 100 analytes at
`RWS-A`, a site that belongs only to `Annual`. If two rules share a site, use
named anchor tests instead so the score shows which rule explains more. To
reject a site, use `forbid` with `parameter: "*"`.

Lists are unordered. A rule does not need `after`, `priority` or a special
position in the file. Earlier wording that kept order meaningful, or that
implied an exact match, is stale. The settled rule is score, with ties classed
as `(X)`.

### Design rules (non-negotiable, or it becomes a scripting language)

- **Declarative only.** No expressions, loops or user functions. Match items use
  only `parameter` and `sites`; the one wildcard is `parameter: "*"`. Do not bring
  `weekday` back into matching. Date stays in naming and quarter logic.
- **Unknown keys are errors**, in the schema *and* at load time. Half the value of a
  DSL is refusing to guess what you meant.
- **Order is cosmetic.** Rules are scored by the declared items they hold; the
  highest score wins and a tie becomes `(X)`. There is no `after:` or `priority:` key.
  v1 and its first-match-wins engine are retired.
- **Winning is checkable.** A rule that can never win (because another rule always
  scores higher, or its `forbid` conflicts with a `require`) should be reported, not
  discovered in April.
- **No silent fallbacks.** If a rule matches and a required template variable is
  missing, fail loudly. `Unknown (X)` rows are a debugging aid, not a feature.

### Prerequisites before any of this

1. Lift the matcher out of `GenerateNames` into one pure module
   (`src/core/patternEngine.ts`): `appliesOn`, `weekday`, `findMatchedPattern`,
   `generateNames`. CLI, tests and any future server must share one implementation, or
   the schema will document a language the engine does not speak.
2. Replace the schema with the v2 document shape. Do not keep a `oneOf` for a v1
   array: v1 is retired.
3. Add `nomencraft pattern lint` next to `validate`: report duplicate `name`s across
   files, rules that can never win, rules that always tie another rule, wildcard
   items on shared sites, and item combinations no example file uses.

### Open questions for Future‑Me

- **Resolved:** `weekday` is not a v2 match predicate. Date stays for naming and
  quarter logic, not for picking the pattern.
- **Resolved:** `optional` is dropped. Extras are allowed under `require` and
  ignored in the score. `any` covers alternatives.
- **Resolved:** no `exact` or `+` modifier. Use `forbid` for a known exclusion.
- **Resolved:** matrix is not a match key. The same parameter and site will
  always be in the same matrix. Normalize all matching text: ignore case,
  trim leading/trailing spaces, collapse repeated spaces (`EFA-2` =
  `efa-2`).
- **Resolved:** one workbook is one job. Sheets share the same job number,
  and the job date is the earliest sample date across the sheets.
- **Resolved:** a failed non-empty sheet, or an ambiguous tie, becomes type
  `(X)` and is not dropped. In a real run (`--copy` or `--move`), rename it
  in place in the input folder and do not copy or move it. If the rename
  fails, report the error and leave the files untouched.
- **Resolved:** v1 is retired. v2 is the only pattern format after the plan
  and the clean file tree.
- **Resolved for matching:** a closure calendar is not needed to pick a pattern,
  because weekday is not a match gate. It could still help naming if a holiday
  changes the output name.
- **Resolved (Step 6):** `code` and `type_word` survive. Patterns may add `excel:` and `pdf:` templates with `{{date}}`, `{{code}}`, `{{type_word}}`, `{{lab}}`, `{{plant}}` and `{{job}}`. Without a template the built-in name is used. `name:` stays the human label.
- **Resolved (Step 8):** no `sections` helper for now. Items are written out in each file. If a helper returns, it expands to items and is file-local.
- **Resolved (Step 6 and Step 8):** both. `lab` and `plant` are template variables, with built-in defaults `EF` and `WWTP1`. Plants are separated by pattern files chosen with `-p wwtp2_*` or a prefix.

No rush. A bad DSL is worse than YAML with six keys.

