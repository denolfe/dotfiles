// Row elements for the virtual lists. `herdr-app check` never draws virtual rows, so
// check.cjs builds each kind here on inert elements.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { fileDetail, splitPath, statusColor, timeAgo } from "./model.js";

const ICONS = "mods/vsc-commits/icons";
export const ROW = { commit: 44, file: 22, note: 22, cap: 28 };
const FILE_INDENT = 42;

export const Icon = (name, size = 16) => svg(`${ICONS}/${name}.svg`).size(size).flex_none();

/** One row of the Commits list. ctx: { t, now }. Clicks go through the list's on_item_click: a handler set in a row renderer throws. */
export function listRow(row, ctx) {
  if (row.kind === "commit") return commitRow(row, ctx);
  if (row.kind === "file") return fileRow(row, ctx);
  if (row.kind === "cap") return capRow(row, ctx);
  return noteRow(row, ctx);
}

function commitRow({ commit, open }, { t, now }) {
  const meta = [commit.short, timeAgo(commit.at, now), commit.author].filter(Boolean).join(" · ");
  return h_flex()
    .h(ROW.commit)
    .w_full()
    .px(8)
    .gap(6)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .child(Icon(open ? "chevron-down" : "chevron-right", 12).text_color(t.dim))
    .child(Icon("git-commit").text_color(t.muted))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(div().w_full().truncate().text_size(13).text_color(t.foreground).child(commit.subject || "(no subject)"))
        .child(div().w_full().truncate().text_size(12).text_color(t.dim).child(meta)),
    );
}

function fileRow({ file }, { t }) {
  const { name } = splitPath(file.path);
  return h_flex()
    .h(ROW.file)
    .w_full()
    .pl(FILE_INDENT)
    .pr(10)
    .gap(6)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .child(div().flex_none().max_w(220).truncate().text_size(13).text_color(t.foreground).child(name))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(fileDetail(file)))
    .child(div().w(14).flex_none().text_right().text_size(12).text_color(t[statusColor(file.status)]).child(file.status));
}

function noteRow({ text }, { t }) {
  return h_flex()
    .h(ROW.note)
    .w_full()
    .pl(FILE_INDENT)
    .pr(10)
    .items_center()
    .child(div().truncate().text_size(12).text_color(t.dim).child(text));
}

function capRow({ text }, { t }) {
  return h_flex()
    .h(ROW.cap)
    .w_full()
    .justify_center()
    .items_center()
    .child(div().text_size(12).text_color(t.dim).child(text));
}

/** One line of a unified diff. ctx: { t, size (code px), height (row px) }. */
export function diffRow(row, { t, size, height }) {
  if (row.kind === "@")
    return div().h(height).w_full().px(12).flex().items_center().text_color(t.ansi4).opacity(0.85).child(row.text);
  const tint = { "+": t.ansi2, "-": t.ansi1 }[row.kind];
  const gutter = (value) =>
    div()
      .w(size * 3.5)
      .flex_none()
      .text_right()
      .text_color(t.dim)
      .child(value === undefined ? "" : String(value));
  return h_flex()
    .h(height)
    .w_full()
    .gap(8)
    .items_center()
    .when(Boolean(tint), (el) => el.bg(`${tint}26`))
    .child(gutter(row.old))
    .child(gutter(row.next))
    .child(div().w(size).flex_none().text_color(tint ?? t.dim).child(tint ? row.kind : ""))
    .child(div().flex_1().min_w(0).whitespace_nowrap().text_color(row.kind ? t.foreground : t.dim).child(row.text || " "));
}
