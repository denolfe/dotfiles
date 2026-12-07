// An agent's status mark, one shape wherever it's drawn: working is a softly pulsing dot, blocked and failed share the
// rounded `!` (failed in ansi1, T3's destructive), done is a bare dot. Anything else has none: each place says idle its own way.
import { div } from "gpui-kit";
import { alpha } from "./color.js";

export const STATUS_WORD = { working: "Working", blocked: "Needs you", error: "Failed", done: "Done", idle: "Idle" };

// How long it's been working, as T3's Working pill, the sub-agent menus too: 9s, 4m, 1h 5m.
export function took(ms, now) {
  const s = Math.max(0, Math.floor((now - ms) / 1000)), m = Math.floor(s / 60);
  return s < 60 ? `${s}s` : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

// A fade only: native motion runs at about 30 fps, which shows as steps in anything that turns or moves.
const WORKING_PULSE = { from: 0.3, to: 1, period: 2600 };

// `mod`: the caller's folder (`mods/t3-pane`); unused, kept so every caller's signature stays upstream's.
export function statusMark(mod, t, st, size = 12) {
  if (st === "working") return div().size(size).flex_none().flex().items_center().justify_center()
    .child(div().size(Math.round(size / 2)).rounded_full().bg(t.working).loop("opacity", WORKING_PULSE));
  if (st === "blocked" || st === "error") {
    const c = st === "error" ? t.ansi1 : t.blocked;
    return div().size(size).flex_none().rounded(4).bg(alpha(c, "26")).text_size(size < 14 ? 10 : 11).font_bold().text_color(c)
      .flex().items_center().justify_center().child("!");
  }
  return st === "done" ? div().size(6).flex_none().rounded_full().bg(t.done) : null;
}
