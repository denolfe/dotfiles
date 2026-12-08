// The right panel's head: one icon per view in the `panel-body` stack, as VS Code's secondary
// side bar. A view is any block in that stack; its `props.icon` and `props.title` say how it shows.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run, theme } from "herdr";
import { findNode, slotsOf } from "./slots.js";

const STACK = "panel-body";
const FALLBACK_ICON = "mods/vsc-panel/icons/folder-tree.svg";

export default class PanelHead extends View {
  render() {
    const t = theme();
    const slots = slotsOf(findNode(layout(), STACK), FALLBACK_ICON);
    const active = slots.find((s) => s.active);
    return h_flex().size_full().px(8).gap(2).items_center().bg(t.chrome)
      .children(slots.map((s) => iconButton(t, s)))
      .child(div().flex_1())
      .when(Boolean(active), (el) => el.child(div().pr(4).text_size(10.5).text_color(t.dim).child(active.title.toUpperCase())));
  }
}

function iconButton(t, slot) {
  return div().id(`view-${slot.id}`).size(26).flex_none().flex().items_center().justify_center().rounded(5)
    .when(slot.active, (el) => el.bg(t.selected))
    .text_color(slot.active ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground).bg(t.hover))
    .tooltip(slot.title)
    .on_click(() => run("layout.select", { stack: STACK, child: slot.id }))
    .child(svg(slot.icon).size(14));
}
