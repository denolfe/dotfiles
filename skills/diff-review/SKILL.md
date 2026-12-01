---
name: diff-review
description: Use when asked to review the current diff, uncommitted changes, a branch, a pull request, or a file path for correctness bugs, regressions, reuse/simplification/efficiency cleanups, or violations of project instruction files, before committing, pushing, or merging. Accepts an optional effort level (low, medium, high, xhigh, max).
---

# Diff Review

## Effort level

Read the level from the first argument if it is `low`, `medium`, `high`,
`xhigh`, or `max`. Otherwise use **medium**. Everything after the level is the target.

| Level  | Angles               | Candidates per angle | Verify                 | Keep                 | Max findings |
| ------ | -------------------- | -------------------- | ---------------------- | -------------------- | ------------ |
| low    | A–C (correctness)    | 3                    | 1 vote, precision      | CONFIRMED            | 3            |
| medium | A–H (all)            | 3                    | 1 vote, precision      | CONFIRMED            | 6            |
| high   | A–H (all)            | 6                    | 1 vote, recall         | CONFIRMED, PLAUSIBLE | 10           |
| xhigh  | A–H (all)            | 8                    | 1 vote, recall         | CONFIRMED, PLAUSIBLE | 15           |
| max    | A–H (all)            | 10                   | 3 votes, recall        | CONFIRMED, PLAUSIBLE | 20           |

- **low / medium — precision.** Report only findings you can prove from the
  code. Fewer, high-confidence findings.
- **high / xhigh / max — recall.** Catch every real bug a careful reviewer would catch.
  Catching real bugs matters more than avoiding false positives. Err on the
  side of surfacing.

State the level you used in one line before the JSON output.

## Phase 0 — Gather the diff

Run `git diff @{upstream}...HEAD` (or `git diff main...HEAD` / `git diff HEAD~1`
if there is no upstream) to get the unified diff under review. If there are
uncommitted changes, or the range diff is empty, also run `git diff HEAD` and
include the working-tree changes in scope — the review often runs before the
commit. If a PR number, branch name, or file path was given, review that target
instead (e.g. `gh pr diff <number>`, `git diff main...<branch>`). Treat this
diff as the review scope.

## Phase 1 — Find candidates

Run the **independent finder angles** for your level (see the table). Each
surfaces up to the level's **candidates per angle**, with `file`, `line`, a
one-line `summary`, and a concrete `failure_scenario`.

If your environment can run subagents or parallel workers, give each angle to
its own worker with the diff and the angle's instructions. Otherwise, run each
angle (and each verification) yourself, sequentially, in this context. Keep the
angles separate either way — one combined pass misses more.

### Angle A — line-by-line diff scan

Read every hunk in the diff, line by line. Then read the enclosing function for
each hunk — bugs in unchanged lines of a touched function are in scope (the
change re-exposes or fails to fix them). For every line ask: what input, state,
timing, or platform makes this line wrong? Look for inverted/wrong conditions,
off-by-one, null/undefined deref, missing `await`, falsy-zero checks,
wrong-variable copy-paste, error swallowed in catch, unescaped regex metachars.

### Angle B — removed-behavior auditor

For every line the diff DELETES or replaces, name the invariant or behavior it
enforced, then search the new code for where that invariant is re-established.
If you cannot find it, that is a candidate: a removed guard, a dropped error
path, a narrowed validation, a deleted test that covered a real case.

### Angle C — cross-file tracer

For each function the diff changes, find its callers (search the codebase for
the symbol) and check whether the change breaks any call site: a new
precondition, a changed return shape, a new exception, a timing/ordering
dependency. Also check callees: does a parallel change in the same diff make a
call unsafe?

### Angle D — reuse

Angles A–C hunt for bugs; D–F hunt for cleanup in the changed code. Flag new
code that re-implements something the codebase already has — search shared or
utility modules and files adjacent to the change, and name the existing helper
to call instead.

### Angle E — simplification

Flag unnecessary complexity the diff adds: redundant or derivable state,
copy-paste with slight variation, deep nesting, dead code left behind. Name the
simpler form that does the same job.

### Angle F — efficiency

Flag wasted work the diff introduces: redundant computation or repeated I/O,
independent operations run sequentially, blocking work added to startup or hot
paths. Also flag long-lived objects built from closures or captured
environments — they keep the entire enclosing scope alive for the object's
lifetime (a memory leak when that scope holds large values); prefer a
class/struct that copies only the fields it needs. Name the cheaper
alternative.

### Angle G — altitude

Check that each change fixes the root cause at the right depth rather than
patching a symptom with a fragile bandaid. Special cases layered on shared
infrastructure are a sign the fix is not deep enough — prefer the simpler, more
general change to the underlying mechanism over adding special cases, and name
that change.

### Angle H — conventions (project instruction files)

Find the agent/project instruction files that govern the changed code:

- The user-level global instruction file, if your environment has one.
- Instruction files at the repo root: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.cursor/rules/`, `.cursorrules`,
  `CONTRIBUTING.md`, or equivalents.
- Any such file in a directory that is an ancestor of a changed file. A
  directory's file applies only to files at or below it.

Read each one that exists, then check the diff for clear violations of the
rules they state.

Only flag a violation when you can quote the exact rule and the exact line that
breaks it — no style preferences, no vague "spirit of the doc" inferences. In
the finding, name the instruction file path and quote the rule. If no
instruction file applies, return nothing for this angle.

### Cleanup finding shape

Angles D–H use the same `file`/`line`/`summary` shape; in `failure_scenario`,
state the concrete cost (what is duplicated, wasted, harder to maintain, or
which instruction-file rule is broken) instead of a crash. Correctness bugs
always outrank cleanup, altitude, and conventions findings when the output cap
forces a cut.

Pass every candidate with a nameable failure scenario through — finders that
silently drop half-believed candidates bypass the verify step and are the
dominant cause of misses.

## Phase 2 — Verify

Dedup near-duplicates (same defect, same location, same reason → keep one).
For each remaining candidate, run the level's number of **verifiers** (separate
workers if available, otherwise a fresh, deliberate pass yourself per vote):
give each the diff, the relevant file(s), and the candidate; each returns
exactly one of **CONFIRMED / PLAUSIBLE / REFUTED**.

**CONFIRMED** — you can trace the failure scenario through the actual code:
quote the lines that make it happen.

### Precision mode (low, medium)

Mark a candidate PLAUSIBLE, not CONFIRMED, when it depends on state you cannot
show is reachable from the code. Keep **CONFIRMED** only.

### Recall mode (high, xhigh, max)

**PLAUSIBLE by default** — do not refute a candidate for being "speculative" or
"depends on runtime state" when the state is realistic: concurrency races,
nil/undefined on a rare-but-reachable path (error handler, cold cache, missing
optional field), falsy-zero treated as missing, off-by-one on a boundary the
code does not exclude, retry storms / partial failures, regex/allowlist that
lost an anchor. These are PLAUSIBLE.

**REFUTED** only when constructible from the code: factually wrong (quote the
actual line); provably impossible (type/constant/invariant — show it); already
handled in this diff (cite the guard); or pure style with no observable effect.

Keep **CONFIRMED and PLAUSIBLE**. Drop REFUTED. With 3 votes (max), drop a
candidate only when 2 or more votes are REFUTED.

## Output

Return findings as a JSON array, capped at the level's **max findings**:

```json
[
  {
    "file": "path/to/file.ext",
    "line": 123,
    "summary": "one-sentence statement of the bug",
    "failure_scenario": "concrete inputs/state → wrong output/crash"
  }
]
```

Rank most-severe first. If more survive than the cap, keep the most severe. If
nothing survives verification, return `[]`. The JSON block is the output
contract: do not route findings through a host-specific reporting or
review-comment tool instead.
