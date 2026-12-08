// The hover card beside a space card: task, branch, folder, PR, open checks, agents, uncommitted files.
// Opened by sidebar.js as a window overlay; it stays up while the pointer is on it.
// Hover handoff adapted from better-sidebar/views/card.js (orca port of JinJieBeWater/herdr-t3, Apache-2.0).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, closeOverlay, exec, home, props, run, setShared, shared, spaces, theme } from "herdr";
import { cardTitle, cleanTitle, shortPath } from "./model.js";
import { openWeb } from "./ci.js";
import { TEXT, HOVER_KEY, icon, agentMark, drift, ciIcon, prLook, stop } from "./ui.js";

const LEAVE_GRACE_MS = 250;

export class HoverCard {
  init() {}

  render() {
    const p = props(), t = theme();
    const s = spaces().find((x) => x.id === p.space);
    const mine = agents().filter((a) => a.space === p.space);
    const git = p.git;
    const title = cardTitle(mine, git?.branch ?? s?.name ?? "");
    const lines = [
      git?.branch && this.line(t, "card-branch", icon("git-branch", 14).text_color(t.dim),
        h_flex().gap(6).min_w(0).child(div().min_w(0).truncate().child(git.branch)).children(drift(t, git.ahead, git.behind))),
      this.folderLine(t, p),
      p.pr && this.prLine(t, p.pr),
      ...(p.mark ? this.checkLines(t, p.mark) : []),
      ...mine.map((a) => this.agentLine(t, a)),
      git && this.line(t, "card-dirty", icon("alert", 14).text_color(git.dirty ? t.ansi3 : t.dim),
        div().text_color(t.muted).child(git.dirty ? `${git.dirty} uncommitted file${git.dirty === 1 ? "" : "s"}` : "No uncommitted changes")),
    ].filter(Boolean);
    return v_flex().id("vsc-card").w_full().p(6).gap(2).bg(t.popover).text_color(t.foreground).text_size(TEXT.small)
      .on_hover((hovered, cx) => this.hover(hovered, cx))
      .child(div().px(6).pt(4).pb(6).whitespace_normal().text_size(TEXT.title).font_semibold()
        .text_color(title.muted ? t.muted : t.foreground).child(title.text || "No task"))
      .children(lines);
  }

  // Leaving the card closes it unless the pointer went back to its row.
  hover(hovered, cx) {
    const p = props();
    setShared(HOVER_KEY, { ...(shared(HOVER_KEY) ?? {}), card: hovered });
    if (hovered) return;
    cx.timer.after(LEAVE_GRACE_MS, () => {
      const h = shared(HOVER_KEY) ?? {};
      if (h.card || h.row === p.space) return;
      if (h.open === p.overlay) setShared(HOVER_KEY, { ...h, open: null });
      closeOverlay(p.overlay);
    });
  }

  // One row: a mark, then its text; with onClick it lights up and closes the card after.
  line(t, id, mark, content, onClick = null, tip = null) {
    return h_flex().id(id).min_h(24).px(6).py(2).gap(8).items_center().rounded(4)
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(props().overlay); onClick(); }))
      .child(h_flex().w(16).flex_none().justify_center().child(mark))
      .child(div().flex_1().min_w(0).child(content));
  }

  folderLine(t, p) {
    const shown = shortPath(p.folder, p.machine ? null : home());
    const text = div().truncate().text_color(t.muted).child(shown);
    // VS Code opens here only: a remote folder has no local path.
    if (p.machine) return this.line(t, "card-folder", icon("file-directory", 14).text_color(t.dim), text);
    return this.line(t, "card-folder", icon("file-directory", 14).text_color(t.dim), text,
      () => exec("open", ["-a", "Visual Studio Code", p.folder]).catch(() => {}), "Open in VS Code");
  }

  prLine(t, pr) {
    const [name, color, label] = prLook(pr, t);
    const text = h_flex().gap(6).min_w(0)
      .child(div().flex_none().text_color(t.muted).child(`#${pr.number}`))
      .child(div().min_w(0).truncate().child(pr.title));
    return this.line(t, "card-pr", icon(name, 14).text_color(color), text, pr.url ? () => openWeb(pr.url) : null, `${label} pull request`);
  }

  // The summary, then each failed or running check; a click opens its run.
  checkLines(t, mark) {
    const head = this.line(t, "card-ci", ciIcon(t, mark.state, 14), div().text_color(t.muted).child(mark.label),
      mark.url ? () => openWeb(mark.url) : null);
    return [head, ...mark.open.map((c, i) => this.line(t, `card-check-${i}`, ciIcon(t, c.state, 12),
      div().truncate().pl(8).child(c.name), c.url ? () => openWeb(c.url) : null))];
  }

  agentLine(t, a) {
    const text = div().truncate().child(cleanTitle(a.title) || a.program?.name || a.address);
    return this.line(t, `card-agent-${a.address}`, agentMark(t, a.status, true), text,
      () => run("agent.focus", { terminal: a.address }), "Focus agent");
  }
}
