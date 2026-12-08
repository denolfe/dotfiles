// CI and PR for each checkout's upstream head. With an open PR that has required checks, only those
// count; otherwise every Actions run on the head does. gh runs on the checkout's machine.
// Adapted from better-sidebar/git/ci.js and t3-inbox/ci.js (orca port of JinJieBeWater/herdr-t3, Apache-2.0).
import { checking, exec, machines } from "herdr";
import { requiredChecks, actionRuns, ciSummary, prFacts, webUrl } from "./ci-model.js";

// The head is local git (cheap, often); checks are GitHub calls, asked again while one runs,
// when the head moves, or once settled. A failed call (no GitHub remote, no auth) waits longer.
const HEAD_FRESH = 15_000, RUNNING_FRESH = 20_000, SETTLED_FRESH = 300_000, FAILED_FRESH = 600_000, TIMEOUT = 10_000;
const SHA = /^[0-9a-f]{40,64}$/;
const placeKey = (on, cwd, branch) => JSON.stringify([on ?? null, cwd, branch]);

/** GitHub's icon and color per state: red x, yellow dot, green check. */
export const ciLook = (state, t) => ({ failed: ["x", t.ansi1], running: ["dot-fill", t.ansi3], passed: ["check", t.ansi2] })[state];

/** Opens a GitHub page in the default browser on this Mac; https only. */
export function openWeb(url) {
  if (webUrl(url)) exec("open", [url]).catch(() => {});
}

export function checkoutCi() {
  const places = new Map(), lanes = new Set();
  let wanted = new Set(), closed = false;
  const due = (p) => wanted.has(p.key) && p.until <= Date.now();

  async function head({ on, cwd }) {
    const r = await exec("git", ["--no-optional-locks", "rev-parse", "@{upstream}"], { cwd, on, timeout: TIMEOUT });
    const sha = r.code === 0 ? r.stdout.trim() : "";
    return SHA.test(sha) ? sha : null;
  }

  // The branch's PR, open or not (gh picks the latest); null without one.
  async function pullRequest({ on, cwd }) {
    const r = await exec("gh", ["pr", "view", "--json", "number,title,url,state,isDraft"], { cwd, on, timeout: TIMEOUT });
    if (r.code !== 0) return null;
    try { return prFacts(JSON.parse(r.stdout)); } catch { return null; }
  }

  async function probe(p) {
    const now = Date.now();
    const sha = await head(p).catch(() => null);
    if (!sha) return { mark: null, pr: null, sha: null, runsUntil: 0 };
    if (sha === p.sha && p.runsUntil > now) return { mark: p.mark, pr: p.pr, sha, runsUntil: p.runsUntil };
    const pr = await pullRequest(p).catch(() => null);
    const checks = pr
      ? requiredChecks(await exec("gh", ["pr", "checks", "--required", "--json", "name,bucket,link"], { cwd: p.cwd, on: p.on, timeout: TIMEOUT }).catch(() => ({ code: 1, stdout: "" })))
      : null;
    const list = checks ?? actionRuns(await exec("gh", ["run", "list", "--commit", sha, "--limit", "50", "--json", "status,conclusion,workflowName,url"], { cwd: p.cwd, on: p.on, timeout: TIMEOUT }).catch(() => ({ code: 1, stdout: "" })));
    if (!list) return { mark: null, pr, sha, runsUntil: now + FAILED_FRESH };
    const mark = ciSummary(list);
    // Nothing said yet may be a push GitHub hasn't started on: ask again soon.
    return { mark, pr, sha, runsUntil: now + (!mark || mark.state === "running" ? RUNNING_FRESH : SETTLED_FRESH) };
  }

  function drain(cx) {
    const next = new Set([...places.values()].filter(due).map((p) => p.on));
    for (const on of next) {
      if (lanes.has(on)) continue;
      lanes.add(on);
      // The task's own cx: a redraw through the timer's cx does nothing once its callback returns.
      cx.spawn(async (cx) => {
        try {
          for (let p; !closed && (p = [...places.values()].find((p) => p.on === on && due(p)));) {
            p.pending = true;
            const found = await probe(p).catch(() => null);
            p.pending = false;
            if (places.get(p.key) !== p || !wanted.has(p.key)) continue;
            p.until = Date.now() + HEAD_FRESH;
            p.sha = found?.sha ?? null;
            p.runsUntil = found?.runsUntil ?? 0;
            const mark = found?.mark ?? null, pr = found?.pr ?? null;
            if (JSON.stringify([p.mark, p.pr]) === JSON.stringify([mark, pr])) continue;
            p.mark = mark;
            p.pr = pr;
            cx.notify();
          }
        } finally { lanes.delete(on); }
      });
    }
  }

  return {
    /** @returns {{ mark: import("./ci-model.js").CiMark | null, pr: import("./ci-model.js").PrFacts | null } | null} */
    get(on, cwd, branch) {
      const p = places.get(placeKey(on, cwd, branch));
      return p ? { mark: p.mark, pr: p.pr } : null;
    },
    /** @param {{ on: string | null, cwd: string, branch: string | null }[]} list checkouts with an upstream */
    tick(list, cx) {
      if (closed || checking()) return;
      const online = new Set(machines().filter((m) => m.layout === "ready").map((m) => m.name));
      const requests = new Map();
      for (const { on, cwd, branch } of list) {
        if (!branch || !cwd || (on && !online.has(on))) continue;
        requests.set(placeKey(on, cwd, branch), { on: on ?? null, cwd });
      }
      wanted = new Set(requests.keys());
      for (const [key, p] of places) if (!wanted.has(key) && !p.pending) places.delete(key);
      for (const [key, at] of requests) if (!places.has(key)) places.set(key, { key, ...at, until: 0, pending: false, mark: null, pr: null, sha: null, runsUntil: 0 });
      if ([...places.values()].some((p) => !lanes.has(p.on) && due(p))) drain(cx);
    },
    close() { closed = true; places.clear(); wanted.clear(); },
  };
}
