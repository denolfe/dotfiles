// Adapted from orca-actions (itself t3-actions from JinJieBeWater/herdr-t3, https://github.com/JinJieBeWater/herdr-t3), Apache-2.0; modified here.
// The split button's actions: running one, the dropdown menu, and the script editor dialog.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { closeOverlay, exec, focused, home, openOverlay, panes, props, run, setShared, settings, shared, spaces, theme } from "herdr";
import { BUILTINS, faceOf, scriptIcon, SCRIPT_ICONS } from "./model.js";

const MOD = "vsc-titlebar";
const LAST = "vsc.lastAction";
// Orca's key: user scripts are the same list in both layouts.
const SCRIPTS = "orca-actions";
const PLACES = [["tab", "Tab"], ["right", "Right"], ["down", "Down"]];

export const scripts = () => shared(SCRIPTS)?.list ?? [];
export const face = () => faceOf(shared(LAST), scripts());

export function actionIcon(name, size, t) {
  if (name === "vscode") return image(`mods/${MOD}/icons/vscode.svg`).size(size).flex_none();
  return svg(`mods/${MOD}/icons/${name}.svg`).size(size).flex_none().text_color(t.muted);
}

export function runAction(id) {
  setShared(LAST, id);
  const folder = actionFolder();
  if (id === "vscode") return run("mod.open", { name: "open-vscode" });
  if (id === "finder") return folder && exec("open", [folder]);
  if (id === "copy") return folder && exec("sh", ["-c", 'printf %s "$1" | pbcopy', "sh", folder]);
  if (id === "pr") return openPr(folder);
  const script = scripts().find((s) => `script:${s.id}` === id);
  if (script) runScript(script, folder);
}

export function openMenu(at) {
  const rows = BUILTINS.length + scripts().length + 1;
  openOverlay({ mod: MOD, kind: "popup", at, width: 280, height: Math.min(460, 22 + rows * 30), props: { view: "menu" } });
}

// The menu takes the keyboard, as the shipped menu does.
export function initMenu(view, cx) {
  view.at = 0;
  view.keys = cx.focus_handle();
  view.keys.focus();
}

export function menuView(view) {
  const t = theme(), list = scripts(), done = () => closeOverlay(props().overlay);
  const picks = [...BUILTINS.map((a) => a.id), ...list.map((s) => `script:${s.id}`), "add"];
  const pick = (i) => {
    done();
    if (picks[i] === "add") editor(null);
    else runAction(picks[i]);
  };
  const row = (i, icon, label) => h_flex().id(`row-${picks[i]}`).h(28).px(8).gap(8).rounded(4).items_center().flex_none()
    .text_color(t.foreground).when(view.at === i, (el) => el.bg(t.selected))
    .on_hover((on, cx) => { if (on && view.at !== i) { view.at = i; cx.notify(); } })
    .on_click(() => pick(i))
    .child(icon).child(div().flex_1().min_w(0).truncate().child(label));
  const edit = (s) => div().id(`edit-${s.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim)
    .hover((st) => st.bg(t.raised).text_color(t.foreground)).tooltip(`Edit ${s.name}`)
    .on_click((_e, cx) => { cx.stop_propagation(); done(); editor(s.id); })
    .child(svg(`mods/${MOD}/icons/gear.svg`).size(13));
  const divider = () => div().h(1).mx(4).my(3).flex_none().bg(t.border);
  return v_flex().id("actions-menu").size_full().min_h(0).p(4).bg(t.popover).text_size(13)
    .track_focus(view.keys).on_key_down((e, cx) => {
      if (e.key === "down") view.at = (view.at + 1) % picks.length;
      else if (e.key === "up") view.at = (view.at + picks.length - 1) % picks.length;
      else if (e.key === "enter") pick(view.at);
      else if (e.key === "escape") done();
      else return;
      cx.stop_propagation();
      cx.notify();
    })
    .children(BUILTINS.map((a, i) => row(i, actionIcon(a.icon, 14, t), a.label)))
    .when(list.length > 0, (el) => el.child(divider()))
    .child(v_flex().id("scripts").flex_shrink(1).min_h(0).overflow_y_scroll().children(list.map((s, j) => {
      const i = BUILTINS.length + j;
      return row(i, actionIcon(`action-${scriptIcon(s.icon)}`, 14, t), s.name).child(edit(s));
    })))
    .child(divider())
    .child(row(picks.length - 1, actionIcon("plus", 14, t), "Add action"));
}

export function initEditor(view) {
  const a = scripts().find((x) => x.id === props().id);
  view.action = a;
  view.icon = a?.icon ?? "play";
  view.place = a?.place ?? "tab";
  view.inputs = [["name", "Dev"], ["command", "pnpm dev"], ["cwd", "Focused terminal's folder"]].map(([k, placeholder]) => {
    const input = InputState.new({ placeholder, value: a?.[k] ?? "" });
    input.on("change", (_e, cx) => cx.notify());
    input.on("submit", () => saveEditor(view));
    return [k, input];
  });
  view.inputs[0][1].focus();
}

export function editorView(view) {
  const t = theme(), done = () => closeOverlay(props().overlay);
  const [name, command] = view.inputs.map(([, input]) => input.value().trim());
  const ok = Boolean(name && command);
  const label = (text) => div().text_size(12).text_color(t.muted).child(text);
  const field = ([k, input]) => v_flex().gap(6).child(label({ name: "Name", command: "Command", cwd: "Folder (optional)" }[k]))
    .child(h_flex().h(28).px(8).rounded(4).border(1).border_color(t.input).bg(t.background).items_center()
      .child(Input.new(input).flex_1().h_full().text_size(13).text_color(t.foreground)));
  const choice = (id, on, choose, child) => h_flex().id(id).h(26).px(8).gap(6).rounded(4).items_center().justify_center()
    .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => { choose(); cx.notify(); }).child(child);
  const button = (id, text, primary, act) => h_flex().id(id).h(26).px(12).items_center().rounded(4).text_size(12)
    .bg(primary && ok ? t.solid : t.raised).text_color(primary && ok ? t.solid_foreground : primary ? t.dim : t.foreground)
    .hover((s) => s.opacity(0.88)).on_click(act).child(text);
  return v_flex().id("action-editor").size_full().p(16).gap(12).bg(t.popover).text_size(13)
    .child(div().text_size(14).font_semibold().text_color(t.foreground).child(view.action ? "Edit action" : "Add action"))
    .children(view.inputs.map(field))
    .child(h_flex().gap(16)
      .child(v_flex().gap(6).child(label("Icon")).child(h_flex().gap(4).children(SCRIPT_ICONS.map((i) =>
        choice(`icon-${i}`, view.icon === i, () => { view.icon = i; }, actionIcon(`action-${i}`, 14, t)).w(28).px(0)))))
      .child(v_flex().gap(6).child(label("Run in")).child(h_flex().gap(4).children(PLACES.map(([p, text]) =>
        choice(`place-${p}`, view.place === p, () => { view.place = p; }, text).text_size(12))))))
    .child(h_flex().mt_auto().gap(8).items_center()
      .when(Boolean(view.action), (el) => el.child(h_flex().id("action-delete").h(26).px(8).items_center().rounded(4).text_size(12).text_color(t.blocked)
        .hover((s) => s.bg(t.hover)).on_click(() => { deleteScript(view.action.id); done(); }).child("Delete")))
      .child(div().flex_1())
      .child(button("action-cancel", "Cancel", false, done))
      .child(button("action-save", "Save", true, () => saveEditor(view))));
}

function editor(id) {
  openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 400, props: { view: "edit", id } });
}

function saveEditor(view) {
  const v = Object.fromEntries(view.inputs.map(([k, input]) => [k, input.value().trim()]));
  if (!v.name || !v.command) return;
  const s = shared(SCRIPTS) ?? { list: [] }, id = view.action?.id ?? Date.now().toString(36);
  const next = { id, name: v.name, command: v.command, icon: view.icon, place: view.place, ...(v.cwd ? { cwd: v.cwd } : {}) };
  setShared(SCRIPTS, { ...s, list: view.action ? s.list.map((x) => (x.id === id ? next : x)) : [...s.list, next] });
  closeOverlay(props().overlay);
}

function deleteScript(id) {
  const s = shared(SCRIPTS) ?? { list: [] };
  setShared(SCRIPTS, { ...s, list: s.list.filter((x) => x.id !== id) });
  if (shared(LAST) === `script:${id}`) setShared(LAST, "vscode");
}

// A mod pane has no folder: use a terminal's in the same tab, else the space's.
function actionFolder() {
  const f = focused();
  return f?.cwd || panes().find((p) => p.tab === f?.tab && p.cwd)?.cwd || spaces().find((s) => s.active)?.folder || null;
}

function runScript(script, folder) {
  const cwd = script.cwd?.startsWith("~") ? home() + script.cwd.slice(1) : script.cwd || folder;
  run("terminal.open", { argv: ["sh", "-c", script.command], name: script.name, place: script.place ?? "tab", ...(cwd ? { folder: cwd } : {}) });
}

// The sidebar's CI data has the PR URL when it has asked; else gh finds the branch's PR itself.
function openPr(folder) {
  const space = spaces().find((s) => s.active);
  const url = shared("vsc.ci")?.[space?.id]?.pr?.url;
  if (url?.startsWith("https://")) return exec("open", [url]);
  if (folder) exec("gh", ["pr", "view", "--web"], { cwd: folder, on: space?.machine ?? undefined }).catch(() => {});
}

export const menuAt = (press) => press && { x: press.x - 220 * (settings().zoom ?? 1), y: 38 * (settings().zoom ?? 1) };
