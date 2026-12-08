// The window's title bar: room for the traffic lights, "<project> - <branch>" in the middle,
// and on the right the actions split button and the right panel toggle. Its copy is always
// shown, so it also takes the bottom panel key (cmd-j: `vsc-titlebar.bottom`).
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, focused, layout, nextCommand, panes, props, run, spaces, theme } from "herdr";
import { actionIcon, editorView, face, initEditor, initMenu, menuAt, menuView, openMenu, runAction } from "./actions.js";
import { closeBottom, followBottom, toggleBottom } from "./quick.js";
import { findNode } from "./tree.js";
import { projectName, titleText } from "./title.js";

const MOD = "vsc-titlebar";
const LIGHTS = 84;

export default class Titlebar extends View {
  init(_props, cx) {
    const view = props()?.view;
    if (view === "menu") return initMenu(this, cx);
    if (view === "edit") return initEditor(this);
    this.memo = { returnPane: null, viewport: null };
    this.projects = {};
    if (checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "bottom") await toggleBottom(this.memo);
      }
    });
  }

  // Popups outlive a layout switch; the panel belongs to this layout only.
  close() {
    if (this.memo && !props()?.view) closeBottom(this.memo);
  }

  render(cx) {
    const view = props()?.view;
    if (view === "menu") return menuView(this);
    if (view === "edit") return editorView(this);
    this.memo.viewport = globalThis.window?.viewport_size?.() ?? this.memo.viewport;
    followBottom(this.memo.viewport);
    const t = theme();
    const { cwd, branch, machine } = shownCheckout();
    const project = this.project(cwd, machine, cx);
    const stop = (_e, cx) => cx.stop_propagation();
    return div().id("titlebar").size_full().relative().bg(t.chrome).text_size(13).text_color(t.muted)
      .child(h_flex().absolute().inset_0().justify_center().items_center()
        .child(div().max_w(520).truncate().child(titleText(project, branch))))
      .child(h_flex().absolute().inset_0().pl(LIGHTS).pr(8).items_center().justify_end().gap(6)
        .child(splitButton(this, t, stop))
        .child(panelToggle(t, stop)));
  }

  // The repo name of a checkout folder, from git's common dir; asked once per folder.
  project(cwd, machine, cx) {
    if (!cwd) return null;
    const key = `${machine ?? ""}|${cwd}`;
    if (key in this.projects) return this.projects[key];
    this.projects[key] = projectName(null, cwd);
    cx.spawn(async (cx) => {
      const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on: machine ?? undefined }).catch(() => null);
      if (r?.code === 0) this.projects[key] = projectName(r.stdout.trim(), cwd);
      cx.notify();
    });
    return this.projects[key];
  }
}

// "[icon] Label | v": the face runs the last action (VS Code at first); the chevron opens the menu.
function splitButton(view, t, stop) {
  const a = face();
  return h_flex().id("split").h(24).flex_none().items_center().rounded(5).border(1).border_color(t.input).text_size(12).text_color(t.foreground)
    .on_mouse_down("left", stop)
    .child(h_flex().id("split-face").h_full().px(8).gap(6).items_center().rounded_l(5).hover((s) => s.bg(t.hover))
      .tooltip(a.label).on_click(() => runAction(a.id))
      .child(actionIcon(a.icon, 14, t)).child(div().max_w(120).truncate().child(a.short)))
    .child(div().w(1).h(14).flex_none().bg(t.input))
    .child(div().id("split-more").h_full().px(4).flex().items_center().rounded_r(5).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Actions")
      .on_mouse_down("left", (e, cx) => { view.press = e.position; stop(e, cx); })
      .on_click(() => openMenu(menuAt(view.press)))
      .child(svg(`mods/${MOD}/icons/chevron-down.svg`).size(14)));
}

function panelToggle(t, stop) {
  const panel = findNode(layout(), "panel");
  if (!panel) return div();
  const open = !panel.hidden;
  return div().id("panel-toggle").size(26).flex_none().flex().items_center().justify_center().rounded(5)
    .text_color(open ? t.foreground : t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip(open ? "Hide secondary side bar" : "Show secondary side bar")
    .on_mouse_down("left", stop).on_click(() => run("layout.toggle", { id: "panel" }))
    .child(svg(`mods/${MOD}/icons/${open ? "panel-right-on" : "panel-right"}.svg`).size(16));
}

// The focused terminal's folder and branch in the shown space, else its first terminal's.
function shownCheckout() {
  const space = spaces().find((s) => s.active);
  if (!space) return {};
  const tabs = new Set(space.tabs.map((x) => x.id));
  const f = focused();
  const pane = panes().find((p) => p.pane === f?.pane && tabs.has(p.tab) && p.cwd) ?? panes().find((p) => tabs.has(p.tab) && p.cwd);
  return { cwd: pane?.cwd ?? space.folder, branch: pane?.branch ?? space.branch, machine: space.machine };
}
