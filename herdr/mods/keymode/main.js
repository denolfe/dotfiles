// Modal key tables (tmux `switch-client -T` style). The keymode-<mode> launchers open this
// popup with props().mode; it catches the next key, runs its command, then closes unless the
// mode is sticky. keys.json binds single keystrokes only, so the second key is read here.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, theme, props, closeOverlay } from "herdr";

// Shift pressed on the way to "H" must not count as the key.
const MODIFIERS = new Set(["shift", "control", "ctrl", "alt", "cmd", "platform", "function", "fn", "super"]);

const MODES = {
  pane: {
    label: "PANE",
    color: "ansi4",
    isSticky: false,
    hint: "hjkl go · HJKL swap · n/r split · d split down · x close · f/z zoom · = equalize · c rename",
    bindings: {
      ...directions((direction) => ["pane.go", { direction }]),
      ...directions((direction) => ["pane.swap", { direction }], { isShifted: true }),
      n: ["pane.split", { direction: "right" }],
      r: ["pane.split", { direction: "right" }],
      d: ["pane.split", { direction: "down" }],
      x: ["pane.close", {}],
      f: ["pane.zoom", {}],
      z: ["pane.zoom", {}],
      // herdr-t3 only: t3-tabs reads the tab's split tree (equalize.js).
      "=": ["t3-tabs.equalize", {}],
      c: ["pane.rename", {}],
    },
  },
  tab: {
    label: "TAB",
    color: "ansi5",
    isSticky: false,
    hint: "n new · x close · r rename · h/l prev/next · H/L move · 1-9 select",
    bindings: {
      n: ["tab.new", {}],
      x: ["tab.close", {}],
      r: ["tab.rename", {}],
      h: ["tab.prev", {}],
      left: ["tab.prev", {}],
      l: ["tab.next", {}],
      right: ["tab.next", {}],
      H: ["tab.move", { by: -1 }],
      "shift-left": ["tab.move", { by: -1 }],
      L: ["tab.move", { by: 1 }],
      "shift-right": ["tab.move", { by: 1 }],
      ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [String(i), ["tab.select", { index: i }]])),
    },
  },
  resize: {
    label: "RESIZE",
    color: "ansi3",
    isSticky: true,
    hint: "hjkl resize · esc/enter/q done",
    bindings: directions((direction) => ["pane.resize", { direction }]),
  },
};

export default class KeyMode extends View {
  init(_props, cx) {
    this.mode = MODES[props()?.mode] ?? MODES.pane;
    this.handle = cx.focus_handle();
    // A popup cannot take the keyboard before its first frame.
    cx.timer.after(0, () => this.handle.focus());
  }

  render() {
    const t = theme();
    const accent = t[this.mode.color] ?? t.accent;
    return h_flex()
      .id("keymode")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        cx.stop_propagation();
        const key = chordKey(e);
        if (key !== null) this.handleKey(key);
      })
      .size_full()
      .justify_center()
      .child(
        h_flex()
          .h(32)
          .px(12)
          .gap(10)
          .items_center()
          .rounded(8)
          .border(1)
          .border_color(t.border)
          .bg(t.popover)
          .text_size(12)
          .child(div().w(4).h(16).rounded(2).bg(accent))
          .child(div().font_semibold().text_color(accent).child(this.mode.label))
          .child(div().text_color(t.dim).child(this.mode.hint)),
      );
  }

  // Any unbound key (enter and q included) leaves the mode, as in tmux.
  handleKey(key) {
    const binding = this.mode.bindings[key];
    if (!(this.mode.isSticky && binding)) closeOverlay(props().overlay);
    if (!binding) return;
    const [command, args] = binding;
    run(command, args);
  }
}

/** The typed character ("H", "1") unless ctrl/alt/cmd is held or nothing is typed ("left"); null for a lone modifier. */
function chordKey(e) {
  if (MODIFIERS.has(e.key)) return null;
  const m = e.modifiers ?? {};
  const isChord = m.control || m.alt || m.platform || m.function;
  return !isChord && e.key_char ? e.key_char : e.keystroke;
}

function directions(toBinding, { isShifted = false } = {}) {
  const letters = { h: "left", j: "down", k: "up", l: "right" };
  const arrows = ["left", "down", "up", "right"];
  const entries = [
    ...Object.entries(letters).map(([key, direction]) => [isShifted ? key.toUpperCase() : key, toBinding(direction)]),
    ...arrows.map((direction) => [isShifted ? `shift-${direction}` : direction, toBinding(direction)]),
  ];
  return Object.fromEntries(entries);
}
