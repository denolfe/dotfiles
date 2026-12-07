// Opens the keymode popup in pane mode. mod.open cannot pass props, so each mode has a launcher.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, openOverlay, props } from "herdr";

export default class PaneModeLauncher extends View {
  init() {
    if (checking()) return;
    closeOverlay(props().overlay);
    openOverlay({ mod: "keymode", props: { mode: "pane" }, kind: "popup", frame: "none", at: { x: 0, y: 40 }, width: 1, height: 40 });
  }

  render() {
    return div();
  }
}
