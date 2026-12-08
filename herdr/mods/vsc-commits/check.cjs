// node mods/vsc-commits/check.cjs: model.js on fixtures and real git output, and rows.js on
// inert elements (`herdr-app check` never draws virtual rows).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

function element(kind = "div", source) {
  const node = { kind, source, items: [], handlers: {}, style: {}, hoverStyle: {} };
  const proxy = new Proxy(node, { get(target, key) {
    if (key in target) return target[key];
    return (...args) => {
      if (key === "when") { if (args[0]) args[1](proxy); }
      else if (key === "child") node.items.push(args[0]);
      else if (key === "children") node.items.push(...args[0]);
      else if (key.startsWith("on_")) node.handlers[key] = args[0];
      else if (key === "id") node.key = args[0];
      else if (key === "hover") { const hovered = element(); args[0](hovered); node.hoverStyle = hovered.style; }
      else node.style[key] = args.length === 1 ? args[0] : args;
      return proxy;
    };
  } });
  return proxy;
}
const strings = (node) => typeof node === "string" ? [node] : node && typeof node === "object" ? node.items.flatMap(strings) : [];
const svgs = (node) => !node || typeof node !== "object" ? [] : [...(node.kind === "svg" ? [node.source] : []), ...node.items.flatMap(svgs)];

const env = { div: () => element(), h_flex: () => element("h"), v_flex: () => element("v"), svg: (s) => element("svg", s) };
const source = ["model.js", "rows.js"].map((f) => fs.readFileSync(path.join(__dirname, f), "utf8")).join("\n")
  .replace(/^import [^;]*;\r?\n/gm, "").replace(/^export /gm, "");
const m = vm.createContext({ ...env });
vm.runInContext(`${source}\nglobalThis.api = { chooseBase, isOnBase, summary, parseLog, parseNameStatus, statusColor, listRows, splitPath, fileDetail, workFolder, isShown, hasBlock, diffRows, timeAgo, listRow, diffRow, ROW, LOG_FORMAT, COMMIT_CAP };`, m);
const api = m.api;
const plain = (value) => JSON.parse(JSON.stringify(value));

// Base: origin/HEAD's target, else main, else master; an unset origin/HEAD echoes itself.
assert.equal(api.chooseBase({ originHead: "origin/main\n", hasMain: true, hasMaster: true }), "origin/main");
assert.equal(api.chooseBase({ originHead: "origin/develop", hasMain: true }), "origin/develop");
assert.equal(api.chooseBase({ originHead: null, hasMain: true, hasMaster: true }), "main");
assert.equal(api.chooseBase({ originHead: "origin/HEAD", hasMain: false, hasMaster: true }), "master");
assert.equal(api.chooseBase({ originHead: "", hasMain: false, hasMaster: false }), null);
assert.ok(api.isOnBase("main", "origin/main"));
assert.ok(api.isOnBase("master", "master"));
assert.ok(!api.isOnBase("feat", "origin/main"));
assert.ok(!api.isOnBase("", "origin/main"), "a detached HEAD is not the base");
assert.equal(api.summary({ base: "origin/main", branch: "feat", count: 3 }), "3 commits since origin/main");
assert.equal(api.summary({ base: "main", branch: "feat", count: 1 }), "1 commit since main");
assert.equal(api.summary({ base: "origin/main", branch: "main", count: 0 }), "On the base branch main");
assert.equal(api.summary({ base: "origin/main", branch: "main", count: 2 }), "On the base branch main: 2 commits not on origin/main");
assert.match(api.summary({ base: null, branch: "x", count: 0 }), /No base branch/);

// Log records: unit-separated fields, record-separated, git's newline between records.
const log = "a1\x1fa\x1fAda L\x1f1700000000\x1fFix: x | y\x1e\nb2\x1fb\x1fBob\x1f1700000100\x1f\x1e\n";
assert.deepEqual(plain(api.parseLog(log)), [
  { sha: "a1", short: "a", subject: "Fix: x | y", author: "Ada L", at: 1700000000 },
  { sha: "b2", short: "b", subject: "", author: "Bob", at: 1700000100 },
]);
assert.deepEqual(plain(api.parseLog("")), []);

// Name-status -z: renames and copies carry old then new path.
const ns = "M\0src/a.js\0A\0new file.txt\0D\0gone.md\0R087\0old/x.js\0new/x.js\0C100\0a\0b\0T\0link\0";
assert.deepEqual(plain(api.parseNameStatus(ns)), [
  { status: "M", path: "src/a.js" },
  { status: "A", path: "new file.txt" },
  { status: "D", path: "gone.md" },
  { status: "R", oldPath: "old/x.js", path: "new/x.js" },
  { status: "C", oldPath: "a", path: "b" },
  { status: "T", path: "link" },
]);
assert.deepEqual(["A", "M", "D", "R", "T"].map(api.statusColor), ["ansi2", "ansi3", "ansi1", "ansi4", "muted"]);

// Diff rows: headers dropped, numbers per side, hunks reset them, tabs expanded.
const diff = [
  "diff --git a/f b/f", "index 1..2 100644", "--- a/f", "+++ b/f",
  "@@ -1,3 +1,3 @@ fn", " keep", "-old", "+new", "+\tmore", "\\ No newline at end of file",
  "@@ -10,1 +11,2 @@", " ten", "+eleven", "",
].join("\n");
const rows = plain(api.diffRows(diff));
assert.deepEqual(rows, [
  { kind: "@", text: "@@ -1,3 +1,3 @@ fn" },
  { kind: " ", old: 1, next: 1, text: "keep" },
  { kind: "-", old: 2, text: "old" },
  { kind: "+", next: 2, text: "new" },
  { kind: "+", next: 3, text: "    more" },
  { kind: "", text: "\\ No newline at end of file" },
  { kind: "@", text: "@@ -10,1 +11,2 @@" },
  { kind: " ", old: 10, next: 11, text: "ten" },
  { kind: "+", next: 12, text: "eleven" },
]);
assert.deepEqual(plain(api.diffRows("diff --git a/i b/i\nBinary files a/i and b/i differ\n")), [{ kind: "", text: "Binary file, no text diff" }]);
assert.equal(api.diffRows(`@@ -1 +1 @@\n+${"x".repeat(5000)}`)[1].text.length, 1001, "long lines are clipped");

// Real git: log format, name-status with a rename, and a commit's diff for one file.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "vsc-commits-"));
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: "1700000000 +0000", GIT_COMMITTER_DATE: "1700000000 +0000" } });
try {
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test Person"); git("config", "user.email", "t@example.com");
  fs.writeFileSync(path.join(repo, "a.txt"), "one\ntwo\nthree\nfour\nfive\nsix\n");
  git("add", "."); git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "feat");
  fs.mkdirSync(path.join(repo, "dir"));
  git("mv", "a.txt", "dir/b.txt");
  fs.writeFileSync(path.join(repo, "dir/b.txt"), "one\ntwo\nTHREE\nfour\nfive\nsix\n");
  fs.writeFileSync(path.join(repo, "c.txt"), "new\n");
  git("add", "-A"); git("commit", "-q", "-m", "Move a: rename\x1fodd");
  const commits = api.parseLog(git("log", `--format=${api.LOG_FORMAT}`, "main..HEAD", "--"));
  assert.equal(commits.length, 1);
  assert.equal(commits[0].author, "Test Person");
  assert.equal(commits[0].at, 1700000000);
  assert.equal(commits[0].sha.length, 40);
  assert.ok(commits[0].subject.startsWith("Move a: rename"));
  const files = plain(api.parseNameStatus(git("show", "--name-status", "-z", "--diff-merges=first-parent", "--format=", commits[0].sha)));
  assert.deepEqual(files, [{ status: "A", path: "c.txt" }, { status: "R", oldPath: "a.txt", path: "dir/b.txt" }]);
  const shown = api.diffRows(git("--literal-pathspecs", "show", "--format=", "--no-color", "-M", commits[0].sha, "--", "a.txt", "dir/b.txt"));
  assert.deepEqual(plain(shown.filter((r) => r.kind === "-" || r.kind === "+")), [{ kind: "-", old: 3, text: "three" }, { kind: "+", next: 3, text: "THREE" }]);
} finally {
  fs.rmSync(repo, { recursive: true, force: true });
}

// List rows: open commits list their files, or a note while loading; the cap is named.
const c1 = { sha: "s1", short: "s1", subject: "One", author: "A", at: 1700000000 };
const c2 = { sha: "s2", short: "s2", subject: "Two", author: "B", at: 0 };
const fileA = { status: "R", oldPath: "x/old.js", path: "x/new.js" };
const listed = api.listRows({ commits: [c1, c2], expanded: new Set(["s1", "s2"]), files: { s1: { files: [fileA, { status: "A", path: "y.md" }] } }, total: 250 });
assert.deepEqual(plain(listed.map((r) => r.kind)), ["commit", "file", "file", "commit", "note", "cap"]);
assert.equal(listed[5].text, "Showing 2 of 250 commits");
assert.equal(new Set(listed.map((r) => r.key)).size, listed.length, "keys are unique");
assert.deepEqual(plain(api.listRows({ commits: [c1], expanded: new Set(["s1"]), files: { s1: { error: "boom" } }, total: 1 }).map((r) => r.text ?? r.kind)), ["commit", "boom"]);
assert.deepEqual(plain(api.listRows({ commits: [c1], expanded: new Set(["s1"]), files: { s1: { files: [] } }, total: 1 }).map((r) => r.text ?? r.kind)), ["commit", "No file changes"]);
assert.ok(listed.every((r) => api.ROW[r.kind] > 0), "every row kind has a height");

// Folder: focused terminal, then a pane in the shown tab, then the space's folder; a focused mod pane keeps the last one.
const spaces = [{ id: "s0", active: false, folder: "/z" }, { id: "s1", active: true, machine: "vps", folder: "/space", tabs: [{ id: "t1", active: false }, { id: "t2", active: true }] }];
const panes = [{ tab: "t1", cwd: "/first" }, { tab: "t2", cwd: null, mod: "vsc-commits" }, { tab: "t2", cwd: "/shown" }];
assert.deepEqual(plain(api.workFolder({ spaces, panes, focused: { space: "s1", pane: "p", terminal: "t9", cwd: "/focus" } })), { folder: "/focus", machine: "vps", space: "s1" });
assert.deepEqual(plain(api.workFolder({ spaces, panes, focused: null })), { folder: "/shown", machine: "vps", space: "s1" });
assert.deepEqual(plain(api.workFolder({ spaces, panes: [], focused: null })), { folder: "/space", machine: "vps", space: "s1" });
const previous = { folder: "/repo", machine: "vps", space: "s1" };
assert.equal(api.workFolder({ spaces, panes, focused: { space: "s1", pane: "pm", terminal: null, cwd: null }, previous }), previous);
assert.equal(api.workFolder({ spaces, panes, focused: { space: "s1", pane: "pm", terminal: null, cwd: null }, previous: { ...previous, space: "s0" } }).folder, "/shown");
assert.equal(api.workFolder({ spaces: [{ id: "x", active: false }], panes, focused: null }), null);

// Shown: the vsc layout hides the panel and shows Files; showing the panel and selecting Commits shows it.
const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "../../layouts/vsc.json"), "utf8"));
const walk = (node, id) => node.id === id ? node : (node.children ?? []).map((c) => walk(c, id)).find(Boolean);
assert.ok(api.hasBlock(layout, "vsc-commits"));
assert.equal(api.isShown(layout, "vsc-commits"), false);
walk(layout, "panel").hidden = false;
walk(layout, "panel-body").active = "files";
assert.equal(api.isShown(layout, "vsc-commits"), false, "another stack child is shown");
walk(layout, "panel-body").active = "commits";
assert.equal(api.isShown(layout, "vsc-commits"), true);

// The dim text beside a file: its folder, and a rename's source.
assert.equal(api.fileDetail({ path: "a/b.js" }), "a");
assert.equal(api.fileDetail({ path: "lib/README.md", oldPath: "README.md" }), "lib · from README.md");
assert.equal(api.fileDetail({ path: "c.md", oldPath: "x/c.md" }), "from x/c.md");

// Rows draw on inert elements. Herdr throws on a handler set inside a virtual list's row
// renderer, so rows carry none (clicks go through the list's on_item_click).
const t = new Proxy({ foreground: "#cccccc", dim: "#868686", ansi4: "#2472c8", ansi2: "#0dbc79", ansi1: "#cd3131" }, { get: (o, k) => o[k] ?? "#9d9d9d" });
const ctx = { t, now: 1700003600 };
const drawn = listed.map((row) => api.listRow(row, ctx));
assert.deepEqual(strings(drawn[0]), ["One", "s1 · 1h ago · A"]);
assert.deepEqual(svgs(drawn[0]), ["mods/vsc-commits/icons/chevron-down.svg", "mods/vsc-commits/icons/git-commit.svg"]);
assert.deepEqual(strings(drawn[1]), ["new.js", "x · from x/old.js", "R"]);
assert.equal(drawn[1].items[2].style.text_color, t.ansi4);
assert.equal(drawn[2].items[2].style.text_color, t.ansi2);
assert.deepEqual(strings(drawn[5]), ["Showing 2 of 250 commits"]);
const handlers = (node) => !node || typeof node !== "object" ? [] : [...Object.keys(node.handlers), ...node.items.flatMap(handlers)];
for (const row of drawn) assert.deepEqual(handlers(row), [], "no handler inside a virtual row");
for (const row of drawn) assert.equal(row.style.h, api.ROW[listed[drawn.indexOf(row)].kind], "row height matches its list size");
for (const icon of new Set(drawn.flatMap(svgs))) assert.ok(fs.existsSync(path.join(__dirname, icon.replace("mods/vsc-commits/", ""))), `icon on disk: ${icon}`);
for (const icon of ["x", "git-commit"]) assert.ok(fs.existsSync(path.join(__dirname, `icons/${icon}.svg`)));

const dctx = { t, size: 12, height: 18 };
const lines = rows.map((row) => api.diffRow(row, dctx));
assert.equal(lines[0].style.text_color, t.ansi4, "hunk headers are blue");
assert.equal(lines[2].style.bg, `${t.ansi1}26`, "removed lines are tinted red");
assert.equal(lines[3].style.bg, `${t.ansi2}26`, "added lines are tinted green");
assert.equal(lines[1].style.bg, undefined, "context lines are not tinted");
assert.deepEqual(strings(lines[1]), ["1", "1", "", "keep"]);
assert.deepEqual(strings(lines[2]), ["2", "", "-", "old"]);
assert.deepEqual(strings(lines[3]), ["", "2", "+", "new"]);
assert.ok(lines.every((line) => line.style.h === 18));
for (const line of lines) assert.deepEqual(handlers(line), [], "no handler inside a virtual row");

console.log("vsc-commits: all checks passed");
