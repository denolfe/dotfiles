---
name: audit-tests
description: Use when the user wants to find low-value, tautological, redundant, or mock-only tests that were added or changed on the current branch
disable-model-invocation: true
---

# Audit Tests

Audit the tests that this branch adds or changes. Find tests that cannot fail when the code under test breaks, or that only repeat another test. `$ARGUMENTS` can limit the scope to paths.

## Scope

Tests this branch adds or changes, including uncommitted and untracked files. Audit only the changed test cases, not whole files. Read the code under test for each one.

## The question for each test

**If the behavior under test broke, would this test fail?** If the answer is no or unclear, the test is a finding.

| Smell              | Sign                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------- |
| Tautological       | Expected value comes from the same code or the same formula as the implementation        |
| Tests the mock     | Asserts on a value the test stubbed itself; the real code path does not run              |
| Call-only          | Only checks that a mock was called, and not the observable result                        |
| Cannot fail        | No assertion, or only `toBeDefined()` / truthy checks on a value that is always set      |
| Tests the platform | Checks language, framework, or library behavior (a setter sets, a type exists)           |
| Implementation pin | Locks private helpers, call order, or internal structure that a safe refactor changes    |
| Duplicate          | Same code path and same assertion as another test, with other input data                 |
| Trivial snapshot   | Snapshot of static or trivial output that nobody will review when it changes             |

## Break the code to verify

Before you change a source file, save a copy of it and restore from that copy. The working tree can have uncommitted changes that `git checkout` loses. After each restore, run `git diff` to confirm that the tree is the same as before.

1. **Borderline findings:** break the code under test (invert a condition, return a constant), run only that test, then restore.
2. **Changed code:** when the branch changes the code under test, put the base version of that file in place (`git show <base>:<path>`), run the new tests, then restore. If no new test fails, the change has no test. Report it as a gap.

## Do not flag

- A regression test for a bug that the branch fixes, even if it is small. Check the commit messages.
- A test that is the only coverage of a public contract or an error path.

## Report

1. One line: N tests audited, M findings.
2. A table, highest value of removal first:

   | Test (`file:line`) | Smell | Action                        | Why (one line) |
   | ------------------ | ----- | ----------------------------- | -------------- |
   | ...                | ...   | Delete / Rewrite / Merge into | ...            |

3. For each Rewrite: the assertion that would make the test fail when the behavior breaks.
4. Coverage gaps: each behavior that the diff adds or changes (a new condition, a new limit, a changed default) and that no test covers after you remove the findings. Include changes that the commit messages do not name, and ask if each one is intended.

Do not edit tests unless the user asks.
