// Row elements for the virtual lists. `herdr-app check` never draws virtual rows, so check.cjs
// builds each kind here on inert elements. Rows carry no handlers: Herdr throws on one set in a row renderer.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { syntaxColors } from "./syntax.js";
import { timeAgo } from "./model.js";
import { TEXT, Badge, Row } from "./ui.js";

// Refs shown as badges before the rest are counted as "+N".
const REF_BADGES = 2;

/** One commit on one line: subject, time right after it; refs, author, short hash at the right. ctx: { t, now, selected, mono }. */
export function commitRow(commit, { t, now, selected, mono }) {
  const refs = commit.refs.slice(0, REF_BADGES);
  const more = commit.refs.length - refs.length;
  const caption = () => div().flex_none().text_size(TEXT.caption).text_color(t.dim);
  return Row({ id: `commit-${commit.sha}`, selected })
    // The subject shrinks first, so its time stays beside it.
    .child(div().flex_shrink(1).min_w(0).truncate().child(commit.subject || "(no subject)"))
    .child(caption().child(timeAgo(commit.at, now)))
    .child(div().flex_1().min_w(0))
    .children(refs.map((ref) => Badge(ref)))
    .when(more > 0, (el) => el.child(Badge(`+${more}`)))
    .child(caption().max_w(110).truncate().child(commit.author))
    .child(caption().font_family(mono).child(commit.short));
}

/**
 * One line of a fenced block in a message. A diff fence colors whole lines; other code takes the lexer's runs.
 * ctx: { t, runs (or null), isDiff }.
 */
export function fenceLine(line, { t, runs, isDiff }) {
  const el = h_flex().whitespace_nowrap();
  if (isDiff) {
    const color = line.startsWith("@@") ? t.accent
      : line.startsWith("+") ? t.ansi2
      : line.startsWith("-") ? t.ansi1
      : t.foreground;
    return el.text_color(color).child(line || " ");
  }
  if (!runs) return el.text_color(t.foreground).child(line || " ");
  const colors = syntaxColors(t);
  return el.children(
    runs.map((run) => div().flex_none().whitespace_nowrap().text_color(colors[run.kind] ?? t.foreground).child(run.text || " ")),
  );
}

/** One line of a file's diff, as better-changes' inline rows. ctx: { t, size (code px), height (row px), runs }. */
export function diffRow(row, { t, size, height, runs }) {
  if (row.kind === "@")
    return div().h(height).px(12).w_full().flex().items_center().whitespace_nowrap().bg(t.raised).text_color(t.accent).child(row.text);
  const tint = { "+": t.ansi2, "-": t.ansi1 }[row.kind];
  const gutter = (value) =>
    div()
      .w(size * 3.5)
      .flex_none()
      .text_right()
      .text_color(t.dim)
      .child(value === undefined ? "" : String(value));
  const colors = syntaxColors(t);
  const code = runs
    ? h_flex().children(
        runs.map((run) =>
          div()
            .flex_none()
            .whitespace_nowrap()
            .text_color(colors[run.kind] ?? t.foreground)
            .child(run.text || " "),
        ),
      )
    : div().text_color(row.kind ? t.foreground : t.dim).child(row.text || " ");
  return h_flex()
    .h(height)
    .w_full()
    .gap(8)
    .items_center()
    .when(Boolean(tint), (el) => el.bg(`${tint}26`))
    .child(gutter(row.old))
    .child(gutter(row.next))
    .child(div().w(size).flex_none().text_color(tint ?? t.dim).child(tint ? row.kind : ""))
    .child(div().flex_1().min_w(0).whitespace_nowrap().child(code));
}
