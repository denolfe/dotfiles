// VS Code-style left sidebar for the `vsc` layout. This mod also draws the hover card,
// opened as a window overlay with props { view: "card" }.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Sidebar } from "./sidebar.js";
import { HoverCard } from "./card.js";

export default class VscSidebar extends View {
  init(given, cx) {
    this.part = props()?.view === "card" ? new HoverCard() : new Sidebar();
    this.part.init(given, cx);
  }

  render() {
    return this.part.render();
  }

  async close() {
    this.part.close?.();
  }
}
