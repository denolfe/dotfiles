// A thing's details as T3's thread card, with its timing: for Inbox rows and tabs.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { POINTER_WATCH, pointerAt, pointerGone, pointerMoved } from "./tip.js";
import { alpha } from "./color.js";

// As T3's tooltip group: while a card is up, or was a moment ago, the next opens at once.
export const detailsLive = (view) => Boolean(view.details) || Date.now() - (view.detailsClosed ?? 0) < 400;

function fadeOut(view, key, cx) {
  view.detailsFade?.cancel();
  view.detailsOut = key;
  view.detailsFade = cx.timer.after(150, (cx) => {
    view.detailsOut = null;
    cx.notify();
  });
}

// A row's box, from its on_mouse_move, for the watch below.
export const detailsAt = (view, key, e) => { pointerMoved(e.position); view.detailsBox = { key, box: e.bounds }; };
// The card's own box: over it, the card stays up, so what's on it can be clicked.
const detailsCardAt = (view, key, e) => { pointerMoved(e.position); view.detailsCardBox = { key, box: e.bounds }; };
// Off both row and card this long (ms) before the card goes: the pointer crossing the gap between them.
const LEAVE_GRACE = 250;

/** The row's hover ended: a card already up waits for the watch, which knows if the pointer went over to it. */
export function detailsLeft(view, key, cx) {
  if (view.details !== key) detailsFor(view, null, cx);
}

// What a row's hover shows goes with the pointer, even when its leave never comes: see pointerGone.
export function detailsWatch(view, key, cx) {
  view.detailsWatch?.cancel();
  const stop = () => { view.detailsWatch.cancel(); view.detailsWatch = null; };
  // What slid under a still pointer has no box until a move: see pointerGone.
  const from = pointerAt();
  view.detailsWatch = cx.timer.every(POINTER_WATCH, (cx) => {
    if (![view.hovered, view.overTab, view.details].includes(key) && !view.detailsWait) return stop();
    if (!pointerGone(view.detailsBox?.key === key ? view.detailsBox.box : null, from)) { view.detailsGoneAt = null; return; }
    if (view.details === key) {
      const card = view.detailsCardBox?.key === key ? view.detailsCardBox.box : null;
      if (card && !pointerGone(card, null, false)) { view.detailsGoneAt = null; return; }
      const now = Date.now();
      view.detailsGoneAt ??= now;
      if (now - view.detailsGoneAt < LEAVE_GRACE) return;
    }
    view.detailsGoneAt = null;
    stop();
    if (view.hovered === key) view.hovered = null;
    if (view.overTab === key) view.overTab = null;
    view.hot = null; // A control in the row can't still be lit: a lit one hides the card and takes the row's clicks.
    detailsFor(view, null, cx);
    cx.notify();
  });
}

// The first card waits, then fades in. What opens at once does so unfaded, and what it replaces goes with no fade:
// T3's tooltip group (data-instant) switches cards in one frame, where two cards crossing would flicker.
// A transition adopts the first value it sees, so a card draws clear for a frame or two before its target changes.
export function detailsFor(view, key, cx) {
  if (!key) view.detailsHold = null;
  view.detailsWait?.cancel();
  view.detailsWait = null;
  if (key) detailsWatch(view, key, cx);
  // Already closed by a press, the pointer's leaving mustn't stop the card's fade, or it stays up unseen.
  if (!key && !view.details) return;
  if (!key) {
    view.detailsClosed = Date.now();
    fadeOut(view, view.details, cx);
    view.details = null;
    return;
  }
  const live = detailsLive(view);
  if (live || view.detailsOut === key) {
    view.detailsFade?.cancel();
    view.detailsOut = null;
  }
  if (live) {
    view.details = key;
    view.detailsIn = true;
    return;
  }
  view.detailsWait = cx.timer.after(150, (cx) => {
    view.details = key;
    view.detailsIn = false;
    cx.notify();
    view.detailsWait = cx.timer.after(34, (cx) => {
      view.detailsWait = null;
      view.detailsIn = true;
      cx.notify();
    });
  });
}

export const detailsLine = (t, mark, text) => h_flex().gap(8).min_w(0).items_center().child(mark).child(div().min_w(0).truncate().text_color(alpha(t.foreground, "bf")).child(text));

// The title, then its lines. The caller hangs it from a Popup and gives it its gap from what it describes.
// `wrap`: the title runs on over lines, for one the row it describes can't show whole (a commit's subject). `hide`: fades out and stays up, to come back.
// `from`: where it slides from, toward the row: T3's scales, which Herdr can't.
const detailsFade = /** @type {const} */ ({ duration: 150, easing: "ease-out" });
export function detailsCard(view, t, key, title, lines, { wrap, hide, from = -4 } = /** @type {{ wrap?: any, hide?: any, from?: number }} */ ({})) {
  const shown = view.details === key && view.detailsIn && !hide;
  return v_flex().id(`details-card-${key}`).max_w(320).p(12).gap(8).rounded(6).border(1).border_color(t.border)
    // Solid: T3's glass blurs what's behind it, which a mod can't, and a terminal's text would show through.
    .bg(t.chrome).shadow_xl().text_size(12).line_height("16px").opacity(shown ? 1 : 0).left(shown ? 0 : from).transition("opacity", detailsFade).transition("left", detailsFade)
    .when(shown, (el) => el.on_mouse_move((e) => detailsCardAt(view, key, e)))
    .child(div().min_w(0).when(!wrap, el => el.truncate()).line_height(1.25).font_medium().text_color(t.foreground).child(title))
    .child(v_flex().pl(2).gap(6).children(lines.filter(Boolean)));
}
