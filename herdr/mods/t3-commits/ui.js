// The parts of better-changes' design kit (munza/herdr-mods, views/ui.js, Apache-2.0) this page draws with:
// the same tokens and components, with rows one line and shorter. A mod cannot import from another's folder.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, settings } from "herdr";

// Plain px: Herdr scales a mod's sizes by zoom itself.
export const TEXT = { badge: 10, caption: 11, small: 12, body: 13 };
export const RADIUS = { small: 4, control: 6, row: 7, panel: 10 };
// better-changes' rows are 28 high with two lines for a commit; here every row is one line.
export const SIZE = { header: 34, row: 24, group: 26, icon: 24 };
const ROW_PADDING = 8;
const ROW_GAP = 6;
const ICONS = "mods/t3-commits/icons";

export const codeFont = () => settings().font_family ?? settings().font ?? "JetBrains Mono";
export const codeSize = () => Number(settings().font_size) || 12;

export const Icon = (name, size = 14) => svg(`${ICONS}/${name}.svg`).size(size).flex_none();

// A sidebar panel's frame.
export function Panel({ id }) {
  const t = theme();
  return v_flex()
    .id(id)
    .size_full()
    .min_h(0)
    .overflow_hidden()
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(TEXT.body)
    .rounded(RADIUS.panel)
    .border_1()
    .border_color(t.border);
}

export function PanelHeader() {
  const t = theme();
  return h_flex()
    .h(SIZE.header)
    .flex_none()
    .px(8)
    .gap(6)
    .items_center()
    .border_b(1)
    .border_color(t.border);
}

export function Badge(text, color) {
  const t = theme();
  return div()
    .flex_none()
    .px(5)
    .rounded(RADIUS.small)
    .border_1()
    .border_color(t.border)
    .text_size(TEXT.badge)
    .text_color(color ?? t.muted)
    .child(String(text));
}

export function IconButton({ id, icon, label, onClick, disabled = false }) {
  const t = theme();
  return div()
    .id(id)
    .size(SIZE.icon)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(RADIUS.control)
    .text_color(disabled ? t.border : t.dim)
    .accessibility_label(label)
    .tooltip(label)
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        }),
    )
    .child(Icon(icon, 14));
}

// A section heading in a list, as in Herdr's agents list.
export function GroupHeader({ id, label, count, detail }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(SIZE.group)
    .flex_none()
    .px(ROW_PADDING)
    .gap(ROW_GAP)
    .items_center()
    .text_size(TEXT.caption)
    .text_color(t.muted)
    .child(div().flex_none().font_medium().child(label))
    .when(count !== undefined && count !== null, (el) => el.child(Badge(count)))
    .child(div().flex_1().min_w(0).truncate().text_right().text_color(t.dim).child(detail ?? ""));
}

// A one-line list row. Without `onClick` it carries no handler, so a virtual list can draw it.
export function Row({ id, selected = false, onClick = null }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(SIZE.row)
    .flex_none()
    .px(ROW_PADDING)
    .gap(ROW_GAP)
    .items_center()
    .rounded(RADIUS.row)
    .cursor_pointer()
    .when(selected, (el) => el.bg(t.selected))
    .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
    .when(Boolean(onClick), (el) => el.on_click((e, cx) => onClick(cx, e)));
}

export function DiffStat({ add, del }) {
  const t = theme();
  return h_flex()
    .flex_none()
    .gap(5)
    .text_size(TEXT.caption)
    .when(add > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${add}`)))
    .when(del > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${del}`)));
}

export function StatusLetter(status) {
  const t = theme();
  const color = status === "A" ? t.ansi2 : status === "D" || status === "U" ? t.ansi1 : t.blocked;
  return div().w(12).flex_none().text_center().text_size(TEXT.caption).text_color(color).child(status);
}

export function Message(text, error = false) {
  const t = theme();
  return div()
    .flex_none()
    .p(8)
    .text_size(TEXT.small)
    .whitespace_normal()
    .text_color(error ? t.ansi1 : t.dim)
    .child(text);
}
