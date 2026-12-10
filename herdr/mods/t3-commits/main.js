// Commits: gli (functions/gl.sh) as a t3 panel page, drawn with better-changes' components. The log on top
// with fzf's keys; under it the selected commit: its message as markdown, its files, and one file's diff.
// n/N move between that commit's files. Enter gives the commit the whole panel: j/k pick a file, enter focuses its
// diff, where less's keys (as delta pages) scroll it.
import { View, div } from "gpui-kit";
import { v_flex, Scrollbar, v_virtual_list, VirtualListScrollHandle, ScrollHandle, TextView } from "gpui-base";
import { exec, spaces, panes, focused, layout, window, theme, settings, run, checking } from "herdr";
import {
  COMMIT_CAP,
  HIGHLIGHT_ROWS,
  LIST_KEYS,
  LOG_FORMAT,
  META_FORMAT,
  COMMIT_KEYS,
  DIFF_KEYS,
  commitFiles,
  githubRepo,
  isShown,
  keyName,
  messageOffset,
  pagerTop,
  parseLog,
  parseMeta,
  revealRow,
  fileDetail,
  infoLayout,
  isDiffFence,
  splitFences,
  splitPath,
  step,
  workFolder,
} from "./model.js";
import { commitRow, diffRow, fenceLine } from "./rows.js";
import { fenceLanguage, highlightLines, languageOf, tokenizeLine } from "./syntax.js";
import { pierreFileIcon } from "./pierre-icons.js";
import {
  TEXT,
  RADIUS,
  SIZE,
  codeFont,
  codeSize,
  Panel,
  PanelHeader,
  Badge,
  IconButton,
  GroupHeader,
  Row,
  DiffStat,
  StatusLetter,
  Message,
} from "./ui.js";

const MOD = "t3-commits";
const POLL_MS = 500;
const REFRESH_MS = 10000;
const FLASH_MS = 1500;
const SHOW_CACHE = 40;
const LIST_ID = "t3-commits-list";
// t3-files ships the pierre icon shapes; svg paths reach across mod folders, imports do not.
const PIERRE = "mods/t3-files";
// gli's fzf gives the preview 80% of the height.
const LIST_SHARE = 0.2;
// The message and file list take at most this much of the commit's height; the diff gets the rest.
const INFO_SHARE = 0.45;
const INFO_PADDING = 4;
// The files keep this many rows in view however long the message; the message keeps at least this height.
const MIN_FILE_ROWS = 6;
const MIN_MESSAGE = 48;
// One j/k step through the message, about one line of its text.
const MESSAGE_LINE = 18;
// In widths of the code font's size, so a diff scrolls sideways as far as its longest line.
const CHAR_WIDTH = 0.62;
const LIST_HINT = "j/k · enter · n/N file · ⌃y copy · ⌃o PR";
const COMMIT_HINT = "j/k · d/u scroll · n/N file · enter diff · q back";
const DIFF_HINT = "j/k · d/u · space/w · g/G · n/N · q files";

const zoom = () => Number(settings().zoom) || 1;
const codeRow = () => Math.round(codeSize() * 1.5);

export default class T3Commits extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.listScroll = VirtualListScrollHandle.new();
    this.diffScroll = VirtualListScrollHandle.new();
    this.infoScroll = ScrollHandle.new();
    this.where = null;
    this.context = null;
    this.log = null;
    this.error = null;
    this.selected = 0;
    this.fileIndex = 0;
    this.mode = "list";
    // In the pager: "commit" (keys scroll the message) or "diff" (keys scroll the file's diff).
    this.zone = "commit";
    this.shows = new Map();
    this.token = 0;
    this.refreshedAt = 0;
    this.shown = false;
    this.flash = null;
    this.height = 0;
    this.aboutHeight = 0;
    this.messageTop = 0;
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => this.tick(cx));
    this.tick(cx);
  }

  render(_cx) {
    return Panel({ id: MOD })
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .on_size_change((size, cx) => {
        this.height = size.height / zoom();
        cx.notify();
      })
      .child(this.mode === "pager" && this.current() ? this.pagerHeader() : this.listHeader())
      .child(this.body());
  }

  // Cheap checks every tick; git runs only on a new folder or once the refresh time is up.
  tick(cx) {
    if (window()?.visible === false || !isShown(layout(), MOD)) {
      this.shown = false;
      return;
    }
    // Shown: it takes the keyboard, as gli does when it starts. Focus waits for a frame.
    if (!this.shown) {
      this.shown = true;
      cx.timer.after(0, () => this.handle.focus());
    }
    const where = workFolder({ spaces: spaces(), panes: panes(), focused: focused(), previous: this.where });
    const key = JSON.stringify(where);
    if (key !== this.context) {
      this.context = key;
      this.where = where;
      this.log = null;
      this.error = null;
      this.selected = 0;
      this.fileIndex = 0;
      this.messageTop = 0;
      this.mode = "list";
      this.shows.clear();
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
      let log = null;
      let error = null;
      try {
        log = await readLog(where);
      } catch (e) {
        error = e?.message ?? String(e);
      }
      if (token !== this.token) return;
      if (JSON.stringify([log, error]) === JSON.stringify([this.log, this.error])) return;
      // The selection follows its commit when new ones arrive above it.
      const sha = this.current()?.sha;
      const at = log?.commits.findIndex((c) => c.sha === sha) ?? -1;
      if (at < 0) {
        this.fileIndex = 0;
        this.messageTop = 0;
      }
      this.selected = at >= 0 ? at : Math.min(this.selected, Math.max(0, (log?.commits.length ?? 1) - 1));
      this.log = log;
      this.error = error;
      this.loadShow(cx);
      cx.notify();
    });
  }

  current() {
    return this.log?.commits[this.selected] ?? null;
  }

  show() {
    return this.shows.get(this.current()?.sha ?? "") ?? null;
  }

  loadShow(cx) {
    const commit = this.current();
    if (!commit || this.shows.has(commit.sha)) return;
    const at = { folder: this.log.root, machine: this.log.machine };
    this.shows.set(commit.sha, { loading: true });
    if (this.shows.size > SHOW_CACHE) this.shows.delete(this.shows.keys().next().value);
    const diff = ["--format=", "-M", "--diff-merges=first-parent"];
    cx.spawn(async (cx) => {
      let show;
      try {
        const [meta, nameStatus, numstat, patch] = await Promise.all([
          git(["show", "-s", `--format=${META_FORMAT}`, commit.sha], at),
          git(["show", ...diff, "--name-status", "-z", commit.sha], at),
          git(["show", ...diff, "--numstat", "-z", commit.sha], at),
          git(["show", ...diff, "--patch", "--no-color", "--no-ext-diff", "--no-textconv", commit.sha], at),
        ]);
        const failed = [meta, nameStatus, numstat, patch].find((out) => out.code !== 0);
        if (failed) throw Error(failed.stderr.trim() || "Cannot read this commit.");
        show = {
          meta: parseMeta(meta.stdout),
          files: commitFiles({ nameStatus: nameStatus.stdout, numstat: numstat.stdout, patch: patch.stdout }),
        };
      } catch (e) {
        show = { error: e?.message ?? String(e) };
      }
      this.shows.set(commit.sha, show);
      cx.notify();
    });
  }

  onKey(e, cx) {
    const key = keyName(e);
    const move = this.keys()[key];
    if (!move) return;
    cx.stop_propagation();
    const [what, dir] = move;
    if (what === "commit") this.selectCommit(this.selected + dir, cx);
    else if (what === "file") this.selectFile(this.fileIndex + dir);
    else if (what === "open") this.openPager();
    else if (what === "diff") this.zone = "diff";
    else if (what === "message") this.zone = "commit";
    else if (what === "back") this.mode = "list";
    else if (what === "copy") this.copyHash(cx);
    else if (what === "browse") this.browse(cx);
    // q leaves gli; here it puts the panel showing this page away.
    else if (what === "quit") run("t3-tabs.commits", {});
    else if (this.zone === "diff") this.scrollDiff(move);
    else this.scrollMessage({ move });
    cx.notify();
  }

  // The message's view height is the last drawn one (infoLayout's), so keys and the wheel clamp to what shows.
  scrollMessage({ move = null, delta = 0 }) {
    const next = messageOffset({ move, delta, offset: this.messageTop, view: this.messageViewHeight ?? 0,
      content: this.aboutHeight, line: MESSAGE_LINE });
    if (next === this.messageTop) return false;
    this.messageTop = next;
    return true;
  }

  keys() {
    if (this.mode !== "pager") return LIST_KEYS;
    return this.zone === "diff" ? DIFF_KEYS : COMMIT_KEYS;
  }

  selectCommit(index, cx) {
    const count = this.log?.commits.length ?? 0;
    if (!count) return;
    const next = step(index, 0, count);
    if (next !== this.selected) {
      this.selected = next;
      this.messageTop = 0;
      this.fileIndex = 0;
      this.diffScroll.scroll_to_item(0, "top");
    }
    // The least scroll that shows it, as fzf moves its list.
    this.listScroll.scroll_to_item(this.selected);
    this.loadShow(cx);
    cx.notify();
  }

  // n/N or a click: another of the commit's files, its diff from the top, its row in view.
  selectFile(index) {
    const count = this.show()?.files?.length ?? 0;
    if (!count) return;
    const next = step(index, 0, count);
    if (next === this.fileIndex) return;
    this.fileIndex = next;
    this.diffScroll.scroll_to_item(0, "top");
    this.infoScroll.scroll_to_item(next);
  }

  openPager() {
    if (!this.current()) return;
    this.mode = "pager";
    this.zone = "commit";
    this.diffScroll.scroll_to_item(0, "top");
    this.infoScroll.scroll_to_item(this.fileIndex);
  }

  scrollDiff(move) {
    const file = this.show()?.files?.[this.fileIndex];
    if (!file) return;
    const height = codeRow();
    const count = file.rows.length;
    // A part-shown first row counts as passed, so a run of j never re-reveals a row already at the bottom edge.
    const top = Math.ceil(this.diffScroll.offset().y / height - 0.01);
    const page = Math.floor(this.diffScroll.viewport_size().height / height);
    const next = pagerTop({ move, top, page, count });
    if (next !== top) this.diffScroll.scroll_to_item(revealRow({ top, next, page, count }));
  }

  copyHash(cx) {
    const commit = this.current();
    if (!commit) return;
    cx.write_to_clipboard(commit.short);
    this.say(`Copied ${commit.short}`, cx);
  }

  // The commit's PR if GitHub knows one, else the commit's page, as gli's ctrl-o.
  browse(cx) {
    const commit = this.current();
    const repo = this.log?.repo;
    if (!commit) return;
    if (!repo) return this.say("No github.com remote", cx);
    const { root, machine } = this.log;
    cx.spawn(async (cx) => {
      let url = `https://github.com/${repo}/commit/${commit.sha}`;
      try {
        const out = await exec("gh", ["api", `repos/${repo}/commits/${commit.sha}/pulls`, "--jq", ".[0].html_url"],
          { cwd: root, on: machine, timeout: 15000 });
        const pr = out.stdout.trim();
        if (out.code === 0 && pr.startsWith("https://github.com/")) url = pr;
      } catch {
        // No gh or no auth: the commit page.
      }
      await exec("open", [url], { timeout: 10000 });
      this.say("Opened in browser", cx);
    });
  }

  say(text, cx) {
    const flash = { text };
    this.flash = flash;
    cx.timer.after(FLASH_MS, (cx) => {
      if (this.flash !== flash) return;
      this.flash = null;
      cx.notify();
    });
    cx.notify();
  }

  // ── Drawing ─────────────────────────────────────────────────────────────

  listHeader() {
    const t = theme();
    return PanelHeader()
      .px(12)
      .child(div().flex_none().font_medium().child("History"))
      .when(Boolean(this.log), (el) => el.child(Badge(this.log.total)))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(TEXT.caption)
        .text_color(this.flash ? t.ansi2 : t.dim).child(this.flash?.text ?? LIST_HINT));
  }

  pagerHeader() {
    const t = theme();
    const commit = this.current();
    return PanelHeader()
      .child(IconButton({ id: "commit-back", icon: "chevron-left", label: "Back to history (q)", onClick: (cx) => {
        this.mode = "list";
        cx.notify();
      } }))
      .child(div().flex_none().text_size(TEXT.caption).text_color(t.dim).font_family(codeFont()).child(commit.short))
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.caption)
        .text_color(this.flash ? t.ansi2 : t.dim).child(this.flash?.text ?? (this.zone === "diff" ? DIFF_HINT : COMMIT_HINT)))
      .when(Boolean(this.log?.repo), (el) => el.child(IconButton({ id: "commit-open", icon: "external-link",
        label: "Open the PR or commit on GitHub (⌃o)", onClick: (cx) => this.browse(cx) })));
  }

  body() {
    const message = this.message();
    if (message) return Message(message, Boolean(this.error));
    const height = Math.max(0, this.height - SIZE.header - 2);
    if (this.mode === "pager") return this.commitView(height);
    const listHeight = Math.min(height, Math.max(SIZE.row * 3 + 12, Math.round(height * LIST_SHARE)));
    const t = theme();
    return v_flex()
      .flex_none()
      .child(this.listView(listHeight))
      .child(div().h(1).flex_none().bg(t.border))
      .child(this.commitView(Math.max(0, height - listHeight - 1)));
  }

  message() {
    if (this.error) return this.error;
    if (!this.where) return "No folder to follow in this space.";
    if (!this.log) return "Loading history…";
    if (!this.log.commits.length) return "No commits yet.";
    return null;
  }

  listView(height) {
    const t = theme();
    const commits = this.log.commits;
    const ctx = { t, now: Date.now() / 1000, mono: codeFont() };
    const list = v_virtual_list(LIST_ID, commits.length, SIZE.row, (i) => commits[i].sha, (range) =>
      commits.slice(range.start, range.end).map((commit, i) =>
        commitRow(commit, { ...ctx, selected: range.start + i === this.selected }),
      ),
    )
      .track_scroll(this.listScroll)
      .size_full()
      // A click picks a commit; a click on the picked one opens it, as enter.
      .on_item_click((key, cx) => {
        const at = commits.findIndex((c) => c.sha === key);
        if (at < 0) return;
        if (at === this.selected) this.openPager();
        else this.selectCommit(at, cx);
        cx.notify();
      });
    // A virtual list needs a definite height; a flex_1 chain alone lays it out at zero.
    return div()
      .h(height)
      .flex_none()
      .relative()
      .p(6)
      .child(list)
      .child(Scrollbar.vertical(LIST_ID).viewport_from_layout().absolute().inset_0());
  }

  // The selected commit: message and files in a scroll capped at INFO_SHARE, the file's diff under them.
  commitView(height) {
    const show = this.show();
    if (!show || show.loading) return Message("Loading commit…");
    if (show.error) return Message(show.error, true);
    const t = theme();
    const sha = this.current().sha;
    const fileIndex = Math.min(this.fileIndex, Math.max(0, show.files.length - 1));
    const isPager = this.mode === "pager";
    const isDiffFocused = isPager && this.zone === "diff";
    // Two scrolls, each sized to its content and capped (a scroll area fills any max_h it gets): the message,
    // then the files under a fixed heading. A long message cannot push the files out of view.
    const sizes = infoLayout({
      cap: Math.round(height * INFO_SHARE),
      message: this.aboutHeight,
      files: show.files.length,
      row: SIZE.row,
      group: SIZE.group,
      pad: INFO_PADDING,
      minRows: MIN_FILE_ROWS,
      minMessage: MIN_MESSAGE,
    });
    const info = v_flex()
      .id("t3-commits-info")
      .h(sizes.total)
      .flex_none()
      // The line over the diff turns accent while the diff has the keys.
      .border_b(1)
      .border_color(isDiffFocused ? t.accent : t.border)
      .when(isPager, (el) => el.on_mouse_down("left", (_e, cx) => this.focusZone("commit", cx)))
      .child(this.messageView(sha, show.meta, sizes.message))
      .child(GroupHeader({ id: "group-files", label: "Changes", count: show.files.length, detail: "n/N" })
        .border_t(1).border_color(t.border))
      .child(
        v_flex()
          .id("t3-commits-files")
          .h(sizes.files)
          .flex_none()
          .overflow_y_scrollbar()
          .track_scroll(this.infoScroll)
          .pb(INFO_PADDING)
          .children(show.files.map((file, i) => this.fileRow(file, i === fileIndex, i))),
      );
    const file = show.files[fileIndex];
    const diff = file ? this.diffView(sha, fileIndex, file, Math.max(0, height - sizes.total)) : Message("No file changes.");
    return v_flex()
      .h(height)
      .flex_none()
      .child(info)
      .child(isPager ? diff.on_mouse_down("left", (_e, cx) => this.focusZone("diff", cx)) : diff);
  }

  // The message, scrolled by hand (messageOffset): keys and the wheel move `messageTop`, a thumb shows where.
  messageView(sha, meta, height) {
    const t = theme();
    this.messageViewHeight = height;
    // A shorter message after a resize or a new measure: the offset comes back inside it.
    this.scrollMessage({});
    const content = this.aboutHeight;
    const hasMore = content > height + 0.5;
    const thumb = hasMore ? Math.max(16, (height * height) / content) : 0;
    const thumbTop = hasMore ? (this.messageTop / (content - height)) * (height - thumb) : 0;
    return div()
      .id("t3-commits-message")
      .h(height)
      .flex_none()
      .relative()
      .overflow_hidden()
      .on_scroll_wheel((e, cx) => {
        if (!hasMore) return;
        cx.stop_propagation();
        if (this.scrollMessage({ delta: -e.delta.y / zoom() })) cx.notify();
      })
      .child(div().mt(-this.messageTop).child(this.about(sha, meta)))
      .when(hasMore, (el) => el.child(
        div().absolute().right(2).top(thumbTop).w(4).h(thumb).rounded(2).bg(t.border),
      ));
  }

  // In the pager a press picks which part the keys go to; the panel takes the keyboard on any press.
  focusZone(zone, cx) {
    if (this.zone === zone) return;
    this.zone = zone;
    cx.notify();
  }

  about(sha, meta) {
    const t = theme();
    const when = new Date(meta.at * 1000).toLocaleString();
    return v_flex()
      .flex_none()
      .px(14)
      .py(8)
      .gap(2)
      .on_size_change((size, cx) => {
        const measured = size.height / zoom();
        if (Math.abs(measured - this.aboutHeight) < 0.5) return;
        this.aboutHeight = measured;
        cx.notify();
      })
      .child(TextView.markdown(`t3-commits-subject-${sha}`, meta.subject).selectable(true).scrollable(false)
        .font_medium().text_size(TEXT.body).text_color(t.foreground))
      .child(div().text_size(TEXT.caption).text_color(t.dim).child(`${meta.author} · ${when}`))
      .when(Boolean(meta.body), (el) => el.child(
        v_flex().pt(4).gap(6).children(messageParts(meta).map((part, i) => part.kind === "code"
          ? this.fenceBlock(`t3-commits-fence-${sha}-${i}`, part)
          : TextView.markdown(`t3-commits-body-${sha}-${i}`, part.text).selectable(true).scrollable(false)
            .text_size(TEXT.small).text_color(t.muted))),
      ));
  }

  // A fenced block from the message, colored here: TextView draws fences plain.
  fenceBlock(id, { lines, runs, isDiff }) {
    const t = theme();
    const size = TEXT.small;
    const longest = lines.reduce((most, line) => Math.max(most, line.length), 0);
    return div()
      .id(id)
      .w_full()
      .flex_none()
      .rounded(RADIUS.control)
      .bg(t.raised)
      .overflow_x_scrollbar()
      .font_family(codeFont())
      .text_size(size)
      .child(
        v_flex()
          .flex_none()
          .min_w(longest * CHAR_WIDTH * size + 16)
          .px(8)
          .py(6)
          .children(lines.map((line, i) => fenceLine(line, { t, runs: runs?.[i] ?? null, isDiff }))),
      );
  }

  fileRow(file, selected, index) {
    const t = theme();
    const { name } = splitPath(file.path);
    // In the pager, picking a file also hands the keys to its diff.
    return Row({ id: `file-${index}`, selected, onClick: (cx) => {
      this.selectFile(index);
      if (this.mode === "pager") this.zone = "diff";
      cx.notify();
    } })
      .mx(6)
      .child(pierreFileIcon(t, PIERRE, file.path, 14))
      .child(div().max_w(190).flex_none().truncate().child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(fileDetail(file)))
      .child(DiffStat(file))
      .child(StatusLetter(file.status));
  }

  diffView(sha, index, file, height) {
    const t = theme();
    const size = codeSize();
    const row = codeRow();
    const id = `t3-commits-diff-${sha}-${index}`;
    if (file.runs === undefined) file.runs = highlight(file.rows, file.path);
    const runs = file.runs;
    file.longest ??= file.rows.reduce((most, r) => Math.max(most, r.text.length), 0);
    const list = v_virtual_list(id, file.rows.length, row, (i) => String(i), (range) =>
      file.rows.slice(range.start, range.end).map((r) => diffRow(r, { t, size, height: row, runs: runs?.get(r) ?? null })),
    )
      .track_scroll(this.diffScroll)
      .size_full();
    return div()
      .h(height)
      .flex_none()
      .relative()
      .font_family(codeFont())
      .text_size(size)
      .child(
        div()
          .id(`${id}-x`)
          .size_full()
          .overflow_x_scrollbar()
          .child(div().w_full().min_w(Math.max(300, (file.longest * CHAR_WIDTH + 12) * size)).h_full().child(list)),
      )
      .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0());
  }
}

function git(args, { folder, machine }) {
  return exec("git", args, { cwd: folder, on: machine, timeout: 15000 });
}

async function readLog(where) {
  const top = await git(["rev-parse", "--show-toplevel"], where);
  if (top.code !== 0) throw Error("Not a git repository.");
  const at = { folder: top.stdout.trim(), machine: where.machine };
  const [log, count, remote] = await Promise.all([
    // gl's width: 7, longer only where git needs it to stay unique (a big repo's default is longer).
    git(["log", "--abbrev=7", `--max-count=${COMMIT_CAP}`, `--format=${LOG_FORMAT}`, "HEAD", "--"], at),
    git(["rev-list", "--count", "HEAD", "--"], at),
    git(["config", "--get", "remote.origin.url"], at),
  ]);
  // A repository with no commits yet: git log fails on HEAD.
  if (log.code !== 0) return { root: at.folder, machine: at.machine, repo: null, commits: [], total: 0 };
  const commits = parseLog(log.stdout);
  return {
    root: at.folder,
    machine: at.machine,
    repo: githubRepo(remote.stdout),
    commits,
    total: Math.max(commits.length, Number(count.stdout.trim()) || 0),
  };
}

// The body's prose and fences, each fence with its lexer runs; worked out once per commit, as rows redraw often.
function messageParts(meta) {
  meta.parts ??= splitFences(meta.body).map((part) => {
    if (part.kind !== "code") return part;
    const isDiff = isDiffFence(part.lang, part.lines);
    let runs = null;
    try {
      if (!isDiff) runs = highlightLines(part.lines, fenceLanguage(part.lang));
    } catch {
      // The lexer failed on this block: it draws plain.
    }
    return { ...part, isDiff, runs };
  });
  return meta.parts;
}

// Syntax runs for each code row; the old and new sides carry their own open state, a hunk starts both afresh.
function highlight(rows, path) {
  if (rows.length > HIGHLIGHT_ROWS) return null;
  const language = languageOf(path);
  const runs = new Map();
  let before = null;
  let after = null;
  try {
    for (const row of rows) {
      if (row.kind === "@") before = after = null;
      if (row.kind !== "+" && row.kind !== "-" && row.kind !== " ") continue;
      const result = tokenizeLine(row.text, language, row.kind === "-" ? before : after);
      runs.set(row, result.runs);
      if (row.kind === "-") before = result.state;
      else if (row.kind === " ") before = after = result.state;
      else after = result.state;
    }
  } catch {
    return null;
  }
  return runs;
}
