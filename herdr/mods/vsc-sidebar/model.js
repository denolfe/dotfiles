// The sidebar's pure logic: card titles, repo groups and their order, git status, short paths.
// No herdr imports, so check.cjs runs it in node.

const URGENCY = { blocked: 0, done: 1, working: 2, idle: 3 };
// Agents put their own spinner or mark first in the terminal title; the card draws Herdr's.
const LEADING_MARKS = /^[\s\p{So}\p{Sk}*·•]+/u;

/**
 * A card's first line: the most urgent agent's title with one mark per agent, else the branch, muted.
 * `since` is when the most urgent agent entered its status (epoch ms), for the time beside the marks.
 * @param {{ status: string, title: string, since?: number | null }[]} agents the space's agents, in order
 * @param {string | null} branch
 */
export function cardTitle(agents, branch) {
  const marks = agents.map((a) => a.status);
  const lead = [...agents].sort((a, b) => (URGENCY[a.status] ?? 9) - (URGENCY[b.status] ?? 9))[0];
  const since = lead?.since ?? null;
  const text = lead ? cleanTitle(lead.title) : "";
  if (text) return { text, muted: false, marks, since };
  return { text: branch ?? "", muted: true, marks, since };
}

/** Time in a status as Herdr's agent list writes it: <1m, 5m, 2h, 3d. */
export function age(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

export function cleanTitle(title) {
  return String(title ?? "").replace(LEADING_MARKS, "").trim();
}

/** A folder with the home folder as `~`. */
export function shortPath(folder, home) {
  if (!folder) return "";
  const path = folder.length > 1 ? folder.replace(/\/+$/, "") : folder;
  const root = home?.replace(/\/+$/, "");
  if (!root) return path;
  if (path === root) return "~";
  return path.startsWith(`${root}/`) ? `~${path.slice(root.length)}` : path;
}

/** A repo's name from its git common dir (`/code/app/.git` or a bare `/code/app.git`). */
export function repoName(commonDir) {
  const dir = commonDir.replace(/\/+$/, "");
  const base = (p) => p.split("/").pop();
  return dir.endsWith("/.git") ? base(dir.slice(0, -5)) : base(dir).replace(/\.git$/, "");
}

/** `git status --porcelain=v2 --branch` as the card's facts; dirty counts changed and untracked paths. */
export function parseStatus(stdout) {
  const facts = { branch: null, upstream: false, ahead: 0, behind: 0, dirty: 0 };
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    if (!line.startsWith("# ")) facts.dirty++;
    else if (line.startsWith("# branch.head ")) {
      const head = line.slice(14);
      facts.branch = head === "(detached)" ? null : head;
    } else if (line.startsWith("# branch.upstream ")) facts.upstream = true;
    else if (line.startsWith("# branch.ab ")) {
      const [ahead, behind] = line.slice(12).split(" ");
      facts.ahead = Math.abs(parseInt(ahead, 10)) || 0;
      facts.behind = Math.abs(parseInt(behind, 10)) || 0;
    }
  }
  return facts;
}

/** @typedef {{ repo: string, name: string, linked: boolean } | null | undefined} GitInfo null: not a repo; undefined: not read yet */

const groupKey = (space, info) => info?.repo ?? `space:${space.id}`;

/**
 * Group keys in the order first seen: new ones go last. Spaces not yet read wait; a gone
 * space's own key drops out, a repo's stays so it comes back in its place.
 * @param {string[]} order
 * @param {{ id: string }[]} spaces
 * @param {Record<string, GitInfo>} git by space id
 * @returns {string[]} `order` itself when nothing changed
 */
export function rememberOrder(order, spaces, git) {
  const present = new Set(spaces.map((s) => `space:${s.id}`));
  const kept = order.filter((k) => !k.startsWith("space:") || present.has(k));
  const seen = new Set(kept);
  for (const s of spaces) {
    if (git[s.id] === undefined) continue;
    const key = groupKey(s, git[s.id]);
    if (!seen.has(key)) { seen.add(key); kept.push(key); }
  }
  return kept.length === order.length && kept.every((k, i) => k === order[i]) ? order : kept;
}

/**
 * Spaces as repo groups: worktrees with their repo (one git common dir), the main checkout first.
 * A space outside a repo, or not read yet, is its own group.
 * @template {{ id: string, name: string, machine: string | null }} S
 * @param {{ spaces: S[], git: Record<string, GitInfo>, order: string[] }} p
 * @returns {{ key: string, name: string, repo: boolean, main: S | null, spaces: S[] }[]}
 */
export function groupSpaces({ spaces, git, order }) {
  const groups = new Map();
  for (const s of spaces) {
    const info = git[s.id];
    const key = groupKey(s, info);
    if (!groups.has(key)) {
      const name = info ? `${info.name}${s.machine ? ` (${s.machine})` : ""}` : s.name;
      groups.set(key, { key, name, repo: Boolean(info), main: null, spaces: [] });
    }
    const g = groups.get(key);
    if (info && !info.linked && !g.main) g.main = s;
    else g.spaces.push(s);
  }
  for (const g of groups.values()) if (g.main) g.spaces.unshift(g.main);
  const rank = (k) => { const i = order.indexOf(k); return i < 0 ? Infinity : i; };
  return [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key));
}
