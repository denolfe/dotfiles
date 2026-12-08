// The status bar's facts, from what git and the sidebar already said.

// `git rev-list --left-right --count @{upstream}...HEAD` prints "<behind>\t<ahead>".
export function parseDrift(stdout) {
  const [behind, ahead] = String(stdout ?? "").trim().split(/\s+/).map(Number);
  if (!Number.isFinite(behind) || !Number.isFinite(ahead)) return null;
  return { ahead, behind };
}

export function agentCounts(agents) {
  const counts = { working: 0, blocked: 0 };
  for (const a of agents) if (a.status in counts) counts[a.status] += 1;
  return counts;
}

// The sidebar's CI entry for a space (`vsc.ci`), or null before it has asked.
export function ciFor(ci, spaceId) {
  const entry = ci?.[spaceId];
  return entry && typeof entry === "object" ? entry : null;
}

export function prIcon(pr) {
  if (pr.state === "MERGED") return { icon: "git-merge", color: "ansi5" };
  if (pr.state === "CLOSED") return { icon: "git-pull-request-closed", color: "ansi1" };
  if (pr.isDraft) return { icon: "git-pull-request-draft", color: "dim" };
  return { icon: "git-pull-request", color: "ansi2" };
}

export function ciIcon(state) {
  if (state === "failed") return { icon: "x", color: "ansi1" };
  if (state === "running") return { icon: "dot-fill", color: "ansi3" };
  if (state === "passed") return { icon: "check", color: "ansi2" };
  return null;
}
