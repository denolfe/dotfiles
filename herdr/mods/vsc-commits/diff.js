// A file's diff in one commit, as a pane in the main area. Props: { diff: { id, cwd, machine,
// sha, short, subject, path, oldPath, status } }, set by the Commits view.
import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { exec, props, panes, theme, settings, run, shared } from "herdr";
import { diffRows, fileDetail, splitPath } from "./model.js";
import { diffRow, Icon } from "./rows.js";
import { MOD, PANES_KEY } from "./panel.js";

// In widths of the code font's size, so a diff scrolls sideways as far as its longest line.
const CHAR_WIDTH = 0.62;
const GUTTERS = 12;
const HEADER = 34;

const codeFont = () => settings().font_family ?? settings().font ?? "JetBrains Mono";
const codeSize = () => Number(settings().font_size) || 12;

export default class DiffView {
  init(_props, cx) {
    this.diff = props()?.diff ?? {};
    this.rows = [];
    this.width = 300;
    this.error = null;
    this.loading = true;
    this.load(cx);
  }

  load(cx) {
    const { cwd, machine, sha, path, oldPath } = this.diff;
    const paths = oldPath && oldPath !== path ? [oldPath, path] : [path];
    cx.spawn(async (cx) => {
      try {
        const out = await exec(
          "git",
          ["--literal-pathspecs", "show", "--diff-merges=first-parent", "--format=", "--no-color",
            "--no-ext-diff", "--no-textconv", "-M", sha, "--", ...paths],
          { cwd, on: machine ?? null, timeout: 30000 },
        );
        if (out.code !== 0) throw Error(out.stderr.trim() || "Cannot read this diff.");
        this.rows = diffRows(out.stdout);
        const longest = this.rows.reduce((most, row) => Math.max(most, row.text.length), 0);
        this.width = Math.max(300, (longest * CHAR_WIDTH + GUTTERS) * codeSize());
      } catch (e) {
        this.error = e?.message ?? String(e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  // The pane recorded when it opened; else the focused copy of this mod, as a click focuses it.
  ownPane() {
    const recorded = (shared(PANES_KEY) ?? {})[this.diff.id];
    const live = panes().filter((p) => p.mod === MOD);
    if (recorded && live.some((p) => p.pane === recorded)) return recorded;
    return (live.find((p) => p.focused) ?? (live.length === 1 ? live[0] : null))?.pane ?? null;
  }

  render(_cx) {
    const t = theme();
    return v_flex()
      .id("vsc-commits-diff")
      .size_full()
      .on_size_change((size, cx) => {
        this.height = size.height / (Number(settings().zoom) || 1);
        cx.notify();
      })
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(13)
      .child(this.header(t))
      .child(this.body(t));
  }

  header(t) {
    const { path = "", oldPath, short, subject } = this.diff;
    const { name } = splitPath(path);
    // One shrinking text after the name, so the close button stays in a narrow pane.
    const detail = [fileDetail({ path, oldPath }), [short, subject].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
    return h_flex()
      .h(HEADER)
      .flex_none()
      .px(12)
      .gap(8)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(Icon("git-commit", 14).text_color(t.muted))
      .child(div().flex_none().max_w(260).truncate().child(name || "No file"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(detail))
      .child(
        div()
          .id("vsc-commits-close")
          .flex_none()
          .size(22)
          .flex()
          .items_center()
          .justify_center()
          .rounded(4)
          .cursor_pointer()
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => {
            const pane = this.ownPane();
            run("pane.close", pane ? { pane } : {});
          })
          .child(Icon("x", 14)),
      );
  }

  body(t) {
    if (this.error || this.loading)
      return div().px(12).py(8).text_size(12).text_color(t.dim).child(this.error ?? "Loading diff…");
    const size = codeSize();
    const height = Math.round(size * 1.5);
    const rows = this.rows;
    const ctx = { t, size, height };
    const id = `vsc-commits-diff-${this.diff.id}`;
    const list = v_virtual_list(id, rows.length, height, (i) => String(i), (range) =>
      rows.slice(range.start, range.end).map((row) => diffRow(row, ctx)),
    ).size_full();
    // A virtual list needs a definite height; a flex_1 chain alone lays it out at zero.
    return div()
      .h(Math.max(0, (this.height ?? 0) - HEADER))
      .flex_none()
      .relative()
      .font_family(codeFont())
      .text_size(size)
      .child(
        div()
          .id("vsc-commits-diff-x")
          .size_full()
          .overflow_x_scrollbar()
          .child(div().w_full().min_w(this.width).h_full().child(list)),
      )
      .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0());
  }
}
