---
name: doubt
description: Use when the user doubts a claim, answer, or recommendation and wants every claim it rests on verified against code, docs, or prior art before anyone acts on it
disable-model-invocation: true
---

# Doubt

Treat your recent answer, recommendation, claim, assertion, or premise (or `$ARGUMENTS`) as untrusted. Verify each claim it rests on against a primary source. Reasoning alone does not verify a claim.

## Invocation

- `/doubt`: doubt the last answer and every recommendation in it
- `/doubt <claim or topic>`: doubt that claim only

## Process

1. **List the claims.** Write each factual claim that the answer or a recommendation depends on as one line. Include:
   - claims you labeled "assumption", "probably", or "unverified"
   - claims carried over from earlier turns, PR descriptions, READMEs, issue text, or subagent reports
   - claims about what something does NOT do, or that "nothing else" uses it
2. **Pick a method for each claim** and run it:

   | Claim is about                                       | Method                                                                                                                                                                                                                |
   | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Behavior of code in this repo or its dependencies    | Trace the full path in the code, using the installed dependency version in `node_modules`, not memory. If the result depends on runtime (timing, cookies, config merge, ordering), run a probe: the smallest script that calls the function under test, not the test suite |
   | Third-party APIs, CLIs, packages, services, product settings   | **REQUIRED SUB-SKILL:** use read-the-damn-docs                                                                                                                                                                        |
   | Whether an approach is right, or how others solve it | Prior art: `git log -S`, `git blame`, the PR and review threads (`gh pr view --comments`), upstream source, GitHub code search                                                                                        |
   | A cause ("X fails because Y")                        | Find the evidence that would separate Y from the other causes, such as a log diff, a cache key, or a rerun, and check it                                                                                              |

3. **Try to break each claim.** Write down the case that would make it false, then check that case: the default config and not only the custom one, all N items and not one example, the full output and not a truncated one (`head`, `tail`, a diff stat).
4. **Clean up.** Delete probe files and restore generated files that the probe changed.

## Not evidence

- Your earlier answer, or the confidence you had in it
- The same source that produced the claim (a PR description cannot verify itself)
- "It should", "it is likely", "by design"
- A search that returns nothing, unless you show the exact query and scope

## Report

1. One line: did any recommendation change?
2. A table:

   | Claim | Verdict                             | Evidence                                           |
   | ----- | ----------------------------------- | -------------------------------------------------- |
   | ...   | Holds / Wrong / Partly / Unverified | `file:line`, command plus result, doc URL, PR link |

   A claim is Unverified only if you state what blocked the check, such as no access or a missing credential.

3. For each Wrong or Partly claim: what it changes, and what would have caught it earlier.
4. Updated recommendations. If a recommendation still depends on an Unverified claim, say it is conditional and name that claim.
