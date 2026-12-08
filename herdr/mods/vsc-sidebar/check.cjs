// node mods/vsc-sidebar/check.cjs: the sidebar's pure logic (model.js, ci-model.js), without a window.
const assert = require("node:assert/strict");
const path = require("node:path");

const load = (file) => import(path.join(__dirname, file));
// The mod's .js files are ES modules with no package.json beside them; node says so once per file.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  if (rest.some((r) => r === "MODULE_TYPELESS_PACKAGE_JSON" || r?.code === "MODULE_TYPELESS_PACKAGE_JSON")) return;
  emitWarning.call(process, warning, ...rest);
};

async function main() {
  const model = await load("model.js");
  const ci = await load("ci-model.js");
  checkTitle(model);
  checkPath(model);
  checkStatus(model);
  checkGrouping(model);
  checkCi(ci);
  console.log("vsc-sidebar check: ok");
}

function checkTitle({ cardTitle, cleanTitle, age }) {
  // Time in the current status, as Herdr's agent list writes it.
  assert.equal(age(30 * 1000), "<1m");
  assert.equal(age(5 * 60000), "5m");
  assert.equal(age(125 * 60000), "2h");
  assert.equal(age(50 * 3600000), "2d");
  assert.equal(age(-5), "<1m", "a clock skew never shows a negative time");

  // Agent titles carry the agent's own spinner glyph; the card draws its own mark.
  assert.equal(cleanTitle("✳ Fix login bug"), "Fix login bug");
  assert.equal(cleanTitle("⠐ Build sidebar"), "Build sidebar");
  assert.equal(cleanTitle("  plain  "), "plain");
  assert.equal(cleanTitle("✳"), "");

  // No agent: the branch, muted, no marks.
  assert.deepEqual(cardTitle([], "feat-x"), { text: "feat-x", muted: true, marks: [], since: null });
  assert.deepEqual(cardTitle([], null), { text: "", muted: true, marks: [], since: null });

  // One agent: its title and its mark.
  assert.deepEqual(cardTitle([{ status: "working", title: "✳ Port CI" }], "feat-x"),
    { text: "Port CI", muted: false, marks: ["working"], since: null });

  // Several: one mark each, in order; the title is the most urgent agent's.
  const many = [
    { status: "idle", title: "Old task" },
    { status: "blocked", title: "✳ Needs input", since: 2000 },
    { status: "working", title: "Busy" },
  ];
  assert.deepEqual(cardTitle(many, "main"), { text: "Needs input", muted: false, marks: ["idle", "blocked", "working"], since: 2000 });

  // An agent with an empty title falls back to the branch, still with its mark.
  assert.deepEqual(cardTitle([{ status: "done", title: "✳" }], "main"), { text: "main", muted: true, marks: ["done"], since: null });
}

function checkPath({ shortPath, repoName }) {
  assert.equal(shortPath("/Users/me/wt/repo/feat-x", "/Users/me"), "~/wt/repo/feat-x");
  assert.equal(shortPath("/Users/me", "/Users/me"), "~");
  assert.equal(shortPath("/Users/me/", "/Users/me"), "~");
  assert.equal(shortPath("/Users/meow/x", "/Users/me"), "/Users/meow/x", "a sibling of home stays whole");
  assert.equal(shortPath("/opt/x", "/Users/me"), "/opt/x");
  assert.equal(shortPath("", "/Users/me"), "");
  assert.equal(shortPath("/Users/me/x", null), "/Users/me/x");

  assert.equal(repoName("/Users/me/code/app/.git"), "app");
  assert.equal(repoName("/Users/me/code/app.git"), "app");
  assert.equal(repoName("/Users/me/code/app/.git/"), "app");
}

function checkStatus({ parseStatus }) {
  const out = [
    "# branch.oid 0123",
    "# branch.head feat-x",
    "# branch.upstream origin/feat-x",
    "# branch.ab +3 -2",
    "1 .M N... 100644 100644 100644 a b src/a.js",
    "? new.txt",
    "",
  ].join("\n");
  assert.deepEqual(parseStatus(out), { branch: "feat-x", upstream: true, ahead: 3, behind: 2, dirty: 2 });
  // Detached head and no upstream.
  assert.deepEqual(parseStatus("# branch.oid 0123\n# branch.head (detached)\n"),
    { branch: null, upstream: false, ahead: 0, behind: 0, dirty: 0 });
}

function checkGrouping({ groupSpaces, rememberOrder }) {
  const sp = (id, extra = {}) => ({ id, name: id, machine: null, ...extra });
  const repoA = JSON.stringify([null, "/code/a/.git"]), repoB = JSON.stringify([null, "/code/b/.git"]);
  const spaces = [sp("wt-a1"), sp("b-main"), sp("a-main"), sp("home"), sp("new")];
  const git = {
    "wt-a1": { repo: repoA, name: "a", linked: true },
    "b-main": { repo: repoB, name: "b", linked: false },
    "a-main": { repo: repoA, name: "a", linked: false },
    home: null, // not a repository
    // "new": not read yet
  };

  // First seen order: keys append once, in the order spaces show them.
  const order = rememberOrder([], spaces, git);
  assert.deepEqual(order, [repoA, repoB, "space:home"], "unread spaces are not remembered yet");
  assert.equal(rememberOrder(order, spaces, git), order, "same list when nothing is new");
  // A later repo goes last even if its space sits first.
  const repoC = JSON.stringify([null, "/code/c/.git"]);
  const more = rememberOrder(order, [sp("c"), ...spaces], { ...git, c: { repo: repoC, name: "c", linked: false } });
  assert.deepEqual(more, [repoA, repoB, "space:home", repoC]);
  // Spaces that are gone drop out of the list; repos stay (they come back with their order).
  assert.deepEqual(rememberOrder(order, [sp("a-main")], git), [repoA, repoB]);

  const groups = groupSpaces({ spaces, git, order });
  assert.deepEqual(groups.map((g) => g.key), [repoA, repoB, "space:home", "space:new"]);
  // The main checkout first, then worktrees in space order.
  assert.deepEqual(groups[0].spaces.map((s) => s.id), ["a-main", "wt-a1"]);
  assert.equal(groups[0].name, "a");
  assert.equal(groups[0].repo, true);
  assert.equal(groups[0].main.id, "a-main");
  assert.equal(groups[2].name, "home");
  assert.equal(groups[2].repo, false);
  // A remote repo says where it lives.
  const remote = groupSpaces({ spaces: [sp("r", { machine: "vps" })], git: { r: { repo: JSON.stringify(["vps", "/x/.git"]), name: "x", linked: false } }, order: [] });
  assert.equal(remote[0].name, "x (vps)");
}

function checkCi(m) {
  // gh pr checks --json exits 0 while pending (and 8 or 1 in other modes): the JSON decides, not the code.
  const pending = JSON.stringify([
    { name: "test", bucket: "pending", link: "https://github.com/o/r/actions/runs/1/job/2" },
    { name: "lint", bucket: "pass", link: "https://github.com/o/r/actions/runs/3/job/4" },
  ]);
  for (const code of [0, 8, 1]) {
    const items = m.requiredChecks({ code, stdout: pending });
    assert.equal(items.length, 2, `exit ${code}`);
    assert.equal(m.ciSummary(items).state, "running", `exit ${code}`);
  }
  // A job link is cut to its run's page.
  assert.equal(m.requiredChecks({ code: 0, stdout: pending })[0].url, "https://github.com/o/r/actions/runs/1");
  // No required checks, or gh said no in prose: null, so Actions runs decide.
  assert.equal(m.requiredChecks({ code: 0, stdout: "[]" }), null);
  assert.equal(m.requiredChecks({ code: 1, stdout: "no required checks reported" }), null);

  const failed = m.ciSummary(m.requiredChecks({ code: 1, stdout: JSON.stringify([
    { name: "build", bucket: "fail", link: "https://github.com/o/r/actions/runs/9/job/1" },
    { name: "test", bucket: "pending", link: "https://github.com/o/r/actions/runs/8" },
    { name: "lint", bucket: "pass", link: "https://github.com/o/r/actions/runs/7" },
    { name: "docs", bucket: "skipping", link: "" },
  ]) }));
  assert.equal(failed.state, "failed");
  assert.deepEqual([failed.passed, failed.total], [1, 3], "skipped checks don't count");
  assert.equal(failed.url, "https://github.com/o/r/actions/runs/9", "click opens the failure");
  assert.deepEqual(failed.open.map((x) => [x.name, x.state]), [["build", "failed"], ["test", "running"]]);

  // Actions runs: completed success passes; skipped and cancelled say nothing.
  const runs = m.actionRuns({ code: 0, stdout: JSON.stringify([
    { status: "completed", conclusion: "success", workflowName: "CI", url: "https://github.com/o/r/actions/runs/5" },
    { status: "completed", conclusion: "skipped", workflowName: "Deploy", url: "https://github.com/o/r/actions/runs/6" },
  ]) });
  assert.equal(m.ciSummary(runs).state, "passed");
  assert.equal(m.actionRuns({ code: 1, stdout: "" }), null, "a failed gh call is no answer");
  const quiet = m.actionRuns({ code: 0, stdout: JSON.stringify([
    { status: "completed", conclusion: "skipped", workflowName: "A", url: "https://x" },
    { status: "completed", conclusion: "cancelled", workflowName: "B", url: "https://x" },
  ]) });
  assert.equal(m.ciSummary(quiet), null, "all skipped or cancelled: no mark");

  // Only https pages open.
  assert.equal(m.webUrl("https://github.com/o/r/pull/1"), "https://github.com/o/r/pull/1");
  assert.equal(m.webUrl("file:///etc/passwd"), null);
  assert.equal(m.webUrl("https://x y"), null);

  // PR facts from gh pr view.
  assert.deepEqual(m.prFacts({ number: 12, title: "Add x", url: "https://github.com/o/r/pull/12", state: "OPEN", isDraft: true }),
    { number: 12, title: "Add x", url: "https://github.com/o/r/pull/12", state: "OPEN", isDraft: true });
  assert.equal(m.prFacts({}), null);
  assert.equal(m.prKind({ state: "OPEN", isDraft: true }), "draft");
  assert.equal(m.prKind({ state: "MERGED", isDraft: false }), "merged");
  assert.equal(m.prKind({ state: "CLOSED", isDraft: false }), "closed");
  assert.equal(m.prKind({ state: "OPEN", isDraft: false }), "open");

  // The shared entry and its merge: other spaces' entries stay.
  const pr = { number: 1, title: "t", url: null, state: "OPEN", isDraft: false };
  assert.deepEqual(m.ciEntry(failed, pr), { state: "failed", pr, checks: { passed: 1, total: 3 } });
  assert.deepEqual(m.ciEntry(null, null), { state: null, pr: null, checks: { passed: 0, total: 0 } });
  const prev = { other: { state: "passed", pr: null, checks: { passed: 1, total: 1 } }, mine: { state: null, pr: null, checks: { passed: 0, total: 0 } } };
  const next = m.mergeCi(prev, { mine: m.ciEntry(failed, pr) });
  assert.deepEqual(Object.keys(next).sort(), ["mine", "other"]);
  assert.equal(next.other, prev.other);
  assert.equal(next.mine.state, "failed");
  assert.equal(m.mergeCi(next, { mine: m.ciEntry(failed, pr) }), next, "no change: same object, no write");
}

main().catch((e) => { console.error(e); process.exit(1); });
