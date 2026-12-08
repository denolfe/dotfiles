// The left sidebar: PROJECTS, repo groups with their worktrees, one card per space.
// Group and fold layout adapted from better-sidebar/views/spaces.js (orca port of JinJieBeWater/herdr-t3, Apache-2.0).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, checking, closeOverlay, home, openOverlay, panes, run, setShared, shared, spaces, theme } from "herdr";
import { age, cardTitle, groupSpaces, rememberOrder, shortPath } from "./model.js";
import { ciEntry, mergeCi } from "./ci-model.js";
import { checkoutGit, spaceFolder } from "./git.js";
import { checkoutCi, openWeb } from "./ci.js";
import { TEXT, HOVER_KEY, icon, agentMark, drift, ciIcon, stop } from "./ui.js";

const CI_KEY = "vsc.ci";
const CARD_DELAY_MS = 450;
const LEAVE_GRACE_MS = 250;
const TICK_MS = 500;
const AGE_MS = 30000;

export class Sidebar {
  init(_props, cx) {
    this.git = checkoutGit();
    this.ci = checkoutCi();
    this.order = readList("repo.order");
    this.folded = new Set(readList("repos.folded"));
    this.rowBounds = {};
    this.hovering = null;
    this.card = null;
    if (checking()) return;
    cx.timer.every(TICK_MS, (cx) => this.tick(cx));
    // The agent times count in minutes; nothing else redraws the cards that often.
    cx.timer.every(AGE_MS, (cx) => cx.notify());
    this.tick(cx);
  }

  close() {
    this.closeCard();
    this.git.close();
    this.ci.close();
  }

  render() {
    const t = theme(), sp = spaces(), ps = panes(), ag = agents(), homeDir = home();
    const facts = this.facts(sp, ps);
    const git = Object.fromEntries(sp.map((s) => [s.id, facts[s.id].info]));
    const groups = groupSpaces({ spaces: sp, git, order: this.order });
    return v_flex().id("root").size_full().overflow_hidden().rounded(8).border(1).border_color(t.border).bg(t.chrome)
      .text_color(t.foreground)
      .child(h_flex().h(35).flex_none().px(14).items_center()
        .text_size(TEXT.section).font_semibold().text_color(t.muted).child("PROJECTS"))
      .child(v_flex().id("projects").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(8).gap(2)
        .children(groups.map((g) => this.group(g, { t, ag, facts, homeDir }))));
  }

  // ── Data ─────────────────────────────────────────────────────────────────

  // Each space's folder and git facts; undefined info: not read yet.
  facts(sp, ps) {
    const out = {};
    for (const s of sp) {
      const cwd = spaceFolder(s, ps);
      out[s.id] = { cwd, info: this.git.get(s.machine, cwd) };
    }
    return out;
  }

  tick(cx) {
    const sp = spaces(), facts = this.facts(sp, panes());
    this.git.tick(sp.map((s) => ({ on: s.machine, cwd: facts[s.id].cwd, hint: `${s.branch}|${s.status}` })), cx);
    const tracked = sp.filter((s) => facts[s.id].info?.upstream);
    this.ci.tick(tracked.map((s) => ({ on: s.machine, cwd: facts[s.id].cwd, branch: facts[s.id].info.branch })), cx);
    this.publishCi(sp, facts);
    const git = Object.fromEntries(sp.map((s) => [s.id, facts[s.id].info]));
    const order = rememberOrder(this.order, sp, git);
    if (order !== this.order) {
      this.order = order;
      localStorage.setItem("repo.order", JSON.stringify(order));
      cx.notify();
    }
  }

  // The status bar reads CI from here, so gh is asked once per space.
  publishCi(sp, facts) {
    const entries = {};
    for (const s of sp) {
      const { cwd, info } = facts[s.id];
      if (info === undefined) continue;
      const found = info?.upstream ? this.ci.get(s.machine, cwd, info.branch) : null;
      entries[s.id] = ciEntry(found?.mark, found?.pr);
    }
    const prev = shared(CI_KEY);
    const next = mergeCi(prev, entries);
    if (next !== prev && JSON.stringify(next) !== JSON.stringify(prev ?? {})) setShared(CI_KEY, next);
  }

  ciOf(s, fact) {
    const info = fact.info;
    return info?.upstream ? this.ci.get(s.machine, fact.cwd, info.branch) : null;
  }

  // ── Groups ───────────────────────────────────────────────────────────────

  group(g, ctx) {
    const { t } = ctx;
    const folded = this.folded.has(g.key);
    const header = h_flex().id(`group-${g.key}`).h(24).flex_none().pl(2).pr(4).gap(4).items_center().rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.toggleFold(g.key, cx))
      .child(icon(folded ? "chevron-right" : "chevron-down", 16).text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.title).font_semibold().text_color(t.foreground).child(g.name))
      .when(g.repo, (el) => el.child(this.newWorktreeButton(g, ctx)));
    return v_flex().id(`groupbox-${g.key}`).flex_none().gap(2).pt(4)
      .child(header)
      .when(!folded, (el) => el.children(g.spaces.map((s) => this.spaceCard(s, ctx))));
  }

  newWorktreeButton(g, { t, facts }) {
    const base = g.main ?? g.spaces[0];
    return div().id(`new-wt-${g.key}`).size(20).flex_none().flex().items_center().justify_center().rounded(4)
      .text_color(t.dim).cursor_pointer().tooltip("New worktree")
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "new-worktree", kind: "dialog", width: 560, height: 780, props: { space: base.id, folder: facts[base.id].cwd } });
      })
      .child(icon("plus", 14));
  }

  toggleFold(key, cx) {
    if (!this.folded.delete(key)) this.folded.add(key);
    localStorage.setItem("repos.folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  // ── Cards ────────────────────────────────────────────────────────────────

  spaceCard(s, { t, ag, facts, homeDir }) {
    const fact = facts[s.id], info = fact.info;
    const mine = ag.filter((a) => a.space === s.id);
    const title = cardTitle(mine, info?.branch ?? (info ? null : s.name));
    const ci = this.ciOf(s, fact);
    return v_flex().id(`card-${s.id}`).flex_none().ml(10).px(8).py(6).gap(3).rounded(6).cursor_pointer()
      .when(s.active, (el) => el.bg(t.selected))
      .when(!s.active, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_move((e) => { if (e.bounds) this.rowBounds[s.id] = e.bounds; })
      .on_hover((hovered, cx) => this.hoverCard(s, hovered, cx))
      .child(h_flex().h(18).gap(6).items_center().min_w(0)
        .child(div().flex_1().min_w(0).truncate().text_size(TEXT.title)
          .text_color(title.muted ? t.muted : t.foreground).child(title.text))
        .when(title.since != null, (el) => el.child(div().flex_none().text_size(TEXT.time).text_color(t.dim).child(age(Date.now() - title.since))))
        .children(title.marks.map((m) => agentMark(t, m, title.marks.length > 1))))
      .when(Boolean(info?.branch), (el) => el.child(this.branchLine(s, info, ci, t)))
      .child(div().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(shortPath(fact.cwd, s.machine ? null : homeDir)));
  }

  branchLine(s, info, ci, t) {
    return h_flex().gap(5).items_center().min_w(0).text_size(TEXT.small)
      .child(icon("git-branch", 12).text_color(t.dim))
      .child(div().min_w(0).truncate().text_color(t.muted).child(info.branch))
      .children(drift(t, info.ahead, info.behind))
      .when(Boolean(ci?.mark), (el) => el.child(this.ciMark(s, ci.mark, t)));
  }

  // GitHub's mark alone; a click opens the run it's about.
  ciMark(s, mark, t) {
    return div().id(`ci-${s.id}`).flex_none().flex().items_center().tooltip(mark.label)
      .child(ciIcon(t, mark.state, 14))
      .when(Boolean(mark.url), (el) => el.cursor_pointer().on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); openWeb(mark.url); }));
  }

  // ── Hover card (card.js) ─────────────────────────────────────────────────

  // The card waits for the pointer to rest; leaving row and card both for LEAVE_GRACE_MS closes it.
  hoverCard(s, hovered, cx) {
    const h = shared(HOVER_KEY) ?? {};
    if (hovered) {
      this.hovering = s.id;
      if (this.card && h.row !== s.id) setShared(HOVER_KEY, { ...h, row: s.id });
      const token = (this.hoverToken = {});
      cx.timer.after(CARD_DELAY_MS, () => {
        if (this.hoverToken === token && this.hovering === s.id) this.openCard(s);
      });
      return;
    }
    if (this.hovering === s.id) this.hovering = null;
    this.hoverToken = null;
    if (!this.card) return;
    if (h.row === s.id) setShared(HOVER_KEY, { ...h, row: null });
    cx.timer.after(LEAVE_GRACE_MS, () => {
      const now = shared(HOVER_KEY) ?? {};
      if (this.card && !now.card && now.row !== this.card.space) this.closeCard();
    });
  }

  openCard(s) {
    const b = this.rowBounds[s.id];
    const h = shared(HOVER_KEY) ?? {};
    if (!b || (this.card?.space === s.id && h.open === this.card.id)) return;
    this.closeCard();
    const sp = spaces(), facts = this.facts(sp, panes());
    const fact = facts[s.id], info = fact.info ?? null;
    const ci = this.ciOf(s, fact);
    // A window: it doesn't take the keyboard from the terminal.
    const id = openOverlay({
      mod: "vsc-sidebar",
      kind: "window",
      width: 340,
      at: { x: b.x + b.width + 8, y: b.y },
      props: {
        view: "card",
        space: s.id,
        folder: fact.cwd,
        machine: s.machine ?? null,
        git: info && { branch: info.branch, ahead: info.ahead, behind: info.behind, dirty: info.dirty },
        mark: ci?.mark ?? null,
        pr: ci?.pr ?? null,
      },
    });
    this.card = { id, space: s.id };
    setShared(HOVER_KEY, { row: s.id, card: false, open: id });
  }

  closeCard() {
    if (this.card) closeOverlay(this.card.id);
    this.card = null;
  }
}

function readList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
