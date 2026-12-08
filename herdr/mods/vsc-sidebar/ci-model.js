// CI and PR facts from gh's JSON, as GitHub's marks. Pure: check.cjs runs it in node.
// Logic adapted from better-sidebar/git/ci.js and t3-inbox/ci.js (orca port of JinJieBeWater/herdr-t3, Apache-2.0).

const FAILED = new Set(["failure", "timed_out", "startup_failure"]);
// A check's link is its job; the run's summary page shows every job. Links outside Actions stay as they are.
const RUN_PAGE = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+)\/job\/\d+/;

/** @typedef {{ state: "failed" | "running" | "passed" | null, name: string, url: string | null }} CiItem */
/** @typedef {{ state: "failed" | "running" | "passed", passed: number, total: number, label: string, url: string | null, open: CiItem[] }} CiMark */
/** @typedef {{ number: number, title: string, url: string | null, state: string, isDraft: boolean }} PrFacts */

// Only a web page goes to `open`: anything else (a file, an app's scheme) would launch something.
export const webUrl = (url) => (typeof url === "string" && /^https:\/\/[^\s]+$/.test(url) ? url : null);
const runPage = (url) => url?.replace(RUN_PAGE, "$1") ?? null;

/** An Actions run: skipped, cancelled and neutral say nothing. */
export const fromRun = (r) => ({
  state: r.status !== "completed" ? "running" : FAILED.has(r.conclusion) ? "failed" : r.conclusion === "success" ? "passed" : null,
  name: String(r.workflowName ?? ""),
  url: webUrl(r.url),
});

/** A PR check (`gh pr checks` bucket): skipping and cancel say nothing. */
export const fromCheck = (c) => ({
  state: c.bucket === "fail" ? "failed" : c.bucket === "pending" ? "running" : c.bucket === "pass" ? "passed" : null,
  name: String(c.name ?? ""),
  url: runPage(webUrl(c.link)),
});

/**
 * `gh pr checks --required --json name,bucket,link`. Its exit code differs by version and mode
 * (0 or 8 pending, 1 failed), so the JSON decides. Null: no required checks, or no answer.
 * @returns {CiItem[] | null}
 */
export function requiredChecks({ stdout }) {
  try {
    const list = JSON.parse(stdout);
    return Array.isArray(list) && list.length ? list.map(fromCheck) : null;
  } catch {
    return null;
  }
}

/** `gh run list --commit <sha> --json status,conclusion,workflowName,url`; null when gh failed. */
export function actionRuns({ code, stdout }) {
  if (code !== 0) return null;
  try {
    const list = JSON.parse(stdout);
    return Array.isArray(list) ? list.map(fromRun) : null;
  } catch {
    return null;
  }
}

/**
 * One commit's runs or checks as one mark: failed beats running beats passed. Null when none says anything.
 * `open` lists the failed and running ones, for the hover card.
 * @param {CiItem[]} items
 * @returns {CiMark | null}
 */
export function ciSummary(items) {
  const said = items.filter((x) => x.state);
  if (!said.length) return null;
  const failed = said.filter((x) => x.state === "failed");
  const running = said.filter((x) => x.state === "running");
  const passed = said.length - failed.length - running.length;
  const state = failed.length ? "failed" : running.length ? "running" : "passed";
  const label = state === "failed" ? `${failed.length} failed` : state === "running" ? `${running.length} running` : "Checks passed";
  // A click opens the first one the mark is about.
  const url = said.find((x) => x.state === state && x.url)?.url ?? null;
  return { state, passed, total: said.length, label: `${label} · ${passed}/${said.length}`, url, open: [...failed, ...running] };
}

/** `gh pr view --json number,title,url,state,isDraft`; null without a PR. */
export function prFacts(pr) {
  if (!Number.isInteger(pr?.number)) return null;
  return { number: pr.number, title: String(pr.title ?? ""), url: webUrl(pr.url), state: String(pr.state ?? ""), isDraft: Boolean(pr.isDraft) };
}

/** Which of GitHub's PR icons: open, draft, merged or closed. */
export function prKind(pr) {
  if (pr.state === "MERGED") return "merged";
  if (pr.state === "CLOSED") return "closed";
  return pr.isDraft ? "draft" : "open";
}

/** A space's entry in shared `vsc.ci`. */
export function ciEntry(mark, pr) {
  return { state: mark?.state ?? null, pr: pr ?? null, checks: { passed: mark?.passed ?? 0, total: mark?.total ?? 0 } };
}

/** `prev` with these spaces' entries; other spaces' stay. Returns `prev` itself when nothing changed. */
export function mergeCi(prev, entries) {
  const base = prev && typeof prev === "object" ? prev : {};
  const changed = Object.keys(entries).filter((id) => JSON.stringify(base[id]) !== JSON.stringify(entries[id]));
  if (!changed.length && prev) return prev;
  return { ...base, ...entries };
}
