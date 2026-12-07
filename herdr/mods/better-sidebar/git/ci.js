// CI for each checkout's upstream head, as GitHub's mark: with an open PR that has required checks, only those
// count (a failure that isn't required stays hidden); otherwise every Actions run on the head does.
// The tick asks for every place (get) and probes what's due (flush), one lane per machine; rows read with need false.
// Herdr's exec takes an argument list and runs no shell; gh runs on the checkout's machine.
import { checking, exec, machines } from "herdr";

// The upstream's head is local git (cheap, often); its checks are GitHub calls, asked again only while
// one runs, or when the head moves. A failed call (no GitHub remote, no gh, no auth) waits longer.
const HEAD_FRESH = 15_000, RUNNING_FRESH = 20_000, SETTLED_FRESH = 300_000, FAILED_FRESH = 600_000, TIMEOUT = 10_000;
const FAILED = new Set(["failure", "timed_out", "startup_failure"]);
const SHA = /^[0-9a-f]{40,64}$/;
const placeKey = (on, cwd, branch) => JSON.stringify([on, cwd, branch]);

/** @typedef {{ state: "failed" | "running" | "passed" | null, name: string, url: string | null }} CiItem */
/** @typedef {{ state: "failed" | "running" | "passed", passed: number, total: number, label: string, url: string | null }} CiMark */

// Only a web page is opened: anything else (a file, an app's scheme) would launch something.
export const webUrl = (url) => typeof url === "string" && /^https:\/\/[^\s]+$/.test(url) ? url : null;
// A check's link is its job; the run's summary page shows every job. Links outside Actions stay as they are.
const RUN_PAGE = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+)\/job\/\d+/;
const runPage = (url) => url?.replace(RUN_PAGE, "$1") ?? null;

/** GitHub's icon and color per state: red x, yellow dot, green check. */
export const ciLook = (state, t) => ({ failed: ["octicon-x", t.ansi1], running: ["octicon-dot-fill", t.ansi3], passed: ["octicon-check", t.ansi2] })[state];

/** An Actions run as a CiItem: skipped, cancelled and neutral say nothing. */
const fromRun = (r) => ({
  state: r.status !== "completed" ? "running" : FAILED.has(r.conclusion) ? "failed" : r.conclusion === "success" ? "passed" : null,
  name: r.workflowName,
  url: webUrl(r.url),
});
/** A PR check (`gh pr checks` bucket) as a CiItem: skipping and cancel say nothing. */
const fromCheck = (c) => ({
  state: c.bucket === "fail" ? "failed" : c.bucket === "pending" ? "running" : c.bucket === "pass" ? "passed" : null,
  name: c.name,
  url: runPage(webUrl(c.link)),
});

/**
 * One commit's runs or checks as one mark: failed beats running beats passed. Null when none says anything.
 * @param {CiItem[]} items
 * @param {string} noun "CI" for Actions runs, "Required checks" for a PR's.
 * @returns {CiMark | null}
 */
export function ciSummary(items, noun) {
  const said = items.filter((x) => x.state);
  if (!said.length) return null;
  const failed = said.filter((x) => x.state === "failed"), running = said.filter((x) => x.state === "running");
  const passed = said.length - failed.length - running.length;
  const state = failed.length ? "failed" : running.length ? "running" : "passed";
  const names = [...new Set(failed.map((x) => x.name))];
  const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "");
  const label = state === "failed" ? `${noun} failed: ${shown}${running.length ? ` (${running.length} running)` : ""}`
    : state === "running" ? `${noun} running: ${running.length} of ${said.length}`
    : `${noun} passed`;
  // A click opens the first one the mark is about: a failure, else one still running, else one that passed.
  const url = said.find((x) => x.state === state && x.url)?.url ?? null;
  return { state, passed, total: said.length, label, url };
}

export function checkoutCi() {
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

  // Whether the branch has a PR, open or not (gh picks the latest).
  async function hasPR({ on, cwd }) {
    const r = await exec("gh", ["pr", "view", "--json", "number"], { cwd, on, timeout: TIMEOUT });
    return r.code === 0;
  }

  // The head on every visit; the checks only when the head moved or their answer is due.
  async function probe(p) {
    const now = Date.now();
    const sha = await head(p).catch(() => null);
    if (!sha) return { mark: null, sha: null, runsUntil: 0 };
    if (sha === p.sha && p.runsUntil > now) return { mark: p.mark, sha, runsUntil: p.runsUntil };
    const checks = (await hasPR(p).catch(() => false)) ? await required(p).catch(() => null) : null;
    const list = checks ?? await runs(p, sha).catch(() => null);
    if (!list) return { mark: null, sha, runsUntil: now + FAILED_FRESH };
    const mark = ciSummary(list, checks ? "Required checks" : "CI");
    // Nothing said yet may be a push GitHub hasn't started on: ask again soon.
    return { mark, sha, runsUntil: now + (!mark || mark.state === "running" ? RUNNING_FRESH : SETTLED_FRESH) };
  }

  function drain(cx) {
    timer = null;
    const next = new Set([...places.values()].filter(due).map((p) => p.on));
    for (const on of next) {
      if (lanes.has(on)) continue;
      lanes.add(on);
      // The task's own cx: a redraw asked through the timer's, once its callback has returned, does nothing.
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
            const mark = found?.mark ?? null;
            if (JSON.stringify(p.mark) === JSON.stringify(mark)) continue;
            p.mark = mark;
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
        /** @returns {CiMark | null} */
        get({ machine, folder, branch }, need = true) {
          const on = machine ?? null;
          if (!branch || !folder || closed || checking() || !ready(on)) return null;
          const key = placeKey(on, folder, branch);
          if (need) requests.set(key, { on, cwd: folder });
          return places.get(key)?.mark ?? null;
        },
        flush(cx) {
          if (closed || checking()) return;
          wanted = new Set(requests.keys());
          const now = Date.now();
          for (const [key, p] of places) if (!ready(p.on) || (!wanted.has(key) && (p.pending || p.until <= now))) places.delete(key);
          for (const [key, at] of requests) if (!places.has(key)) places.set(key, { key, ...at, until: 0, pending: false, mark: null, sha: null, runsUntil: 0 });
          if (!timer && [...places.values()].some((p) => !lanes.has(p.on) && due(p))) timer = cx.timer.after(0, drain);
        },
      };
    },
    close() { closed = true; timer?.cancel(); places.clear(); wanted.clear(); },
  };
}
