// Shared drawing: icons, Herdr's agent status marks, ahead/behind, CI and PR marks.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { prKind } from "./ci-model.js";
import { ciLook } from "./ci.js";

export const TEXT = { title: 12, small: 11, section: 11, time: 11 };
/** Which row and card the pointer is on: the sidebar and its hover card are separate copies. */
export const HOVER_KEY = "vsc-sidebar.hover";

/** An icon from this mod's icons/ folder, tinted with the text color. */
export const icon = (name, size) => svg(`mods/vsc-sidebar/icons/${name}.svg`).size(size).flex_none();

/** Herdr's default status marks (sheet-side agents.js `mark`): spinner, "Needs you" pill, filled dot, ring. */
export function agentMark(t, status, compact = false) {
  if (status === "blocked") return h_flex().h(18).px(compact ? 4 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(compact ? "!" : "Needs you");
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") return slot.child(icon("spinner", 12).text_color(t.working).spin(900));
  const dot = div().size(7).rounded_full();
  if (status === "idle") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return status === "done" ? slot.child(dot.bg(t.done)) : slot;
}

/** Green ↑N ahead, muted red ↓N behind the upstream; nothing at 0. */
export function drift(t, ahead, behind) {
  return [
    ahead > 0 && div().flex_none().text_color(t.ansi2).child(`↑${ahead}`),
    behind > 0 && div().flex_none().text_color(t.ansi1 + "b3").child(`↓${behind}`),
  ].filter(Boolean);
}

/** GitHub's CI mark for a state, in its color. */
export function ciIcon(t, state, size = 14) {
  const [name, color] = ciLook(state, t);
  return icon(name, size).text_color(color);
}

/** GitHub's PR icon and color: green open, gray draft, purple merged, red closed. */
export function prLook(pr, t) {
  return {
    open: ["git-pull-request", t.ansi2, "Open"],
    draft: ["git-pull-request-draft", t.muted, "Draft"],
    merged: ["git-merge", t.ansi5, "Merged"],
    closed: ["git-pull-request-closed", t.ansi1, "Closed"],
  }[prKind(pr)];
}

export const stop = (_e, cx) => cx.stop_propagation();
