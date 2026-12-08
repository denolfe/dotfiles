// The status bar, as VS Code's. Left: branch with upstream drift, the branch's PR and CI (read
// from the sidebar's `vsc.ci`, so gh is not asked twice), agents working or blocked.
// Props `part: "machine"`: only the shown space's machine, for the right end.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, exec, focused, panes, props, run, shared, spaces, theme } from "herdr";
import { agentCounts, ciFor, ciIcon, parseDrift, prIcon } from "./model.js";

const MOD = "vsc-status";
const DRIFT_EVERY = 10000;

export default class Status extends View {
  init(_props, cx) {
    this.drift = {};
    this.asking = {};
    if (checking() || props()?.part === "machine") return;
    cx.timer.every(DRIFT_EVERY, (cx) => { this.drift = {}; cx.notify(); });
  }

  render(cx) {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const bar = h_flex().size_full().px(8).gap(2).items_center().bg(t.chrome).text_size(12).text_color(t.muted);
    if (props()?.part === "machine") return bar.justify_end().child(item("machine", icon(space?.machine ? "server" : "device-desktop", t.muted), space?.machine ?? "This computer", t));

    const { cwd, branch } = shownCheckout(space);
    const drift = this.driftOf(cwd, space?.machine, cx);
    const ci = ciFor(shared("vsc.ci"), space?.id);
    const counts = agentCounts(agents());
    return bar
      .when(Boolean(branch), (el) => el.child(item("branch", icon("git-branch", t.muted), branch, t)))
      .when(Boolean(drift && (drift.ahead || drift.behind)), (el) => el.child(item("drift", icon("sync", t.muted), `${drift.behind}↓ ${drift.ahead}↑`, t)))
      .when(Boolean(ci?.pr), (el) => el.child(prItem(ci, t)))
      .when(counts.working > 0, (el) => el.child(item("working", div().size(7).rounded_full().bg(t.working), `${counts.working} working`, t)))
      .when(counts.blocked > 0, (el) => el.child(item("blocked", div().size(7).rounded_full().bg(t.blocked), `${counts.blocked} need you`, t,
        () => run("agent.next"))));
  }

  // Ahead/behind the upstream, local only: behind is as of the last fetch. Cleared every 10 s.
  driftOf(cwd, machine, cx) {
    if (!cwd) return null;
    const key = `${machine ?? ""}|${cwd}`;
    if (key in this.drift) return this.drift[key];
    this.drift[key] = null;
    if (this.asking[key]) return null;
    this.asking[key] = true;
    cx.spawn(async (cx) => {
      const r = await exec("git", ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"], { cwd, on: machine ?? undefined }).catch(() => null);
      this.asking[key] = false;
      this.drift[key] = r?.code === 0 ? parseDrift(r.stdout) : null;
      cx.notify();
    });
    return null;
  }
}

function prItem(ci, t) {
  const pr = ci.pr, look = prIcon(pr), mark = ciIcon(ci.state);
  const checks = ci.checks?.total ? ` ${ci.checks.passed}/${ci.checks.total}` : "";
  return item("pr", icon(look.icon, t[look.color]), `#${pr.number}`, t, () => pr.url?.startsWith("https://") && exec("open", [pr.url]), pr.title)
    .when(Boolean(mark), (el) => el.child(icon(mark.icon, t[mark.color])).child(div().child(checks.trim())));
}

function item(id, mark, text, t, onClick, tip) {
  return h_flex().id(`status-${id}`).h(20).px(6).gap(5).flex_none().items_center().rounded(3)
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .when(Boolean(onClick), (el) => el.on_click(onClick))
    .child(mark).child(div().max_w(220).truncate().child(text));
}

function icon(name, color) {
  return svg(`mods/${MOD}/icons/${name}.svg`).size(13).flex_none().text_color(color);
}

function shownCheckout(space) {
  if (!space) return {};
  const tabs = new Set(space.tabs.map((x) => x.id));
  const f = focused();
  const pane = panes().find((p) => p.pane === f?.pane && tabs.has(p.tab) && p.cwd) ?? panes().find((p) => tabs.has(p.tab) && p.cwd);
  return { cwd: pane?.cwd ?? null, branch: pane?.branch ?? space.branch };
}
