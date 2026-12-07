// The layout's preferences are its options (layouts/herdr-t3.json `options`), set in Herdr's Settings › Look.
import { layoutOptions } from "herdr";

// afterAway: where putting away the agent in view lands, "home" or "next" (card). homeMod: the mod Home is, by its folder's name; null, a terminal.
export const t3Options = () => {
  const { after_away: afterAway = "home", home = "t3-home" } = layoutOptions();
  return { afterAway, homeMod: home === "terminal" ? null : home };
};
