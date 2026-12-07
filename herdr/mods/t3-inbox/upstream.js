import { checking, exec, machines } from "herdr";

// Local git only (no fetch), so a short freshness is cheap; a commit shows within one refresh of the next redraw.
const FRESH = 10_000, TIMEOUT = 4_000;
const placeKey = (on, cwd, branch) => JSON.stringify([on, cwd, branch]);

// Memory only: each card's checkout against its upstream as { ahead, behind }, null without one.
// Behind counts the upstream as last fetched. Same frame/flush shape as worktree.js: cards ask while drawing,
// flush probes what's due, one lane per machine.
export function inboxUpstream() {
  const places = new Map(), lanes = new Set();
  let wanted = new Set(), timer = null, closed = false;
  const due = (p) => wanted.has(p.key) && p.until <= Date.now();

  async function probe({ on, cwd }) {
    const result = await exec("git", ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"], { cwd, on, timeout: TIMEOUT });
    if (result.code !== 0) return null;
    const [behind, ahead] = result.stdout.trim().split(/\s+/).map((n) => Number.parseInt(n, 10));
    return Number.isFinite(behind) && Number.isFinite(ahead) ? { ahead, behind } : null;
  }

  const same = (x, y) => x?.ahead === y?.ahead && x?.behind === y?.behind;

  function drain(cx) {
    timer = null;
    const next = new Set([...places.values()].filter(due).map((p) => p.on));
    for (const on of next) {
      if (lanes.has(on)) continue;
      lanes.add(on);
      cx.spawn(async () => {
        try {
          for (let p; !closed && (p = [...places.values()].find((p) => p.on === on && due(p)));) {
            p.pending = true;
            const counts = await probe(p).catch(() => null);
            p.pending = false;
            if (places.get(p.key) !== p || !wanted.has(p.key)) continue;
            p.until = Date.now() + FRESH;
            if (same(p.counts, counts)) continue;
            p.counts = counts;
            cx.notify();
          }
        } finally { lanes.delete(on); }
      });
    }
  }

  return {
    frame() {
      const requests = new Map();
      let online;
      const ready = (on) => !on || (online ??= new Set(machines().filter((m) => m.layout === "ready").map((m) => m.name))).has(on);
      return {
        get({ machine: on, cwd, branch }, need = true) {
          if (!branch || !cwd || closed || checking() || !ready(on)) return null;
          const key = placeKey(on, cwd, branch);
          if (need) requests.set(key, { on, cwd });
          return places.get(key)?.counts ?? null;
        },
        flush(cx) {
          if (closed || checking()) return;
          wanted = new Set(requests.keys());
          const now = Date.now();
          for (const [key, p] of places) if (!ready(p.on) || (!wanted.has(key) && (p.pending || p.until <= now))) places.delete(key);
          for (const [key, at] of requests) if (!places.has(key)) places.set(key, { key, ...at, until: 0, pending: false, counts: null });
          if (!timer && [...places.values()].some((p) => !lanes.has(p.on) && due(p))) timer = cx.timer.after(0, drain);
        },
      };
    },
    close() { closed = true; timer?.cancel(); places.clear(); wanted.clear(); },
  };
}
