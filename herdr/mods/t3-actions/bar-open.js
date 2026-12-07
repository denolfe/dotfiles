// The bar's Open control, as T3 Code's header: "[editor] Open | ⌄". Its main half opens the tab's folder in the editor Open in
// last picked (shared with Files and Details); its ⌄ is Details (cmd-shift-b).
import { checking, notify, shared, spaces, window } from "herdr";
import { split } from "./button.js";
import { stop } from "./focus.js";
import { KEY } from "./store.js";
import { tip, glow } from "./tip.js";
import { opener } from "./trigger.js";
import { installedTargets, knownTargets, targetIcon } from "./open-in.js";
import { toggleDetails, openedDetails, splitHot, DETAILS_CLOSED, CHEVRON } from "./details-popup.js";
import { workFolder } from "./terminal-context.js";
import { openDirectory } from "./workspace-details.js";
import { lit } from "./actions.js";

/** The bar's copy: redrawn once the editor probe has found what's installed, so its icon is the picked editor's. */
export function initBarOpen(cx) {
  if (checking() || window()?.platform !== "macos") return;
  cx.spawn(async (cx) => { await installedTargets(); cx.notify(); });
}

export function barOpen(view, t, stopPress) {
  const s = barSource(), target = barTarget(), compact = shared(KEY.compact), detailsOn = Boolean(openedDetails());
  const available = Boolean(s?.folder) && !s?.machine && window()?.platform === "macos";
  const reason = s?.machine ? "Local applications cannot open a remote directory" : !s?.folder ? "No working directory" : "Open in is only available on macOS";
  return split(t, { id: "open", mainId: "open-run", moreId: "details-toggle", chevron: CHEVRON, size: "xs", surface: "chrome", wide: !compact,
    hot: splitHot(view, "open-run", "details-toggle"), on: detailsOn, locked: !available, label: `Open in ${target}`, moreLabel: "Details" },
    main => tip(view, t, "open-run", available ? `Open in ${target}` : reason, stop(view, t, "open-run", main.text_color(lit(view, "open-run")).on_hover(glow(view, "open-run"))
      // Read again on the click: the tab's terminal may have moved to another folder since this drew.
      .when(available, el => el.on_click(() => openDirectory(target, barSource()).catch(e => notify({ title: "Couldn't open directory", body: String(e), level: "error" }))))
      .child(targetIcon("mods/t3-actions", target, t, 14)).when(!compact, el => el.child("Open")), 8), { below: true }),
    more => tip(view, t, "details-toggle", "Details", stop(view, t, "details-toggle", opener(view, { id: "details-toggle", closed: DETAILS_CLOSED, onOpen: (b) => toggleDetails(b) })(
      more.on_hover(glow(view, "details-toggle"))), 8), { action: "t3-tabs.details", below: true, off: detailsOn }))
    .text_size(12).text_color(t.dim).on_mouse_down("left", stopPress);
}

// The active tab, as Details takes it (details-popup.js toggleDetails).
function barSource() {
  const sp = spaces().find(s => s.active), tab = sp?.tabs.find(t => t.active)?.id;
  return sp ? { space: sp.id, tab, machine: sp.machine, folder: workFolder(sp.id, tab) } : null;
}

// The editor Open in last picked, while the probe still finds it installed; else Finder.
function barTarget() {
  const kept = shared(KEY.openTarget);
  return typeof kept === "string" && knownTargets()?.includes(kept) ? kept : "Finder";
}
