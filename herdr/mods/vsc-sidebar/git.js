// Each space's checkout from git: repo (common dir), branch, ahead/behind, uncommitted count.
// Read on first sight, when the branch or an agent's status in it changes, else every FRESH ms.
// Adapted from better-sidebar/git/checkouts.js (orca port of JinJieBeWater/herdr-t3, Apache-2.0).
import { exec, machines } from "herdr";
import { parseStatus, repoName } from "./model.js";

const FRESH = 15_000, TIMEOUT = 8_000;
const placeKey = (on, cwd) => JSON.stringify([on ?? null, cwd]);

/** The first terminal defines a space's checkout, not whichever pane is focused. */
export function spaceFolder(space, paneList) {
  const tabIDs = new Set((space.tabs ?? []).map((tab) => tab.id));
  return paneList.find((pane) => tabIDs.has(pane.tab) && pane.cwd)?.cwd || space.folder;
}

/** Branch and counts, or null outside a repo. Throws when git couldn't be asked. */
async function readCheckout(cwd, on) {
  // Status must not touch the index or fsmonitor.
  const status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v2", "--branch"], { cwd, on, timeout: TIMEOUT });
  if (status.code !== 0) {
    if (/not a git repository/i.test(status.stderr)) return null;
    throw new Error("Cannot read status");
  }
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on, timeout: TIMEOUT });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on, timeout: TIMEOUT });
  if (top.code !== 0 || common.code !== 0) throw new Error("Cannot read repository metadata");
  const dir = common.stdout.trim();
  return {
    ...parseStatus(status.stdout),
    repo: JSON.stringify([on ?? null, dir]),
    name: repoName(dir),
    linked: dir !== `${top.stdout.trim()}/.git`,
  };
}

export function checkoutGit() {
  const places = new Map();
  let busy = false, closed = false;

  return {
    /** undefined: not read yet; null: not a repo. */
    get(on, cwd) {
      return places.get(placeKey(on, cwd))?.info;
    },
    /**
     * Reads what's due, one at a time. `hint` changes (a branch, an agent's status) force a read.
     * @param {{ on: string | null, cwd: string, hint: string }[]} wanted
     */
    tick(wanted, cx) {
      if (closed) return;
      const online = new Set(machines().filter((m) => m.layout === "ready").map((m) => m.name));
      const now = Date.now();
      const keys = new Set();
      for (const w of wanted) {
        if (!w.cwd || (w.on && !online.has(w.on))) continue;
        const key = placeKey(w.on, w.cwd);
        keys.add(key);
        const p = places.get(key) ?? places.set(key, { on: w.on, cwd: w.cwd, info: undefined, at: 0, hint: w.hint }).get(key);
        if (p.hint !== w.hint) { p.hint = w.hint; p.at = 0; }
      }
      for (const key of places.keys()) if (!keys.has(key)) places.delete(key);
      if (busy) return;
      const due = [...places.values()].filter((p) => now - p.at > FRESH);
      if (!due.length) return;
      busy = true;
      // The task's own cx: a redraw through the timer's cx does nothing once its callback returns.
      cx.spawn(async (cx) => {
        let changed = false;
        try {
          for (const p of due) {
            if (closed) return;
            p.at = Date.now();
            const info = await readCheckout(p.cwd, p.on).then((v) => v, () => p.info ?? null);
            if (JSON.stringify(info) === JSON.stringify(p.info)) continue;
            p.info = info;
            changed = true;
          }
        } finally {
          busy = false;
          if (changed && !closed) cx.notify();
        }
      });
    },
    close() { closed = true; places.clear(); },
  };
}
