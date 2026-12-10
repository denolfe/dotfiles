// node mods/t3-commits/check.cjs: model.js on fixtures and real git output, and rows.js on
// inert elements (`herdr-app check` never draws virtual rows).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

function element(kind = "div") {
  const node = { kind, items: [], handlers: {}, style: {} };
  const proxy = new Proxy(node, { get(target, key) {
    if (key in target) return target[key];
    return (...args) => {
      if (key === "when") { if (args[0]) args[1](proxy); }
      else if (key === "child") node.items.push(args[0]);
      else if (key === "children") node.items.push(...args[0]);
      else if (key === "hover") { /* a style, not a handler */ }
      else if (String(key).startsWith("on_")) node.handlers[key] = args[0];
      else node.style[key] = args.length === 1 ? args[0] : args;
      return proxy;
    };
  } });
  return proxy;
}
const strings = (node) => typeof node === "string" ? [node] : node && typeof node === "object" ? node.items.flatMap(strings) : [];
const handlers = (node) => !node || typeof node !== "object" ? [] : [...Object.keys(node.handlers), ...node.items.flatMap(handlers)];

const t = new Proxy({ foreground: "#cccccc", dim: "#868686", muted: "#9d9d9d", ansi1: "#cd3131", ansi2: "#0dbc79", ansi3: "#e5e510", ansi5: "#bc3fbc", accent: "#0078d4", selected: "#04395e", raised: "#2a2a2a", border: "#2b2b2b" }, { get: (o, key) => o[key] ?? "#9d9d9d" });
const env = { div: () => element(), h_flex: () => element("h"), v_flex: () => element("v"), svg: () => element("svg"), theme: () => t, settings: () => ({}) };
const source = ["syntax.js", "model.js", "ui.js", "rows.js"].map((f) => fs.readFileSync(path.join(__dirname, f), "utf8")).join("\n")
  .replace(/^import [^;]*;\r?\n/gm, "").replace(/^export /gm, "");
const m = vm.createContext({ ...env });
vm.runInContext(`${source}\nglobalThis.api = { parseLog, parseRefs, parseMeta, commitFiles, parseNameStatus, parseNumstat, patchByPath, fileDetail, githubRepo, keyName, LIST_KEYS, COMMIT_KEYS, DIFF_KEYS, PANE_KEYS, splitPlan, paneTargets, scrollCommand, scrollMove, messageOffset, pagerTop, step, revealRow, splitFences, isDiffFence, infoLayout, fenceLine, highlightLines, fenceLanguage, workFolder, isShown, LOG_FORMAT, META_FORMAT, commitRow, diffRow, SIZE };`, m);
const api = m.api;
const plain = (value) => JSON.parse(JSON.stringify(value));

// Log records: unit-separated, record-separated, refs as short names before the subject.
const log = "a1\x1fa\x1fAda L\x1f1700000000\x1fHEAD -> main, origin/main, origin/HEAD, tag: v1\x1fFix: x | y\x1e\nb2\x1fb\x1fBob\x1f1700000100\x1f\x1fodd\x1fsubject\x1e\n";
assert.deepEqual(plain(api.parseLog(log)), [
  { sha: "a1", short: "a", author: "Ada L", at: 1700000000, refs: ["main", "origin/main", "v1"], subject: "Fix: x | y" },
  { sha: "b2", short: "b", author: "Bob", at: 1700000100, refs: [], subject: "odd\x1fsubject" },
]);
assert.deepEqual(plain(api.parseRefs("HEAD")), ["HEAD"], "a detached HEAD keeps its name");

// The message: subject line, then the body as markdown source with its fences kept.
const meta = api.parseMeta("Ada\x1f1700000000\x1ffeat: add `x`\n\nWhy:\n\n```js\nconst a = 1;\n```\n\n");
assert.deepEqual(plain(meta), { author: "Ada", at: 1700000000, subject: "feat: add `x`", body: "Why:\n\n```js\nconst a = 1;\n```" });
assert.equal(api.parseMeta("Bob\x1f1\x1fsubject only\n").body, "");

// Name-status and numstat -z, renames carrying two paths.
const ns = "M\0src/a.js\0A\0new file.txt\0R087\0old/x.js\0new/x.js\0A\0img.png\0D\0gone.md\0";
assert.deepEqual(plain(api.parseNameStatus(ns).map((f) => f.path)), ["src/a.js", "new file.txt", "new/x.js", "img.png", "gone.md"]);
const num = "3\t1\tsrc/a.js\0" + "1\t0\tnew file.txt\0" + "2\t2\t\0old/x.js\0new/x.js\0" + "-\t-\timg.png\0" + "0\t1\tgone.md\0";
const counts = api.parseNumstat(num);
assert.deepEqual(plain(counts.get("new/x.js")), { add: 2, del: 2, binary: false });
assert.deepEqual(plain(counts.get("img.png")), { add: 0, del: 0, binary: true });
assert.equal(counts.get("src/a.js").add, 3);

// Patch split by file; a binary file has no hunks and says so.
const patch = [
  "diff --git a/src/a.js b/src/a.js", "index 1..2 100644", "--- a/src/a.js", "+++ b/src/a.js",
  "@@ -1,3 +1,3 @@ fn", " keep", "-old", "+new", "+\tmore",
  "diff --git a/img.png b/img.png", "new file mode 100644", "Binary files /dev/null and b/img.png differ",
  "diff --git a/old/x.js b/new/x.js", "similarity index 80%", "rename from old/x.js", "rename to new/x.js",
  "@@ -10,1 +10,1 @@", "-a", "+b",
  "diff --git a/gone.md b/gone.md", "deleted file mode 100644", "--- a/gone.md", "+++ /dev/null", "@@ -1 +0,0 @@", "-bye",
  "",
].join("\n");
const byPath = api.patchByPath(patch);
assert.deepEqual([...byPath.keys()], ["src/a.js", "new/x.js", "gone.md"]);
assert.deepEqual(plain(byPath.get("src/a.js")), [
  { kind: "@", text: "@@ -1,3 +1,3 @@ fn" },
  { kind: " ", old: 1, next: 1, text: "keep" },
  { kind: "-", old: 2, text: "old" },
  { kind: "+", next: 2, text: "new" },
  { kind: "+", next: 3, text: "    more" },
]);
assert.deepEqual(plain(byPath.get("gone.md").map((r) => r.kind)), ["@", "-"]);
const files = api.commitFiles({ nameStatus: ns, numstat: num, patch });
assert.deepEqual(plain(files.map((f) => [f.status, f.path, f.add, f.del, f.rows.length])), [
  ["M", "src/a.js", 3, 1, 5],
  ["A", "new file.txt", 1, 0, 1],
  ["R", "new/x.js", 2, 2, 3],
  ["A", "img.png", 0, 0, 1],
  ["D", "gone.md", 0, 1, 2],
]);
assert.equal(files[3].rows[0].text, "Binary file, no text diff");
assert.equal(files[1].rows[0].text, "No text changes", "a file missing from the patch says so");
assert.equal(api.fileDetail(files[2]), "new · from old/x.js");
assert.equal(api.patchByPath(`diff --git a/m b/m\n@@ -1 +1 @@\n+${"x".repeat(5000)}`).get("m")[1].text.length, 1001, "long lines are clipped");

// Real git: the commands main.js runs parse into the same shapes.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "t3-commits-"));
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: "1700000000 +0000", GIT_COMMITTER_DATE: "1700000000 +0000" } });
try {
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test Person"); git("config", "user.email", "t@example.com");
  fs.writeFileSync(path.join(repo, "a.txt"), "one\ntwo\nthree\nfour\nfive\nsix\n");
  git("add", "."); git("commit", "-q", "-m", "base");
  fs.mkdirSync(path.join(repo, "dir"));
  git("mv", "a.txt", "dir/b.txt");
  fs.writeFileSync(path.join(repo, "dir/b.txt"), "one\ntwo\nTHREE\nfour\nfive\nsix\n");
  fs.writeFileSync(path.join(repo, "c.js"), "const x = 1;\n");
  fs.writeFileSync(path.join(repo, "bin.dat"), Buffer.from([0, 1, 2, 0]));
  git("add", "-A"); git("commit", "-q", "-m", "Move `a`", "-m", "Body:\n\n```sh\necho hi\n```");
  git("tag", "v1.0.0");
  const commits = api.parseLog(git("log", `--format=${api.LOG_FORMAT}`, "HEAD", "--"));
  assert.equal(commits.length, 2);
  assert.deepEqual(plain(commits[0].refs), ["main", "v1.0.0"]);
  const sha = commits[0].sha;
  const diff = ["--format=", "-M", "--diff-merges=first-parent"];
  const real = api.parseMeta(git("show", "-s", `--format=${api.META_FORMAT}`, sha));
  assert.equal(real.subject, "Move `a`");
  assert.equal(real.body, "Body:\n\n```sh\necho hi\n```");
  const realFiles = api.commitFiles({
    nameStatus: git("show", ...diff, "--name-status", "-z", sha),
    numstat: git("show", ...diff, "--numstat", "-z", sha),
    patch: git("show", ...diff, "--patch", "--no-color", "--no-ext-diff", "--no-textconv", sha),
  });
  assert.deepEqual(plain(realFiles.map((f) => [f.status, f.path, f.add, f.del, f.binary])), [
    ["A", "bin.dat", 0, 0, true],
    ["A", "c.js", 1, 0, false],
    ["R", "dir/b.txt", 1, 1, false],
  ]);
  assert.equal(realFiles[0].rows[0].text, "Binary file, no text diff");
  assert.deepEqual(plain(realFiles[2].rows.filter((r) => r.kind === "-" || r.kind === "+").map((r) => [r.kind, r.text])), [["-", "three"], ["+", "THREE"]]);
  assert.equal(realFiles[2].oldPath, "a.txt");
} finally {
  fs.rmSync(repo, { recursive: true, force: true });
}

// GitHub remotes only.
assert.equal(api.githubRepo("git@github.com:denolfe/dotfiles.git\n"), "denolfe/dotfiles");
assert.equal(api.githubRepo("https://github.com/payloadcms/payload"), "payloadcms/payload");
assert.equal(api.githubRepo("https://gitlab.com/o/r.git"), null);
assert.equal(api.githubRepo("https://github.com/o/r;rm -rf"), null);

// Keys: the typed character without ctrl/alt/cmd, else the chord.
const k = (key, keystroke, key_char, modifiers = {}) => api.keyName({ key, keystroke, key_char, modifiers });
assert.equal(k("n", "shift-n", "N", { shift: true }), "N");
assert.equal(k("space", "space", " "), "space");
assert.equal(k("enter", "enter", "\n"), "enter");
assert.equal(k("d", "ctrl-d", "\x04", { control: true }), "ctrl-d");
assert.deepEqual(plain(api.LIST_KEYS.n), ["file", 1]);
assert.deepEqual(plain(api.LIST_KEYS.N), ["file", -1]);
// An opened commit: j/k scroll the message, n/N pick a file, enter focuses its diff; there j/k scroll it, q returns.
assert.deepEqual(plain([api.COMMIT_KEYS.j, api.COMMIT_KEYS.k, api.COMMIT_KEYS.d, api.COMMIT_KEYS.u]), [["line", 1], ["line", -1], ["half", 1], ["half", -1]]);
assert.deepEqual(plain([api.COMMIT_KEYS.n, api.COMMIT_KEYS.N, api.COMMIT_KEYS.enter, api.COMMIT_KEYS.q]), [["file", 1], ["file", -1], ["diff"], ["back"]]);
assert.deepEqual(plain([api.DIFF_KEYS.j, api.DIFF_KEYS.k, api.DIFF_KEYS.d, api.DIFF_KEYS.u, api.DIFF_KEYS.w]), [["line", 1], ["line", -1], ["half", 1], ["half", -1], ["page", -1]]);
assert.deepEqual(plain([api.DIFF_KEYS.n, api.DIFF_KEYS.N, api.DIFF_KEYS.q, api.DIFF_KEYS.escape]), [["file", 1], ["file", -1], ["message"], ["message"]]);
for (const table of [api.COMMIT_KEYS, api.DIFF_KEYS]) assert.ok(Object.values(table).every((m) => m[0] !== "commit"), "no zone action shares the list's commit move");

// cmd-enter opens the file's diff in a main-area pane from every panel zone; the pane's keys scroll, q closes it.
for (const table of [api.LIST_KEYS, api.COMMIT_KEYS, api.DIFF_KEYS]) assert.deepEqual(plain(table["cmd-enter"]), ["split"]);
assert.equal(k("enter", "cmd-enter", "\r", { platform: true }), "cmd-enter");
assert.deepEqual(plain([api.PANE_KEYS.j, api.PANE_KEYS.d, api.PANE_KEYS.n, api.PANE_KEYS.q, api.PANE_KEYS.escape]),
  [["line", 1], ["half", 1], ["file", 1], ["close"], ["close"]]);
assert.equal(api.PANE_KEYS["cmd-enter"], undefined);
assert.equal(api.PANE_KEYS["ctrl-o"], undefined);

// Where the pane goes: the shown tab; its diff pane if it has one, else split its focused pane.
const tabsOf = (active) => [{ active: false, tabs: [{ id: "x", active: true }] }, { active: true, tabs: [{ id: "a", active: false }, { id: active, active: true }] }];
const pp = [
  { pane: "p1", tab: "b", terminal: "t1", focused: false },
  { pane: "p2", tab: "b", terminal: "t2", focused: true },
  { pane: "p3", tab: "x", terminal: "t3", focused: true },
];
assert.deepEqual(plain(api.splitPlan({ spaces: tabsOf("b"), panes: pp, mod: "m" })), { tab: "b", existing: null, anchor: "p2" });
const withDiff = [...pp, { pane: "p4", tab: "b", mod: "m", terminal: null, focused: true }];
assert.deepEqual(plain(api.splitPlan({ spaces: tabsOf("b"), panes: withDiff, mod: "m" })), { tab: "b", existing: "p4", anchor: "p2" });
const unfocused = pp.map((p) => ({ ...p, focused: false }));
assert.equal(api.splitPlan({ spaces: tabsOf("b"), panes: unfocused, mod: "m" }).anchor, "p1", "no focused pane: the first terminal");
assert.equal(api.splitPlan({ spaces: [{ active: false, tabs: [] }], panes: pp, mod: "m" }), null);
assert.deepEqual(plain(api.paneTargets({ map: { b: 1, gone: 2 }, tab: "c", target: 3, panes: withDiff, mod: "m" })), { b: 1, c: 3 },
  "tabs whose diff pane closed drop out");

// The panel's diff keys travel to the preview as command names and back.
for (const key of ["j", "k", "d", "u", "space", "w", "g", "G"]) {
  const name = api.scrollCommand(api.DIFF_KEYS[key]);
  assert.match(name, /^scroll-/, key);
  assert.deepEqual(plain(api.scrollMove(name)), plain(api.DIFF_KEYS[key]), key);
}
assert.equal(api.scrollCommand(["line", 1]), "scroll-line-down");
assert.equal(api.scrollCommand(["file", 1]), null);
assert.equal(api.scrollMove("focus"), null);
assert.equal(api.scrollMove("scroll-top-up"), null);
assert.equal(api.scrollMove("scroll-line"), null);

// The message scrolls by hand, inside 0..content - view.
const msg = (move, offset, delta = 0) => api.messageOffset({ move, delta, offset, view: 100, content: 400, line: 18 });
assert.equal(msg(["line", 1], 0), 18);
assert.equal(msg(["line", -1], 10), 0);
assert.equal(msg(["half", 1], 0), 50);
assert.equal(msg(["page", 1], 250), 300, "stops at the end");
assert.equal(msg(["bottom"], 0), 300);
assert.equal(msg(["top"], 200), 0);
assert.equal(msg(null, 40, 25), 65, "the wheel moves by its delta");
assert.equal(msg(null, 40, -100), 0);
assert.equal(api.messageOffset({ offset: 80, view: 100, content: 60, line: 18 }), 0, "a message that fits does not scroll");

// Moves stay inside their lists.
assert.equal(api.step(0, -1, 5), 0);
assert.equal(api.step(4, 1, 5), 4);
assert.equal(api.step(2, 1, 5), 3);
assert.equal(api.step(0, 1, 0), 0);
const move = (mv, top, page = 20, count = 120) => api.pagerTop({ move: mv, top, page, count });
assert.equal(move(["line", 1], 0), 1);
assert.equal(move(["page", 1], 95), 100, "a page down stops at the last screen");
assert.equal(move(["half", -1], 15), 5);
assert.equal(move(["bottom"], 0, 20, 10), 0, "a short diff has nothing below");
// scroll_to_item reveals by the least scroll: down reveals the new view's last row, up its first.
assert.equal(api.revealRow({ top: 0, next: 1, page: 38, count: 88 }), 38);
assert.equal(api.revealRow({ top: 0, next: 19, page: 38, count: 88 }), 56);
assert.equal(api.revealRow({ top: 40, next: 50, page: 38, count: 88 }), 87, "never past the last row");
assert.equal(api.revealRow({ top: 19, next: 0, page: 38, count: 88 }), 0);
assert.equal(api.revealRow({ top: 5, next: 4, page: 0, count: 88 }), 4);

// Folder: focused terminal, then a pane in the shown tab; this page focused keeps the last one.
const spaces = [{ id: "s1", active: true, machine: "vps", folder: "/space", tabs: [{ id: "t1", active: false }, { id: "t2", active: true }] }];
const panes = [{ tab: "t1", cwd: "/first" }, { tab: "t2", cwd: "/shown" }];
assert.equal(api.workFolder({ spaces, panes, focused: { space: "s1", terminal: "t9", cwd: "/focus" } }).folder, "/focus");
assert.equal(api.workFolder({ spaces, panes, focused: null }).folder, "/shown");
const previous = { folder: "/repo", machine: "vps", space: "s1" };
assert.equal(api.workFolder({ spaces, panes, focused: { space: "s1", terminal: null, cwd: null }, previous }), previous);

// Shown: herdr-t3 hides the panel; showing it with the commits slot active shows the page.
const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "../../layouts/herdr-t3.json"), "utf8"));
const walk = (node, id) => node.id === id ? node : (node.children ?? []).map((c) => walk(c, id)).find(Boolean);
walk(layout, "panel").hidden = false;
walk(layout, "panel-body").active = "files";
assert.equal(api.isShown(layout, "t3-commits"), false);
walk(layout, "panel-body").active = "commits";
assert.equal(api.isShown(layout, "t3-commits"), true);

// Rows draw on inert elements, one line each, with no handlers.
const now = 1700003600;
const row = api.commitRow({ sha: "s", short: "46d06f5", subject: "feat: x", author: "Ada", at: 1700000000, refs: ["main", "origin/main", "v1"] }, { t, now, selected: true, mono: "Mono" });
assert.deepEqual(strings(row), ["feat: x", "1h ago", "main", "origin/main", "+1", "Ada", "46d06f5"]);
assert.equal(row.style.h, api.SIZE.row);
assert.equal(row.style.bg, t.selected);
assert.deepEqual(handlers(row), []);
const bare = api.commitRow({ sha: "b", short: "b", subject: "", author: "B", at: now, refs: [] }, { t, now, selected: false, mono: "Mono" });
assert.deepEqual(strings(bare), ["(no subject)", "just now", "B", "b"]);
assert.equal(bare.style.bg, undefined);

const ctx = { t, size: 12, height: 18, runs: null };
const drawn = files[0].rows.map((r) => api.diffRow(r, ctx));
for (const line of drawn) assert.deepEqual(handlers(line), [], "no handler inside a virtual row");
for (const line of drawn) assert.equal(line.style.h, 18, "every row is one height");
assert.deepEqual(strings(drawn[0]), ["@@ -1,3 +1,3 @@ fn"]);
assert.equal(drawn[0].style.bg, t.raised);
assert.deepEqual(strings(drawn[1]), ["1", "1", "", "keep"]);
assert.deepEqual(strings(drawn[2]), ["2", "", "-", "old"]);
assert.equal(drawn[2].style.bg, `${t.ansi1}26`, "removed lines are tinted red");
assert.equal(drawn[3].style.bg, `${t.ansi2}26`, "added lines are tinted green");
assert.equal(drawn[1].style.bg, undefined, "context lines are not tinted");
const lit = api.diffRow(files[0].rows[3], { ...ctx, runs: [{ text: "const", kind: "keyword" }, { text: " x", kind: null }] });
assert.deepEqual(strings(lit).slice(-2), ["const", " x"]);

// Message fences: prose stays markdown, fences come apart with their language; an unclosed one runs to the end.
const body = "Why:\n\n```diff\n-a\n+b\n```\n\nThen `inline` text.\n\n~~~TS\nconst\tx = 1;\n~~~\n```\n@@ -1 +1 @@\n-x";
assert.deepEqual(plain(api.splitFences(body)), [
  { kind: "md", text: "Why:" },
  { kind: "code", lang: "diff", lines: ["-a", "+b"] },
  { kind: "md", text: "Then `inline` text." },
  { kind: "code", lang: "ts", lines: ["const   x = 1;"] },
  { kind: "code", lang: "", lines: ["@@ -1 +1 @@", "-x"] },
]);
assert.deepEqual(plain(api.splitFences("````md\n```js\nx\n```\n````")), [{ kind: "code", lang: "md", lines: ["```js", "x", "```"] }], "a longer fence holds a shorter one");
assert.deepEqual(plain(api.splitFences("plain only")), [{ kind: "md", text: "plain only" }]);
assert.ok(api.isDiffFence("diff") && api.isDiffFence("patch"));
assert.ok(api.isDiffFence("", ["@@ -1 +1 @@", "-x"]), "an untagged fence holding a diff");
assert.ok(!api.isDiffFence("ts", ["@@ -1 +1 @@"]));
assert.ok(!api.isDiffFence("", ["plain"]));
const diffLines = ["@@ -1 +1 @@", "-old", "+new", " same"].map((line) => api.fenceLine(line, { t, runs: null, isDiff: true }));
assert.deepEqual(diffLines.map((el) => el.style.text_color), [t.accent, t.ansi1, t.ansi2, t.foreground]);
const tsRuns = api.highlightLines(["const x = 1;"], api.fenceLanguage("typescript"));
const tsLine = api.fenceLine("const x = 1;", { t, runs: tsRuns[0], isDiff: false });
assert.equal(tsLine.items[0].style.text_color, t.ansi5, "a ts fence colors its keyword");
assert.deepEqual(handlers(tsLine), []);

// The top box: a long message leaves the files their rows; short content takes only its height.
const sizes = (message, files, cap = 400) => plain(api.infoLayout({ cap, message, files, row: 24, group: 26, pad: 4, minRows: 6, minMessage: 48 }));
assert.deepEqual(sizes(80, 3), { message: 80, files: 76, total: 183 }, "everything fits");
assert.deepEqual(sizes(900, 40), { message: 225, files: 148, total: 400 }, "a long message keeps 6 file rows");
assert.deepEqual(sizes(900, 2), { message: 321, files: 52, total: 400 }, "few files: the message gets the rest");
assert.deepEqual(sizes(60, 40), { message: 60, files: 313, total: 400 }, "a short message: the files get the rest");
assert.deepEqual(sizes(900, 40, 150), { message: 48, files: 75, total: 150 }, "a small cap still shows some message and a file");

console.log("t3-commits: all checks passed");
