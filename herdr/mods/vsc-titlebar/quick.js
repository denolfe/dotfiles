// The bottom panel: one quick shell for the whole window, kept by herdr-core, shown in a popup over
// the work column's bottom. Floating keeps the main terminal's size, so showing and hiding the panel
// never makes it redraw. A popup takes the keyboard as it opens and closes on a click outside it.
// Opening the panel moves the shell to the shown space's folder.
import { closeOverlay, exec, focused, home, layout, openOverlay, panes, run, setShared, shared, spaces, terminals } from "herdr";
import { bottomLayout, bottomRect, sameRect } from "./tree.js";
import { shellQuote } from "./shell.js";

const NAME = "vsc-quick";
const HEIGHT = 240;
/** `{ id, rect, address }` of the open panel; vsc-bottom clears it when its overlay goes. */
export const BOTTOM_KEY = "vsc.bottom";

// `memo.returnPane`: the pane focused before the panel opened, so closing it gives the keyboard back.
// `memo.viewport`: the window size from the last render (only render may read it).
export async function toggleBottom(memo) {
  if (openPanel()) return closeBottom(memo);
  const rect = bottomRect({ tree: layout(), viewport: memo.viewport, height: HEIGHT });
  if (!rect) return;

  memo.returnPane = focused()?.pane ?? null;
  const folder = shownFolder();
  const live = liveQuick();
  const address = live?.address ?? (await startQuick(folder));
  if (!address) return;
  if (live && folder && live.cwd !== folder && live.program?.shell) moveTo(address, folder);
  show(rect, address);
}

export function closeBottom(memo) {
  const open = openPanel();
  if (open) {
    setShared(BOTTOM_KEY, null);
    closeOverlay(open.id);
  }
  const pane = memo.returnPane;
  if (pane && panes().some((p) => p.pane === pane)) run("pane.focus", { pane });
  memo.returnPane = null;
}

// From render: a window resize or a side bar shown or hidden moves the panel with the work column.
export function followBottom(viewport) {
  const open = openPanel();
  if (!open) return;
  const rect = bottomRect({ tree: layout(), viewport, height: HEIGHT });
  if (!rect || sameRect(rect, open.rect)) return;
  const previous = open.id;
  show(rect, open.address);
  closeOverlay(previous);
}

function show(rect, address) {
  const id = openOverlay({
    kind: "popup",
    at: { x: rect.x, y: rect.y },
    width: rect.width,
    height: rect.height,
    layout: bottomLayout(address),
  });
  setShared(BOTTOM_KEY, { id, rect, address });
}

function openPanel() {
  const open = shared(BOTTOM_KEY);
  return open?.id ? open : null;
}

function liveQuick() {
  return terminals().find((t) => t.name === NAME && t.state === "live" && !String(t.address).includes("/")) ?? null;
}

// The focused terminal's folder in the shown space; a space on another machine has no local folder.
function shownFolder() {
  const space = spaces().find((s) => s.active);
  if (!space || space.machine) return null;
  const tabs = new Set(space.tabs.map((t) => t.id));
  const f = focused();
  if (f?.cwd && tabs.has(f.tab)) return f.cwd;
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd ?? space.folder ?? null;
}

async function startQuick(folder) {
  const args = ["run", "--bg", "--json", "--no-parent", "--keep", "--name", NAME, "--label", "vsc.quick=1", "--cwd", folder || home()];
  const r = await exec("hc", args, { timeout: 10000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  try {
    return JSON.parse(r.stdout).address ?? null;
  } catch {
    return null;
  }
}

// hc send waits for an unfinished draft at the prompt, so a half-typed command is not lost.
function moveTo(address, folder) {
  exec("hc", ["send", address, ` cd ${shellQuote(folder)}`], { timeout: 5000 }).catch(() => {});
}
