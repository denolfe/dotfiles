// The shown space's tabs at the top of the main card, as VS Code's editor tabs: the shown one
// joins the editor color with an accent line on top; drag to reorder, double-click to rename,
// middle-click or x to close, wheel to switch.
import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { openOverlay, panes, run, spaces, theme } from "herdr";
import { dropIndex, tabLabel } from "./model.js";

const MOD = "vsc-tabs";
// The main card's radius less its border: the first tab's corner sits inside it.
const CARD_INNER_RADIUS = 7;
// The accent curves wider than the card's corner, so no antialiased edge shows outside it.
const LINE_RADIUS = 10;

export default class Tabs extends View {
  init() {
    this.pressed = null;
    this.hot = null;
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const tabs = space?.tabs ?? [];
    return h_flex().id("tabs").size_full().min_w(0).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel((e) => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().overflow_x_scrollbar().children(tabs.map((c, i) => this.tab(t, tabs, c, i))))
      .child(div().id("tab-new").size(26).mx(4).flex_none().flex().items_center().justify_center().rounded(5)
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("New tab")
        .on_click(() => openOverlay({ mod: "my-new-menu", kind: "popup", width: 250, height: 543 }))
        .child(svg(`mods/${MOD}/icons/plus.svg`).size(14)));
  }

  tab(t, tabs, c, i) {
    const tabPanes = panes().filter((p) => p.tab === c.id);
    const program = tabPanes.find((p) => p.program?.agent)?.program ?? tabPanes[0]?.program;
    const showClose = c.active || this.hot === c.id;
    return h_flex().id(`tab-${c.id}`).h_full().pl(10).pr(6).gap(6).flex_none().items_center().text_size(12)
      .bg(c.active ? t.background : t.chrome).text_color(c.active ? t.foreground : t.muted)
      .border_r(1).border_color(t.border).relative()
      .when(i === 0, (el) => el.rounded_tl(CARD_INNER_RADIUS))
      .when(c.active, (el) => el.child(activeLine(t, i === 0)))
      .on_hover((on, cx) => { this.hot = on ? c.id : this.hot === c.id ? null : this.hot; cx.notify(); })
      .on_mouse_down("left", (e) => { this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
      .on_mouse_down("middle", () => run("tab.close", { id: c.id }))
      .on_mouse_up("left", () => {
        const from = this.pressed;
        this.pressed = null;
        const to = dropIndex(tabs, from, i);
        if (to) run("tab.move", { id: tabs[from].id, index: to });
        else run("tab.select", { id: c.id });
      })
      .when(Boolean(program?.icon), (el) => el.child(program.tint ? svg(program.icon).size(14).flex_none().text_color(t.muted) : image(program.icon).size(14).flex_none()))
      .child(div().max_w(180).truncate().child(c.zoomed ? `${tabLabel(c, tabPanes)} (zoomed)` : tabLabel(c, tabPanes)))
      .child(statusMark(t, c.status))
      .child(div().id(`close-${c.id}`).size(18).flex_none().flex().items_center().justify_center().rounded(4)
        .text_color(showClose ? t.muted : "#00000000").hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
        .child(svg(`mods/${MOD}/icons/x.svg`).size(12)));
  }
}

// Herdr's default marks: a spinner while working, a dot when done or blocked.
function statusMark(t, status) {
  if (status === "working") return svg(`mods/${MOD}/icons/spinner.svg`).size(12).flex_none().text_color(t.working).spin(900);
  if (status === "blocked" || status === "done") return div().size(6).flex_none().rounded_full().bg(t[status]);
  return div();
}

// The active tab's accent: a box's top border rather than a 1px bar, so on the first tab it bends
// with the card's corner instead of being cut by it.
function activeLine(t, isFirst) {
  return div().absolute().top_0().left_0().right_0().h(LINE_RADIUS + 1).border_t(1).border_color(t.accent)
    .when(isFirst, (el) => el.rounded_tl(LINE_RADIUS));
}
