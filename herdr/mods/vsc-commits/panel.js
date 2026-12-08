// The Commits view: the branch's commits since its base, each opening to its files; a file
// opens its diff as a pane of this mod beside the shown tab's panes.
import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { exec, spaces, panes, focused, layout, window, theme, settings, run, shared, setShared, nextCommand, checking } from "herdr";
import {
  COMMIT_CAP,
  LOG_FORMAT,
  chooseBase,
  isOnBase,
  isShown,
  listRows,
  parseLog,
  parseNameStatus,
  splitPath,
  summary,
  workFolder,
} from "./model.js";
import { listRow, ROW } from "./rows.js";

export const MOD = "vsc-commits";
// Diff pane ids by the diff's own id, so a diff pane can close itself.
export const PANES_KEY = "vsc-commits.panes";
const POLL_MS = 500;
const REFRESH_MS = 10000;
const LIST_ID = "vsc-commits-list";
const HEADER = 28;

export default class CommitsPanel {
  init(_props, cx) {
    this.where = null;
    this.context = null;
    this.result = null;
    this.error = null;
    this.token = 0;
    this.refreshedAt = 0;
    this.expanded = new Set();
    this.files = {};
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => this.tick(cx));
    this.tick(cx);
    cx.spawn(async (cx) => {
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  // `vsc-commits.<command>` for keys: refresh, toggle:<sha prefix>, open:<sha prefix>:<path>.
  command(command, cx) {
    if (command === "refresh") return this.refresh(cx);
    const [verb, prefix, ...rest] = String(command).split(":");
    const commit = prefix && this.result?.commits.find((c) => c.sha.startsWith(prefix));
    if (!commit) return;
    if (verb === "toggle") this.toggle(commit.sha, cx);
    const file = this.files[commit.sha]?.files?.find((f) => f.path === rest.join(":"));
    if (verb === "open" && file) this.openDiff(commit, file, cx);
  }

  // Cheap checks every tick; git runs only on a new folder or once the refresh time is up.
  tick(cx) {
    if (window()?.visible === false || !isShown(layout(), MOD)) return;
    const where = workFolder({ spaces: spaces(), panes: panes(), focused: focused(), previous: this.where });
    const key = JSON.stringify(where);
    if (key !== this.context) {
      this.context = key;
      this.where = where;
      this.result = null;
      this.error = null;
      this.expanded = new Set();
      this.refresh(cx);
      cx.notify();
      return;
    }
    if (Date.now() - this.refreshedAt >= REFRESH_MS) this.refresh(cx);
  }

  refresh(cx) {
    const where = this.where;
    const token = ++this.token;
    this.refreshedAt = Date.now();
    if (!where) return;
    cx.spawn(async (cx) => {
      let result = null;
      let error = null;
      try {
        result = await readCommits(where);
      } catch (e) {
        error = e?.message ?? String(e);
      }
      if (token !== this.token) return;
      const changed = JSON.stringify([result, error]) !== JSON.stringify([this.result, this.error]);
      this.result = result;
      this.error = error;
      if (changed) cx.notify();
    });
  }

  clickRow(row, cx) {
    if (row?.kind === "commit") this.toggle(row.commit.sha, cx);
    if (row?.kind === "file") this.openDiff(row.commit, row.file, cx);
  }

  toggle(sha, cx) {
    if (this.expanded.has(sha)) this.expanded.delete(sha);
    else {
      this.expanded.add(sha);
      if (!this.files[sha] || this.files[sha].error) this.loadFiles(sha, cx);
    }
    cx.notify();
  }

  loadFiles(sha, cx) {
    const { root, machine } = this.result;
    this.files[sha] = { loading: true };
    cx.spawn(async (cx) => {
      try {
        const out = await git(
          ["show", "--name-status", "-z", "--diff-merges=first-parent", "--format=", sha],
          { folder: root, machine },
        );
        if (out.code !== 0) throw Error(out.stderr.trim() || "Cannot read this commit");
        this.files[sha] = { files: parseNameStatus(out.stdout) };
      } catch (e) {
        this.files[sha] = { error: e?.message ?? String(e) };
      }
      cx.notify();
    });
  }

  // A shown diff pane of this mod in the tab is replaced, so clicks never pile up panes.
  openDiff(commit, file, cx) {
    const { root, machine } = this.result;
    const id = `${commit.sha}:${file.path}:${Date.now()}`;
    const diff = {
      id,
      cwd: root,
      machine,
      sha: commit.sha,
      short: commit.short,
      subject: commit.subject,
      path: file.path,
      oldPath: file.oldPath ?? null,
      status: file.status,
    };
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs?.find((t) => t.active)?.id;
    const inTab = panes().filter((p) => p.tab === tab);
    const diffPanes = new Set(Object.values(shared(PANES_KEY) ?? {}));
    const old = inTab.find((p) => p.mod === MOD && diffPanes.has(p.pane));
    const anchor = old ?? inTab.find((p) => p.focused) ?? inTab[0];
    const before = new Set(panes().map((p) => p.pane));
    run("pane.split", { direction: "right", ...(anchor ? { pane: anchor.pane } : {}), mod: MOD, props: { diff } });
    if (old) run("pane.close", { pane: old.pane });
    cx.timer.after(0, (cx) => this.adopt(before, diff, cx));
  }

  // Names the new pane after its file and records its id for the pane's close button.
  adopt(before, diff, cx) {
    const added = panes().find((p) => p.mod === MOD && !before.has(p.pane));
    if (!added) return;
    run("pane.rename", { pane: added.pane, name: `${splitPath(diff.path).name} (${diff.short})` });
    const live = new Set(panes().map((p) => p.pane));
    const known = Object.entries(shared(PANES_KEY) ?? {}).filter(([, pane]) => live.has(pane));
    setShared(PANES_KEY, { ...Object.fromEntries(known), [diff.id]: added.pane });
    cx.notify();
  }

  render(_cx) {
    const t = theme();
    return v_flex()
      .id("vsc-commits")
      .size_full()
      .on_size_change((size, cx) => {
        this.height = size.height / (Number(settings().zoom) || 1);
        cx.notify();
      })
      .bg(t.chrome)
      .text_color(t.foreground)
      .text_size(13)
      .child(
        h_flex()
          .h(HEADER)
          .flex_none()
          .px(12)
          .items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(this.headline())),
      )
      .child(this.body(t));
  }

  headline() {
    if (this.error) return "Commits";
    if (!this.result) return "Loading commits…";
    return summary({ ...this.result, count: this.result.total });
  }

  body(t) {
    const message = this.message();
    if (message || !this.result) return div().px(12).py(8).text_size(12).text_color(t.dim).child(message ?? "");
    const rows = listRows({ ...this.result, expanded: this.expanded, files: this.files });
    const ctx = { t, now: Date.now() / 1000 };
    const list = v_virtual_list(
      LIST_ID,
      rows.length,
      rows.map((row) => ROW[row.kind]),
      (i) => rows[i].key,
      (range) => rows.slice(range.start, range.end).map((row) => listRow(row, ctx)),
    )
      .size_full()
      .on_item_click((key, cx) => this.clickRow(rows.find((row) => row.key === key), cx));
    // A virtual list needs a definite height; a flex_1 chain alone lays it out at zero.
    return div()
      .h(Math.max(0, (this.height ?? 0) - HEADER))
      .flex_none()
      .relative()
      .child(list)
      .child(Scrollbar.vertical(LIST_ID).viewport_from_layout().absolute().inset_0());
  }

  message() {
    if (this.error) return this.error;
    if (!this.where) return "No folder to follow in this space.";
    if (!this.result) return null;
    const { base, branch, commits } = this.result;
    if (!base) return "Fetch or create main to compare against.";
    if (commits.length) return null;
    return isOnBase(branch, base) ? `Nothing ahead of ${base}.` : `No commits since ${base}.`;
  }
}

function git(args, { folder, machine }) {
  return exec("git", args, { cwd: folder, on: machine, timeout: 15000 });
}

async function readCommits(where) {
  const top = await git(["rev-parse", "--show-toplevel"], where);
  if (top.code !== 0) throw Error("Not a git repository.");
  const at = { folder: top.stdout.trim(), machine: where.machine };
  const [branch, originHead, main, master] = await Promise.all([
    git(["branch", "--show-current"], at),
    git(["rev-parse", "--abbrev-ref", "origin/HEAD"], at),
    git(["rev-parse", "--verify", "--quiet", "refs/heads/main"], at),
    git(["rev-parse", "--verify", "--quiet", "refs/heads/master"], at),
  ]);
  const base = chooseBase({
    originHead: originHead.code === 0 ? originHead.stdout : null,
    hasMain: main.code === 0,
    hasMaster: master.code === 0,
  });
  const result = { root: at.folder, machine: at.machine, branch: branch.stdout.trim(), base, commits: [], total: 0 };
  if (!base) return result;
  const range = `${base}..HEAD`;
  const [log, count] = await Promise.all([
    git(["log", `--max-count=${COMMIT_CAP}`, `--format=${LOG_FORMAT}`, range, "--"], at),
    git(["rev-list", "--count", range, "--"], at),
  ]);
  if (log.code !== 0) throw Error(log.stderr.trim() || "Cannot read the log.");
  result.commits = parseLog(log.stdout);
  result.total = Math.max(result.commits.length, Number(count.stdout.trim()) || 0);
  return result;
}
