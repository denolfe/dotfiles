# Local setup notes

## Goal
Herdr replaces tmux. Terminal look matches Ghostty (`~/.dotfiles/ghostty/config`, theme Dark+).

## Keys (keys.json, global section)
- tmux-style modes: ctrl-p pane, ctrl-. tab, ctrl-n resize (sticky until an unbound key).
- Direct: alt-hjkl pane.go, alt-[ / alt-] tab prev/next, alt-n split right, alt-= / alt-- resize.
- Original defaults: keys.json.default-backup.
- Not ported on purpose: tmux session, agent and lock modes, copy-mode, popups, layout cycling.
- Files and Changes are layout blocks, not panes: pane keys do not reach them (accepted).

## Mods: keymode
- `keymode` holds all mode tables and the popup; it reads props().mode.
- `keymode-{pane,tab,resize}` are launchers: they open `keymode` with props, then close.
  Why: mod.open cannot pass props, and a mod cannot import files from another mod
  folder (symlinks fail too; Herdr checks the real path).
- Popups do not take the keyboard before their first frame: focus in cx.timer.after(0).
- Ignore lone modifier keys (Shift) and match key_char ("H"), or shifted keys close the mode.

## Layout: herdr-t3 (active)
- Source: github.com/JinJieBeWater/herdr-t3 (commit 2b762d4). Files: layouts/herdr-t3.{json,svg},
  mods/t3-*, and its keys.json sections merged into keys.json (layout:herdr-t3, mod:*).
- No theme in the layout, so it shows settings.json's dark-plus. Chrome derives #141414.
- Never run its scripts/update.sh: it replaces keys.json with a plain file (breaks the link).
  Update by hand: rsync mods/t3-* (exclude check*.cjs, gpui-kit.d.ts, jsconfig.json), copy
  the layout files, diff keys.json.
- t3-chrome writes sidebar `min` and `traffic_lights` into herdr-t3.json on zoom change
  (through the link), so those lines can show as diffs.
- Upstream says mod SVGs fail through symlinks. Tested false here for linked mod folders:
  a new SVG drew from a linked folder.
- Local change (re-apply after an update): the working mark is a dot pulsing in
  opacity 0.3-1 every 2600 ms (`WORKING_PULSE`) in every `t3-*/status-mark.js`
  (7 identical copies). Upstream draws a still dashed circle.
- Local change: the Inbox Working pill (`workingPill` in `t3-inbox/row-view.js`) shows
  only the time, then that dot at the far right; no "Working" word.
- Local change: Inbox cards draw `t3-inbox/icons/octicon-git-branch.svg` (GitHub Octicons,
  MIT, credit in the file) left of the branch name (`t3-inbox/row-view.js`, branch line).
  Not on a linked worktree: its `folder-git-2` mark shows there.
- Local change: right of the branch name, green (ansi2) `↑N` ahead and muted red (ansi1 at 70%)
  `↓N` behind the upstream (`git rev-list --left-right --count @{upstream}...HEAD`, local
  only, no fetch: behind is as of the last fetch). New file `t3-inbox/upstream.js` (same
  frame/flush cache as worktree.js, 10 s fresh), wired in `t3-inbox/main.js` (init, close,
  search flush) and `row-view.js` (`tracking`, `driftMark`, flushCheckouts).
  Each hidden at 0 or without an upstream.
- Local change: after the drift, a CI mark for the upstream's head commit: red x failed,
  yellow dashed circle running, green check passed; tooltip names what failed. New file
  `t3-inbox/ci.js`, wired like upstream.js in `main.js` and `row-view.js` (`builds`, `ciMark`).
  Source: an open PR's required checks only (`gh pr checks --required`; failures not required
  stay hidden). No PR, or a PR with no required checks (core today): every Actions run on
  the head (`gh run list --commit <sha>`). gh runs on the card's machine.
  `gh pr checks --json` exits 0 while pending: the JSON decides, not the exit code.
  Click opens the first item in the mark's state (run `url` / check `link`) with `open` on this
  Mac; https only. A check's job link (`/actions/runs/<id>/job/<id>`) is cut to the run's summary
  page; run URLs already are one. The row's hover card shows the same icon and label under the
  branch; a click there opens the same page and closes the card.
- Local change: the hover card shows the branch's PR above the CI line: `#N title`, a click opens
  it. `gh pr view --json number,title,url,state,isDraft` (gh picks the branch's latest PR, closed
  and merged too) in `ci.js` (`prFacts`, frame `pr()`), asked with the checks; no PR skips
  `gh pr checks`. Icons: GitHub Octicons 19.43.0 (MIT, credit in each file)
  `t3-inbox/icons/octicon-{git-pull-request,git-pull-request-draft,git-merge,git-pull-request-closed}.svg`;
  green open (ansi2), gray draft (muted), purple merged (ansi5), red closed (ansi1).
- Local change: the Inbox hover card stays up while the pointer is on it (`t3-inbox/details.js`:
  `detailsLeft`, card box from its on_mouse_move, `LEAVE_GRACE` 250 ms off both row and card
  before it goes, for the gap). Row leave calls `detailsLeft`, not `detailsFor(null)`. No URL: the mark is not clickable. Press and click stop at the mark (no drag,
  no card open).
  gh is asked again on a new head, every 20 s while running or with no runs yet, 5 min once
  settled, 10 min after a gh failure (no GitHub remote, no auth). All skipped/cancelled: no mark.
- Changes tab: munza/herdr-mods `better-changes` 2.7.0 (commit 35425e6, Apache-2.0) in the
  panel stack (`changes` block). Local changes: mod.json `place: none` (with `right`, Herdr
  docks a second copy into every layout on first load), `limits.files: 200`.
  Why 200: its list is not virtual, so every row draws each render. ~740+ rows (this repo:
  605 unpushed + untracked node_modules) ran past Herdr's JS time limit: "could not be
  re-rendered: interrupted". 200 per group (~400 rows) draws.
- Local change (re-apply after a t3 update): Changes is a t3 panel page like Review:
  `OWN_SLOTS` in the 4 identical `t3-*/panel.js`, `PAGES` and the + menu (key g) in
  `t3-chrome/main.js`, `t3-tabs.changes` in `t3-tabs/main.js`, icon `t3-chrome/icons/git-commit.svg`
  (Lucide). Keys: cmd-shift-g = t3-tabs.changes (was Review; not installed), mod:better-changes cmd-t.
- Local change (re-apply after a t3 update): Commits is a t3 panel page wired like Changes: `commits` block in
  `panel-body`, `OWN_SLOTS` in the 4 `t3-*/panel.js`, `PAGES` and the + menu (key c) in `t3-chrome/main.js`,
  `t3-tabs.commits` in `t3-tabs/main.js`, icon `t3-chrome/icons/history.svg` (Lucide). Keys: cmd-shift-c,
  mod:t3-commits cmd-t.
- `t3-commits` (own mod): `gli` (functions/gl.sh) with better-changes' components (`ui.js` is a cut copy of its
  kit; rows one line, 24 high). Log of HEAD (500 max) on top (20%); under it the selected commit: message as
  markdown, its files (t3-files' pierre icons by svg path), then one file's
  diff in better-changes' inline look. The top box (capped at 45%) is two scrolls sized from content (`infoLayout`):
  the message, then the files under a fixed Changes heading; the files keep up to 6 rows in view, the message the
  rest. The diff gets what is left. A scroll area given `max_h` fills its cap, so each gets a computed `h`.
  TextView colors no fences: the body is split (`splitFences`), prose as markdown, each fence drawn by `fenceBlock`
  with syntax.js runs; diff/patch fences (or untagged ones holding a diff) color whole lines. Keys: j/k commit, n/N file, enter, ctrl-y (short hash), ctrl-o (PR, else commit page),
  q (puts the panel away). Enter gives the commit the whole panel, in two zones (`zone`): commit (less keys scroll
  the message: j/k, d/u, space/w, g/G; n/N file; enter/l or a click on a file into the diff; q/esc back to
  history) and diff (the same keys scroll the diff; n/N file; q/esc back to the message; the line over the diff
  turns accent). cmd-enter (any zone) or cmd-click on a file: its diff in a main-area pane, split right of the
  shown tab's focused pane (`splitPlan`), the same mod with `props() = { tab, target }` (read with `props()`: the
  `init` argument is empty). It is a preview: the keys stay in the panel (it refocuses after the split), which
  opens the commit with its diff zone focused; while the shown tab has a preview the panel draws no diff (message
  and files fill it). Every commit/file move retargets the tab's one diff pane (`syncPane` -> shared
  `t3-commits.panes`, tab -> target; the pane polls it every 100 ms, and it outlives a restart). Diff keys in the
  panel also run `t3-commits.scroll-<what>[-up|down]` (`scrollCommand`/`scrollMove`); every shown copy gets it,
  only the shown tab's pane acts. Pane copies keep running through a layout switch (they belong to their tab).
  q/esc in the panel also close the preview (`closePreview`) and then act as usual. Clicked, the pane takes keys:
  diff keys, n/N file, q/esc close. Title renamed to `file @ short`. The message scrolls by hand (`messageTop`, `messageOffset`, wheel + thumb): scroll handles can't
  set an offset, and the message is one child.
  `VirtualListScrollHandle.scroll_to_item(i, "top")` only brings row i on screen by the least scroll (a row in view
  never moves), so to make row N the top, scrolling down reveals N + page - 1 (`revealRow` in model.js). It takes the keyboard when it shows (tick sees it shown). Diff scrolling goes through
  `VirtualListScrollHandle.scroll_to_item` with one row height. Tests: `node mods/t3-commits/check.cjs`.
- Local change: a space mark with no icon in its repo shows the GitHub owner's avatar
  (`ownerAvatar` in `project.js`, 7 identical copies in t3-*; edit t3-inbox, then cp).
  Origin's owner -> curl github.com/<owner>.png?size=96 from this Mac, kept in
  cache/t3-icons by content hash. In memory: 1 day per owner, 1 h after a failure.
- Local change: the top bar's Details button is a split "[editor] Open | ⌄" (`t3-actions/bar-open.js`,
  drawn when the block has `props.details`). Open sends the tab's work folder to `t3.openTarget`
  (the editor Files/Details last picked; Finder if not installed) through `openDirectory`, now
  exported from `workspace-details.js`. Dimmed on a remote machine or with no folder. ⌄ = Details.
- `herdr-app check` does not render Inbox rows: a bad row call (`flex_shrink()` without
  a number) passed check and crashed the sidebar. Always screenshot after row edits.
- Why a fade: spin(), loop() on size/position and every native motion run at about
  30 fps, so anything that turns or moves looks choppy. Opacity changes show no steps.
- Working color: themes/dark-plus.json `colors.working` = ansi2 #0dbc79 (derived was yellow).
  It applies in every layout.
- Local change: split panes outline the focused pane in `accent` (blue in dark-plus), 1 px (the root
  `divider` width; `border` matches so content stays put), the `main` and
  `home-main` tab blocks' pane `focus`. `focus_lone: false` keeps a lone or zoomed pane unoutlined.
  No pane has the keyboard while a sidebar or panel mod has it, so no outline shows then.
- Local change (re-apply after a t3 update): a zoomed tab shows in `main-zoom`, a twin of `main` in the `work-main`
  stack with border and focus `ansi3` (yellow). Herdr's pane frame has no zoom color. `fitRow` in `t3-tabs/main.js`
  selects it while the shown tab's `zoomed` is true.
- Local change (re-apply after a t3 update): ctrl-p = (keymode pane mode) runs `t3-tabs.equalize`
  (`t3-tabs/equalize.js`). Herdr gives mods no pane tree. The command reads the tab's split tree from the core's
  `~/.local/state/herdr-core/default/docs.json` and runs `layout.resize {id, weight: 1}` on every row child, which
  `layout.resize` accepts for tab nodes. While the panel is open, it sizes `panel` to one column's width (min 360).
  Local spaces only. Other layouts have no t3-tabs to take the command. Tests: `node mods/t3-tabs/check-equalize.cjs`.
- Local change: the `changes` and `commits` blocks have `padding` [0, 8] and the panel column ends in an 8 px
  `panel-bottom-inset` row: their rounded cards sit off the panel divider and end level with the main panes.
  Files and the empty page draw no card and keep the full width.
- Edits to linked mod files may not show until a reload: switch to main and back.
- Back to the shipped layout: `herdr-app do layout.switch '{"name":"main"}'`.

## Layout: orca (on trial, beside herdr-t3)
- Source: github.com/VladTemp27/herdr-orca (commit 4e3c9ea, Apache-2.0). Files: layouts/orca.json,
  its 23 mods in mods/, its LICENSE/NOTICE/THIRD_PARTY in licenses/herdr-orca/.
  Plus munza/herdr-mods `better-config` 0.4.0 (commit 35425e6), for the sidebar's Mod settings.
  Changes slot: the better-changes already here (2.7.0, files 200).
- Switch: `herdr-app do layout.switch --name orca`; back: `--name herdr-t3`.
- Local change: orca's `t3-actions` is `orca-actions` (folder, `MOD`/shared key, layout block),
  as herdr-t3 has its own `t3-actions`. Credit lines keep the source name. See its CHANGES.md.
- Local change: orca-actions' bar is "[VS Code] Open | ⌄": Open runs `mod.open open-vscode` (the
  cmd-g mod: focused terminal's folder, a remote one through Remote - SSH); ⌄ keeps the actions
  menu (run, edit, Add action). The last-run action no longer drives the button. `check.cjs`
  updated (`node mods/orca-actions/check.cjs`).
- Local change: `desktop-notifications` mod.json `place: none` (was `bottom`): Herdr would dock
  it into every layout on first load. orca.json has its own 0px block for it.
- Keys: all of orca's keys are in `layout:orca`, also its `global` ones (cmd-n new worktree,
  cmd-g VS Code, cmd-shift-n add project, cmd-shift-e Excalidraw), so herdr-t3's keys stay.
  Its `terminal` cmd-shift-e is not merged (it would apply in every layout).
- Local change: CI on each space row with a PR (orca's own PR data, same branch), after the PR
  badge; rows with no PR never ask GitHub for CI. GitHub's mark alone (green check, yellow
  dot, red x; `better-sidebar/icons/octicon-{check,dot-fill,x}.svg`, MIT), a click opens the run.
  The hover card has a Checks section: the same mark and "passed/total checks".
  `better-sidebar/git/ci.js` is t3-inbox/ci.js's logic (required PR checks, else Actions runs on
  the upstream head when the PR has none; gh on the checkout's machine) with counts added; the
  250 ms tick in `views/spaces.js` asks (`checkNew`, `hasPR`), rows read (`ciOf`).
  Off with `pull_request_status`.
  A redraw from a spawned task must use that task's own cx: the timer's cx does nothing after its
  callback returns (the marks showed only on the next unrelated redraw).
- Writes through the links: hibernate's "Resume automatically" writes `mods/hibernate/mod.json`;
  better-config writes other mods' settings.

## Layout: vsc (own build, VS Code Dark Modern)
- Files: layouts/vsc.json, mods/vsc-{titlebar,sidebar,tabs,bottom,panel,commits,status}. Keys: `layout:vsc`
  (cmd-b sidebar, cmd-alt-b right panel, cmd-j bottom panel).
- Look: root `colors` set the Dark Modern palette (canvas/chrome #181818, background #1f1f1f, border #2b2b2b,
  accent #0078d4, ...); `ui_font` `.SystemUIFont` draws the macOS system font. Cards are layout nodes with
  `radius` 8 + `border`: the node clips its children, terminals too (no `corners` needed). Text sizes follow
  Orca's: sidebar rows 12/11, tabs 12. Split panes: pane `border` + `focus` accent (lone false: none alone).
- gpui-kit has no per-side border color (`border_t_color`): the active tab's accent is an absolute box with
  `border_t(1)`, rounded 10 on the first tab: at the card's inner radius (7) its antialiased curve shows
  outside the card's corner.
- No line above the status row: vsc-status draws none, and usage-limits/resources/live-ports take
  `props.bare` (vsc only) to drop their own top border; other layouts keep it.
- Slots: right panel = stack `panel-body`. A child's `props.icon` / `props.title` is what vsc-panel draws; add
  a view by adding a block there.
- Bottom panel: a `popup` overlay (layout: vsc-bottom head + terminal block) over the work column's last 240px,
  placed from `layout()` sizes and `globalThis.window.viewport_size()` (render only). Docking it resized the main
  terminal, so Claude Code redrew on every show/hide. `popup`, not `window`: no command focuses a terminal
  in a window overlay (`pane.focus {terminal}` says "no such pane"), but a popup takes the keyboard as it opens.
  A click outside closes it. Popups outlive a layout switch, so vsc-titlebar's `close()` closes it.
- Quick terminal: one global shell named `vsc-quick` (hc run --keep). Opening the panel `hc send`s
  ` cd <folder>` when the shell is at its prompt in another folder (local spaces only). cmd-j goes to
  vsc-titlebar (`vsc-titlebar.bottom`): mod commands reach shown copies only.
- Shared state: `vsc.ci` (sidebar writes, status bar reads, per space id), `vsc.lastAction` (split button face),
  `vsc.bottom` (`{id, rect, address}` of the open bottom panel; vsc-bottom's `close()` clears it).
  User scripts are Orca's `orca-actions` list, so both layouts show the same scripts.
- Gotchas: no `structuredClone` in mod JS (copy with JSON). `herdr-app do <mod>.<command>` triggers mod commands
  from a shell. `sips --cropOffset 0 0` ignores the offset; use 1 1.
- usage-limits needs a weight (not a fixed 260px) in the status row: with two providers a fixed width cuts its
  "Remaining" label from the left.
- Virtual lists: `.on_click` inside a row renderer stops the rows from drawing (no error in status); use
  `list.on_item_click`. A virtual list in a `flex_1` chain draws nothing: set its height from `on_size_change`.
- A block's mod copy keeps old code after saves; `herdr-app do mod.open --name <mod>` or a new `pane.split`
  loads the current code for a quick look.
- Tests: `node mods/vsc-*/check.cjs` (pure logic) and `herdr-app check` per mod.

## Terminal look (settings.json), measured against Ghostty screenshots
- theme dark-plus (themes/dark-plus.json = Ghostty Dark+ palette).
- font JetBrainsMonoNL Nerd Font Mono, font_size 12, zoom 1.0.
- terminal_cell_width 0.97 = Ghostty adjust-cell-width -3%.
- terminal_line_height 1.0: row pitch is 32px in both apps (2x screenshots). Do not lower it.
- font_weight 250: Herdr draws heavier than Ghostty. Weight rounds to steps of 25;
  250 = +7.6% ink vs Ghostty Regular, 225 = -8.8%. No closer value exists.
- No setting for selection text color or glyph rendering (font-thicken).

## Dotfiles
- Source of truth: ~/.dotfiles/herdr/, linked per file/folder by install.conf.yaml.
  Linked: settings.json, keys.json, AGENTS.local.md, themes/*, mods/*, layouts/*.
- Never link the whole folder: Herdr rewrites AGENTS.md, *.d.ts, icons/, frame/ and
  its shipped layouts/mods, and keeps state files here.
- Herdr writes through symlinks (tested: a zoom change kept the settings.json link).
  It saves floats as f32 (0.97 -> 0.9700000286102295), so Settings edits add diff noise.
- Linked mod folders pass `herdr-app check` and load in the app. A symlinked file
  inside a mod folder fails (real-path check).
- keys.json.default-backup stays here, not in the repo.

## Open
- Pane look (padding [6,18] vs Ghostty 4): reviewed, left as shipped.

## How to measure
- `herdr-app shot` gives physical pixels; select the test tab before each shot and
  confirm it with `herdr-app status` (the shown tab can change).
