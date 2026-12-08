// The bottom panel's head, as VS Code's panel: a TERMINAL tab and a close button, at the top of the
// popup vsc-titlebar opens.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, run, setShared, shared, theme } from "herdr";

/** vsc-titlebar's record of the open panel: `{ id, rect, address }`. */
const BOTTOM_KEY = "vsc.bottom";

export default class BottomHead extends View {
  init() {
    this.overlay = props()?.overlay ?? null;
  }

  // The popup goes on close, a click outside it, `exit` in the shell and a layout switch; only this copy sees all four.
  close() {
    if (this.overlay && shared(BOTTOM_KEY)?.id === this.overlay) setShared(BOTTOM_KEY, null);
  }

  render() {
    const t = theme();
    return h_flex().id("bottom-head").size_full().pl(10).pr(6).gap(4).items_center().bg(t.background)
      .border_b(1).border_color(t.border)
      .child(tab(t, "Terminal"))
      .child(div().flex_1())
      .child(div().id("bottom-close").size(24).flex_none().flex().items_center().justify_center().rounded(5)
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Close panel")
        .on_click(() => run("vsc-titlebar.bottom"))
        .child(svg("mods/vsc-bottom/icons/x.svg").size(14)));
  }
}

// Uppercase label with an accent line under it (panelTitle.activeBorder).
function tab(t, title) {
  return div().h_full().px(6).flex().flex_col().justify_center().flex_none()
    .child(div().py(4).text_size(11).font_semibold().text_color(t.foreground)
      .border_b(1).border_color(t.accent)
      .child(title.toUpperCase()));
}
