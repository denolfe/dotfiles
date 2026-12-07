import { checking, exec, machines } from "herdr";

// The upstream's head is local git (cheap, often); its checks are GitHub calls, asked again only while
// one runs, or when the head moves. A failed call (no GitHub remote, no gh, no auth) waits longer.
const HEAD_FRESH = 15_000, RUNNING_FRESH = 20_000, SETTLED_FRESH = 300_000, FAILED_FRESH = 600_000, TIMEOUT = 10_000;
const FAILED = new Set(["failure", "timed_out", "startup_failure"]);
const SHA = /^[0-9a-f]{40,64}$/;
const placeKey = (on, cwd, branch) => JSON.stringify([on, cwd, branch]);

/** @typedef {{ state: "failed" | "running" | "passed" | null, name: string, url: string | null }} CiItem */

// Only a web page goes to `open`: anything else (a file, an app's scheme) it would launch.
const webUrl = (url) => typeof url === "string" && /^https:\/\/[^\s]+$/.test(url) ? url : null;
// A check's link is its job; the run's summary page shows every job. Links outside Actions stay as they are.
const RUN_PAGE = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+)\/job\/\d+/;
const runPage = (url) => url?.replace(RUN_PAGE, "$1") ?? null;

/** An Actions run as a CiItem: skipped, cancelled and neutral say nothing. */
export const fromRun = (r) => ({
  state: r.status !== "completed" ? "running" : FAILED.has(r.conclusion) ? "failed" : r.conclusion === "success" ? "passed" : null,
  name: r.workflowName,
  url: webUrl(r.url),
});
/** A PR check (`gh pr checks` bucket) as a CiItem: skipping and cancel say nothing. */
export const fromCheck = (c) => ({
  state: c.bucket === "fail" ? "failed" : c.bucket === "pending" ? "running" : c.bucket === "pass" ? "passed" : null,
  name: c.name,
  url: runPage(webUrl(c.link)),
});

/**
 * `gh pr view` JSON as the hover card's PR line: its state as GitHub's icons tell them apart.
 * @returns {{ number: number, title: string, url: string | null, state: "open" | "draft" | "merged" | "closed" } | null}
 */
export function prFacts(pr) {
  if (!Number.isInteger(pr?.number)) return null;
  const state = pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open";
  return { number: pr.number, title: String(pr.title ?? ""), url: webUrl(pr.url), state };
}

/** Opens a mark's page in the default browser, on this Mac whatever machine the card is on. */
export function openCi(url) {
  if (webUrl(url)) exec("open", [url]).catch(() => {});
}

/**
 * One commit's runs or checks as one mark: failed beats running beats passed. Null when none says anything.
 * @param {CiItem[]} items
 * @param {{ noun: string, unit: string }} words "CI"/"run" for Actions runs, "Required checks"/"check" for a PR's.
 */
export function ciSummary(items, { noun, unit }) {
  const said = items.filter((x) => x.state);
  if (!said.length) return null;
  const failed = said.filter((x) => x.state === "failed"), running = said.filter((x) => x.state === "running");
  const state = failed.length ? "failed" : running.length ? "running" : "passed";
  const names = [...new Set(failed.map((x) => x.name))];
  const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");
  const label = state === "failed" ? `${noun} failed: ${shown}${running.length ? ` (${running.length} running)` : ""}`
    : state === "running" ? `${noun} running: ${running.length} of ${said.length}`
    : `${noun} passed: ${said.length} ${unit}${said.length === 1 ? "" : "s"}`;
  // A click opens the first one the mark is about: a failure, else one still running, else one that passed.
  const url = said.find((x) => x.state === state && x.url)?.url ?? null;
  return { state, label, url };
}

// Memory only: each card's upstream head's CI as ciSummary's mark, null without one. With an open PR that has
// required checks, only those count; otherwise every Actions run on the head does.
// Same frame/flush shape as upstream.js: cards ask while drawing, flush probes what's due, one lane per machine.
// Herdr's exec takes an argument list and runs no shell.
export function inboxCi() {
  const places = new Map(), lanes = new Set();
  let wanted = new Set(), timer = null, closed = false;
  const due = (p) => wanted.has(p.key) && p.until <= Date.now();

  async function head({ on, cwd }) {
    const r = await exec("git", ["--no-optional-locks", "rev-parse", "@{upstream}"], { cwd, on, timeout: TIMEOUT });
    const sha = r.code === 0 ? r.stdout.trim() : "";
    return SHA.test(sha) ? sha : null;
  }

  async function runs({ on, cwd }, sha) {
    const r = await exec("gh", ["run", "list", "--commit", sha, "--limit", "50", "--json", "status,conclusion,workflowName,url"], { cwd, on, timeout: TIMEOUT });
    if (r.code !== 0) return null;
    const list = JSON.parse(r.stdout);
    return Array.isArray(list) ? list.map(fromRun) : null;
  }

  // The branch's PR's required checks; null without a PR or without required checks (gh says so on stderr).
  // Its exit code differs by version and output mode (8 pending, 1 failed without --json), so the JSON decides.
  async function required({ on, cwd }) {
    const r = await exec("gh", ["pr", "checks", "--required", "--json", "name,bucket,link"], { cwd, on, timeout: TIMEOUT });
    try {
      const list = JSON.parse(r.stdout);
      return Array.isArray(list) && list.length ? list.map(fromCheck) : null;
    } catch { return null; }
  }

  // The branch's PR, open or not (gh picks the latest); null without one.
  async function pullRequest({ on, cwd }) {
    const r = await exec("gh", ["pr", "view", "--json", "number,title,url,state,isDraft"], { cwd, on, timeout: TIMEOUT });
    return r.code === 0 ? prFacts(JSON.parse(r.stdout)) : null;
  }

  // The head on every visit; the PR and checks only when the head moved or their answer is due.
  async function probe(p) {
    const now = Date.now();
    const sha = await head(p).catch(() => null);
    if (!sha) return { mark: null, pr: null, sha: null, runsUntil: 0 };
    if (sha === p.sha && p.runsUntil > now) return { mark: p.mark, pr: p.pr, sha, runsUntil: p.runsUntil };
    const pr = await pullRequest(p).catch(() => null);
    // No PR, no required checks to ask for.
    const checks = pr ? await required(p).catch(() => null) : null;
    const list = checks ?? await runs(p, sha).catch(() => null);
    if (!list) return { mark: null, pr, sha, runsUntil: now + FAILED_FRESH };
    const mark = ciSummary(list, checks ? { noun: "Required checks", unit: "check" } : { noun: "CI", unit: "run" });
    // Nothing said yet may be a push GitHub hasn't started on: ask again soon.
    return { mark, pr, sha, runsUntil: now + (!mark || mark.state === "running" ? RUNNING_FRESH : SETTLED_FRESH) };
  }

  function drain(cx) {
    timer = null;
    const next = new Set([...places.values()].filter(due).map((p) => p.on));
    for (const on of next) {
      if (lanes.has(on)) continue;
      lanes.add(on);
      cx.spawn(async () => {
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
    frame() {
      const requests = new Map();
      let online;
      const ready = (on) => !on || (online ??= new Set(machines().filter((m) => m.layout === "ready").map((m) => m.name))).has(on);
      return {
        get({ machine: on, cwd, branch }, need = true) {
          if (!branch || !cwd || closed || checking() || !ready(on)) return null;
          const key = placeKey(on, cwd, branch);
          if (need) requests.set(key, { on, cwd });
          return places.get(key)?.mark ?? null;
        },
        // The branch's PR, read only: the card's own get keeps it fresh.
        pr({ machine: on, cwd, branch }) {
          if (!branch || !cwd || closed || checking()) return null;
          return places.get(placeKey(on, cwd, branch))?.pr ?? null;
        },
        flush(cx) {
          if (closed || checking()) return;
          wanted = new Set(requests.keys());
          const now = Date.now();
          for (const [key, p] of places) if (!ready(p.on) || (!wanted.has(key) && (p.pending || p.until <= now))) places.delete(key);
          for (const [key, at] of requests) if (!places.has(key)) places.set(key, { key, ...at, until: 0, pending: false, mark: null, pr: null, sha: null, runsUntil: 0 });
          if (!timer && [...places.values()].some((p) => !lanes.has(p.on) && due(p))) timer = cx.timer.after(0, drain);
        },
      };
    },
    close() { closed = true; timer?.cancel(); places.clear(); wanted.clear(); },
  };
}
