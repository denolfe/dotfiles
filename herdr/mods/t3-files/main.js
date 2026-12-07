// The space panel's Files view: the active space's folder, read-only, the picked file beside its tree.
// One copy serves every space, here or on another machine, each one's state kept by its id.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState, TextView } from "gpui-base";
import { checking, spaces, panes, home, nextCommand, exec, readTextFile, theme, settings, shared, setShared, appHome, window, props } from "herdr";
import * as fs from "fs/promises";
import { Buffer } from "buffer";
import { panelState, surfacesFor, closeSurface, openFile, navigateFolder, resetFilesTabs } from "./panel.js";
import { terminalFor, spaceFolder } from "./terminal-context.js";
import { treeRows, treeIndex, pathEntries, sortEntries, treeKey, treeList, treeRow, revealRow } from "./file-tree.js";
import { withNav, treeHead, navOpen, setNavOpen, holdWidth, NAV_NARROW, navShown } from "./nav-column.js";
import { MENU_W, FOLDER_H, MENU_CLOSED, openMenu, closeMenus, rowItems, launch, initMenu, closeMenu, menuView } from "./menus.js";
import { KEY, wrapLines, setWrapLines } from "./store.js";
import { installedTargets, knownTargets, targetIcon, openInHeight } from "./open-in.js";
import { split, ghostButton, tint, GROUP_GAP } from "./button.js";
import { loadingState, noticeBar } from "./panel-states.js";
import { stopsInit, stopsEnd, enter, focusRoot, stop, within } from "./focus.js";
import { opener, popupOpen, hang } from "./trigger.js";
import { tip, hoverKept, glow } from "./tip.js";
import { MENU_ROW } from "./menu-row.js";
import { LIST, join, parseListing } from "./file-listing.js";
import { IGNORED, PROBE, REMOTE_SEARCH, REMOTE_MAX, parentOf, nameOf, ancestors, filesRoot, parseIgnored, markIgnored, folderEntries, terms, narrows,
  filterPaths, rankPaths, kindOf, languageOf, readProblem, failedRead, ticket } from "./model.js";
import { alpha } from "./color.js";

const MOD = "mods/t3-files";
const RESULTS = 200, REMOTE_IMAGE = 512 * 1024, TEXT_MAX = 1024 * 1024;
// Expand all opens at most this many folders, leaving closed the ones Git ignores in their own repository (a nested clone's too), as T3's.
// shortcut: a folder past it stays closed; list more in batches if a big repo wants it all.
const EXPAND_MAX = 200;
const LOCAL_EVERY = 5000, REMOTE_EVERY = 10000, SLOWEST = 60000;
const TREE_WAIT = 150;
// Herdr runs each exec with two pipes and leaves a GUI app at launchd's 256 open files, so listing every folder Expand all opened
// at once fails with "Too many open files". Reads go READ_AT_ONCE at a time, across every space this copy reads.
const READ_AT_ONCE = 8;
let reading = 0;
const waiting = [];
const limited = async (fresh, read) => {
  while (reading >= READ_AT_ONCE) await new Promise((go) => waiting.push(go));
  if (!fresh()) { waiting.shift()?.(); return null; }
  reading++;
  try { return await read(); } finally { reading--; waiting.shift()?.(); }
};
// Herdr colors code on the UI thread, the whole file each time (~1.5 ms a KB), and a new editor starts at the top. Up to AUTO_MAX
// characters a file is colored when opened; over SYNC_MAX it shows plain first and is colored once left alone, never once scrolled.
// shortcut: it only moves the stall; drop it once the host colors off the UI thread.
const SYNC_MAX = 16 * 1024, AUTO_MAX = 256 * 1024, IDLE = 300, SETTLED = 10000;
// tabKey names one pick: the surface's instance and how many times it was revealed.
const activeTab = (space) => { const s = surfacesFor(space); return s.tabs.find(t => t.id === s.active) ?? null; };
const tabKey = (tab) => tab ? `${tab.id}:${tab.born}:${tab.reveal ?? 0}` : "";
const FULL = 3; // the spaces last shown that keep all they read; older ones keep their file, open folders and search
const CACHE = "cache/t3-files"; // under the app's home, where image() can read
let lastImage = 0; // The host caches decoded images by path, even after the copied file is deleted.

const GIT = ["--no-optional-locks", "-c", "core.fsmonitor=false"]; // keep reads from updating the index or filesystem-monitor state

const zoom = () => Number(settings()?.zoom) || 1;
const editorStyle = (t = theme(), font = settings().font_family) =>
  JSON.stringify([t.ansi5, t.ansi2, t.dim, t.ansi4, t.ansi3, t.ansi1, t.ansi6, font]);

const rootOkay = (s, sp) => (sp.machine ?? null) === (s.on ?? null) && filesRoot(sp, s.root, spaceFolder(sp, panes()), home()) === s.root;

function blank(sp, root = sp.folder) {
  return { id: sp.id, root, on: sp.machine ?? null, git: undefined, entries: new Map(), expanded: new Set(), ignored: new Set(),
    version: 0, file: null, folder: null, trail: null, view: null, previews: new Map(), selected: null, focus: null, query: "", found: null, paths: null, loading: new Set(), errors: new Map() };
}

export default class Files extends View {
  init(_props, cx) {
    // A copy opened as one of its menus is only that (menus.js).
    if (props()?.files) return initMenu(this, cx, rootOkay);
    this.states = new Map();
    this.treeHandle = cx.focus_handle();
    this.navHandle = cx.focus_handle();
    this.search = InputState.new({ placeholder: "Search files" });
    this.search.on("change", (_e, cx) => { const st = this.current(); if (st && this.search.value() !== st.query) this.find(st, this.search.value(), cx); });
    this.handle = cx.focus_handle();
    this.fs = /** @type {any} */ (null);
    this.treeHot = null;
    this.listHeight = {};
    /** @type {Record<string, string | undefined>} */
    this.treeReveal = {};
    stopsInit(this, cx);
    this.fs.hold = () => this.searchFocused || this.treeHandle.is_focused() || this.navHandle.is_focused();
    this.search.on("focus", (_e, cx) => { this.searchFocused = true; cx.notify(); });
    this.search.on("blur", (_e, cx) => { this.searchFocused = false; cx.notify(); });
    this.targets = ["Finder"];
    if (window()?.platform === "macos") cx.spawn(async cx => { this.targets = await installedTargets(); cx.notify(); });
    this.navOpen = navOpen();
    /** @type {boolean | undefined} */
    this.narrowNav = undefined;
    // The width the code is laid out at, behind its room while that moves (codeView, nav-column.js holdWidth).
    /** @type {{ at?: number, want?: number, run?: number }} */
    this.codeHold = {};
    this.cached = new Set();
    // The state being worked for, and a count that moves each time that changes (going).
    this.awake = null; this.gen = 0;
    if (!checking()) cx.spawn(async () => { await exec("rm", ["-rf", `${appHome()}/${CACHE}`]).catch(() => null); });
    // A hidden copy isn't drawn, so this is what sees it go out of view. One that has shown nothing has nothing to see go.
    cx.timer.every(1000, (cx) => { if (!this.states.size) return; this.sync(cx); this.poll(cx); });
    // `t3-files.open:<path from the space's folder>` and `t3-files.search:<words>`, for keys and scripts (the demo's);
    // `t3-files.close`, cmd-w while it has the keyboard, closes the active surface, never the terminal behind it. `pick:<path>`
    // is a breadcrumb menu's file (menus.js): the person's own pick, so the tree takes the keyboard.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand(), at = c.indexOf(":"), [what, arg] = [c.slice(0, at), c.slice(at + 1)];
        // The terminal's pane-close keys only dismiss menus while Files has the keyboard.
        if (c === "close" || c === "close:menu") {
          if (!closeMenus() && c === "close") closeSurface();
          cx.notify();
          continue;
        }
        if (c === "focus") { enter(this, cx, "t3-files-refresh"); this.search.focus(); }
        if (at < 0 || (what !== "open" && what !== "pick" && what !== "search")) continue;
        const st = this.sync(cx) ?? this.current();
        if (!st) continue;
        if (what === "open") this.pick(st, arg, cx);
        else if (what === "pick") this.pick(st, arg, cx, true);
        else { this.search.set_value(arg); this.find(st, arg, cx); }
      }
    });
  }

  // Its images go with it; one a crash left is cleared at the next start.
  async close() {
    if (props()?.files) return closeMenu(this);
    this.sleep();
    stopsEnd(this);
    await Promise.all([...this.cached].map((f) => fs.unlink(`${appHome()}/${f}`).catch(() => null)));
  }

  current() {
    const sp = spaces().find((s) => s.active);
    return sp ? this.states.get(sp.id) : null;
  }

  // A space's state, made the first time and made again when its root moves; the latest one last. The FULL last keep all
  // they read; older ones only how they were being read, and read again when back.
  stateFor(sp, ps = panes(), cx = null, drawing = false) {
    let st = this.states.get(sp.id);
    const on = sp.machine ?? null, nextRoot = filesRoot(sp, st?.root ?? null, spaceFolder(sp, ps), home());
    const moved = Boolean(st && (st.root !== nextRoot || st.on !== on));
    if (!st || moved) {
      if (st) this.drop(st);
      st = blank(sp, nextRoot);
      if (moved) this.resetSpace(sp, st, cx, drawing);
    }
    else if ([...this.states.keys()].at(-1) === sp.id) return st;
    this.states.delete(sp.id);
    this.states.set(sp.id, st);
    for (const old of [...this.states.values()].slice(0, -FULL)) this.states.set(old.id, this.slim(old));
    return st;
  }

  // Root moved for `sp`: clear tree scroll/reveal state, drop stale file/folder tabs, close menus and clear search.
  // When called during render(), defer host writes (setShared, InputState.set_value) to the next tick and suppress stale tabs on this frame.
  resetSpace(sp, st, cx, drawing) {
    const treeId = `t3-files-tree-${sp.id}`;
    delete this.treeReveal[treeId];
    if (this.scrollTop && treeId in this.scrollTop) {
      const next = { ...this.scrollTop };
      delete next[treeId];
      this.scrollTop = next;
    }
    const finish = () => {
      st.flushReset = null;
      resetFilesTabs(sp.id);
      closeMenus();
      if (spaces().some(s => s.active && s.id === sp.id) && this.search.value() !== st.query) this.search.set_value(st.query);
    };
    if (drawing && cx) {
      st.flushReset = finish;
      cx.timer.after(0, (cx) => {
        if (this.states.get(sp.id) !== st || !st.flushReset) return;
        st.flushReset();
        cx.notify();
      });
    } else {
      finish();
      if (!drawing && cx) cx.notify();
    }
  }

  // What `st` read let go, for whatever still holds it too (a read under way): its editor, image and lists.
  drop(st) {
    for (const v of new Set([st.view, ...[...st.previews.values()].map(p => p.view)])) this.releasePreview(v);
    st.previews.clear();
    Object.assign(st, { view: null, entries: new Map(), ignored: new Set(), rows: null, index: null, paths: null, lower: null, last: null, found: null });
  }

  // A space let go of, keeping its file, open folders and search's words.
  slim(st) {
    this.drop(st);
    return Object.assign(blank({ id: st.id, folder: st.root, machine: st.on }, st.root), { file: st.file, folder: st.folder, trail: st.trail, fileBorn: st.fileBorn, seen: st.seen, expanded: new Set(st.expanded), selected: st.selected, focus: st.focus, query: st.query });
  }

  // It works only while it shows (works): the page in the open panel, for the active space. Shown, it reads at once; hidden,
  // answers still under way are dropped and nothing more is asked. A closed space's state goes.
  sync(cx, focus = false, all = spaces(), ps = null, drawing = false) {
    if (checking()) return null;
    // The layout read once (panelState), not again for each space kept.
    const sp = all.find((s) => s.active), panel = panelState();
    for (const [id, st] of this.states) {
      if (!all.some((s) => s.id === id)) { this.drop(st); this.states.delete(id); continue; }
      const tabs = surfacesFor(id, panel.pages).tabs;
      for (const [path, kept] of st.previews) if (!tabs.some(t => t.path === path && t.born === kept.born)) { this.releasePreview(kept.view); st.previews.delete(path); if (st.view === kept.view) st.view = null; }
      if (st.file && !tabs.some(t => t.path === st.file && t.born === st.fileBorn)) { st.file = null; st.view = null; }
    }
    const st = sp && panel.open && panel.page === "files" ? this.stateFor(sp, ps ?? panes(), cx, drawing) : null;
    if (st?.flushReset && !drawing) st.flushReset();
    const cur = st ? surfacesFor(sp.id, panel.pages) : null;
    const tab = st && !st.flushReset ? (cur.tabs.find(t => t.id === cur.active) ?? null) : null, key = tabKey(tab);
    const file = tab?.folder ? null : tab?.path ?? null, folder = tab?.folder ? tab.path ?? "" : null;
    if (st && (st.seen !== key || st.file !== file || st.folder !== folder)) {
      // Bind the tab, its cached preview and tree selection before drawing. Only the work that needs the host waits.
      st.seen = key;
      if (file) this.showPreview(st, file, tab);
      else { st.file = null; st.view = null; st.folder = folder; st.trail = tab?.trail ?? folder; }
      const path = file ?? folder;
      if (path !== null) { this.clearSearch(st); st.focus = path || null; }
      const latest = this.select(st, path || null);
      st.pick = path === null ? null : { latest, focus, queued: false };
      this.changed(st);
    }
    // After the tab is bound: a file it just began to show is something unread.
    const awake = st && this.works(st, true) ? st : null, returning = awake !== this.awake;
    if (returning) { this.sleep(); this.awake = awake; }
    const pick = awake?.pick;
    if (pick && !pick.queued) {
      pick.queued = true;
      cx.timer.after(0, (cx) => {
        pick.queued = false;
        if (st.pick !== pick || !this.going(st)() || tabKey(activeTab(st.id)) !== key) return;
        st.pick = null;
        if (file) this.loadPreview(st, file, cx);
        // A later tree move, too, owns the selection and any scroll or focus it requested.
        if (pick.latest()) this.reveal(st, file ?? folder, cx, pick.focus);
      });
    }
    if (returning && awake?.root) {
      if (!awake.entries.has("") && !awake.errors.has("")) {
        const go = this.going(awake);
        cx.timer.after(TREE_WAIT, cx => {
          if (!go() || awake.entries.has("") || awake.errors.has("")) return;
          awake.treeWaiting = true; cx.notify();
        });
      }
      this.recheck(awake, cx, true);
    }
    return st;
  }

  sleep() {
    if (this.awake) { this.awake.loading.clear(); this.awake.expanding = false; this.awake.refresh = null; this.awake.treeWaiting = false; }
    this.awake = null; this.gen++;
  }

  inPanel() { const p = panelState(); return p.open && p.page === "files"; }
  shown() { return this.inPanel() && Boolean(window()?.active); }
  // What `st` draws as waiting and only a read fills: its first tree, a file still loading.
  unread(st) { return st.refreshed === undefined || Boolean(st.file && (!st.view || st.view.loading)); }
  // In the panel, with the window in front or something unread: a window behind gets that one read and no refresh (poll).
  works(st, inPanel = this.inPanel()) { return inPanel && (Boolean(window()?.active) || this.unread(st)); }
  // Whether what started now may go on: `st` still the one worked for and in view, without having gone out of it since. It
  // asks the layout itself, as sync sees a hide only at its next tick; one it finds puts the page to sleep, so showing again
  // reads again.
  going(st) {
    const gen = this.gen;
    return () => {
      if (this.gen !== gen || this.awake !== st || !this.live(st)) return false;
      if (this.works(st) && spaces().find((s) => s.active)?.id === st.id) return true;
      this.sleep();
      return false;
    };
  }
  // A ticket (model.js) that also lapses once `st` stops showing.
  fresh(st, kind) { const t = ticket(st, kind), go = this.going(st); return () => t() && go(); }
  live(st) { return this.states.get(st.id) === st; }
  changed(st) { st.version++; st.rows = null; }

  // Whether what the folder's rows draw moved; `quiet`, a poll's, shows no loader.
  async list(st, rel, quiet = false) {
    const fresh = this.fresh(st, `list:${rel}`), dir = join(st.root, rel);
    if (!fresh()) return false;
    if (!quiet) st.loading.add(rel);
    const drawn = () => JSON.stringify([st.entries.get(rel), st.errors.get(rel), st.entries.get(rel)?.map(e => st.ignored.has(join(rel, e.name)))]);
    const before = drawn();
    const inIgnored = [rel, ...ancestors(rel)].some((p) => p && st.ignored.has(p));
    const [r, ig] = await Promise.all([
      limited(fresh, () => exec("sh", ["-c", LIST, "files", dir], { on: st.on })).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) })),
      // Asked in the folder itself, so Git answers for the repository it's in, a clone inside the space's folder too, as T3's;
      // in none, it says nothing is ignored.
      !inIgnored ? limited(fresh, () => exec("sh", ["-c", IGNORED, "files", dir, ""], { cwd: dir, on: st.on })).catch(() => null) : null,
    ]);
    if (!fresh()) return false;
    if (r.code !== 0) {
      // Why, for the folder's row to say on hover: what the shell or the host said.
      st.errors.set(rel, r.stderr?.trim() || `Listing it ended with code ${r.code}.`);
    } else {
      const entries = parseListing(r.stdout);
      st.entries.set(rel, entries);
      st.errors.delete(rel);
      if (ig) {
        markIgnored(st.ignored, rel, entries, new Set([...parseIgnored(ig.stdout)].map((name) => join(rel, name))));
      }
    }
    const moved = st.loading.delete(rel) || drawn() !== before;
    if (moved) this.changed(st);
    return moved;
  }

  poll(cx) {
    const st = this.awake;
    if (!st || !window()?.active || st.git === undefined || st.expanding) return;
    const every = Math.min(SLOWEST, Math.max(st.on ? REMOTE_EVERY : LOCAL_EVERY, 10 * (st.took ?? 0)));
    if (Date.now() - (st.refreshed ?? 0) >= every) this.recheck(st, cx, false, true);
  }

  // One batch per space while it shows. A new visibility period can start fresh even when old execs have yet to finish.
  recheck(st, cx, returning = false, quiet = false) {
    const go = this.going(st);
    if (!go() || st.refresh?.some(task => !task.is_done())) return;
    const readingPick = Boolean(st.pick); // The just-selected tab will load its own preview after the draw.
    const tasks = st.refresh = [], track = task => { if (task) tasks.push(task); };
    track(cx.spawn(async (cx) => {
      if (!go()) return;
      if (st.git === undefined) {
        const top = await exec("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd: st.root, on: st.on }).catch(() => null);
        if (!go()) return;
        const [dir, prefix] = top?.code === 0 ? top.stdout.split("\n") : [];
        st.git = dir ? { top: dir, prefix: prefix ?? "" } : null;
      }
      const began = Date.now();
      const shown = ["", ...st.expanded].filter(p => p === "" || ancestors(p).every(a => st.expanded.has(a)));
      const firstTree = !st.entries.has("") && !st.errors.has("");
      let moved = false;
      await Promise.all(shown.map(async p => {
        if (await this.list(st, p, quiet)) moved = true;
        // A restored tree can already show its first rows or its root error while children are still listing.
        if (p === "" && firstTree && shown.length > 1 && go()) cx.notify();
      }));
      if (!go()) return;
      st.refreshed = Date.now(); st.took = st.refreshed - began; st.paths = null;
      if (moved || !quiet) cx.notify();
      if (st.query) track(this.find(st, st.query, cx, quiet));
      // Images are copied on selection. Returning also restores a preview that didn't finish or was evicted.
      if (!readingPick && st.file && (kindOf(st.file) !== "image" || returning && !st.view?.image)) track(this.loadPreview(st, st.file, cx, true));
    }));
  }

  toggle(st, path, cx) {
    this.supersedeReveal(st);
    ticket(st, "expand"); st.expanding = false; st.expandAll = false;
    const row = this.rows(st).find(r => r.path === path), top = row?.top ?? path;
    const chain = [...new Set([top, ...ancestors(path).filter(p => p.startsWith(`${top}/`)), path])];
    if (st.query.trim()) {
      st.searchClosed ??= new Set();
      if (row?.open) st.searchClosed.add(top); else for (const p of chain) st.searchClosed.delete(p);
      this.changed(st); cx.notify(); return;
    }
    if (st.expanded.has(path)) for (const p of chain) st.expanded.delete(p);
    else {
      for (const p of chain) st.expanded.add(p);
      // A folder holding just a folder opens with it, as the tree shows them as one row.
      const go = this.fresh(st, "expand");
      cx.spawn(async (cx) => {
        for (let p = path, kids; p && go(); p = kids?.length === 1 && kids[0].dir ? join(p, kids[0].name) : null) {
          await this.list(st, p);
          if (!go()) return;
          kids = st.entries.get(p);
          if (kids?.length === 1 && kids[0].dir) st.expanded.add(join(p, kids[0].name));
        }
        if (!go()) return;
        this.changed(st);
        cx.notify();
      });
    }
    this.changed(st);
    cx.notify();
  }

  // Opens the folders down to `path` (a file's, or a folder lit until the next click) and brings its row into view; `focus`,
  // the person went there from the tree or the breadcrumbs, so the tree takes the keyboard.
  reveal(st, path, cx, focus = false) {
    const parents = ancestors(path), latest = this.select(st, path || null);
    st.focus = path || null;
    this.changed(st);
    const visible = this.going(st), tab = tabKey(activeTab(st.id));
    // The tab can change before Files is drawn again. The ticket also covers moves within the same tab.
    const go = () => latest() && visible() && tabKey(activeTab(st.id)) === tab;
    cx.spawn(async (cx) => {
      for (const p of parents) {
        if (!go()) return;
        if (!st.entries.has(p)) await this.list(st, p);
      }
      if (!go()) return;
      for (const p of parents) st.expanded.add(p);
      this.changed(st);
      const id = `t3-files-tree-${st.id}`;
      if (path) revealRow(this, id, path); else this.scrollTop = { ...this.scrollTop, [id]: 0 };
      if (focus) this.treeHandle.focus();
      cx.notify();
    });
    cx.notify();
  }

  // A file shown from a command or breadcrumb menu: the search cleared, the file open, the tree on it.
  pick(st, path, cx, focus = false) {
    this.clearSearch(st);
    if (this.search.value()) this.search.set_value("");
    this.open(st, path, cx);
    this.reveal(st, path, cx, focus);
  }

  // Selects the preview using memory only: safe during a draw, even when the file has never been read.
  showPreview(st, rel, tab) {
    const kept = st.previews.get(rel);
    st.file = rel; st.fileBorn = tab?.born; st.folder = null; st.trail = null;
    st.view = kept && kept.born === tab?.born ? kept.view : { loading: true };
  }

  open(st, rel, cx) {
    st.flushReset?.();
    openFile(rel);
    // Opened here: what the panel shows now is this, not a pick to answer.
    const tab = activeTab(st.id);
    st.seen = tabKey(tab); st.pick = null;
    this.showPreview(st, rel, tab);
    this.changed(st);
    cx.notify();
    return this.loadPreview(st, rel, cx);
  }

  // Use the selected preview or read it; `again` checks for changes without replacing identical text.
  loadPreview(st, rel, cx, again = false) {
    const pending = this.fresh(st, "file"), id = `file:${rel}`, born = st.fileBorn, abs = join(st.root, rel), kind = kindOf(rel);
    // A close or tab switch can reach the panel before Files syncs. Polling still reads for the instance Files was showing.
    const fresh = () => {
      if (!pending() || st.file !== rel) return false;
      const tab = activeTab(st.id);
      return tab?.id === id && tab.born === born && !tab.folder;
    };
    if (!fresh()) return;
    if (!again && kind !== "image" && !st.view.loading) {
      if (st.view.text !== undefined && !st.view.code && (kind === "text" || shared(KEY.markdown) === "code")) {
        this.editor(st.view, rel, this.fits(st.view)); cx.notify();
      }
      // Plain, picked again: colored now, as it's opened.
      else if (st.view.code && st.view.lang && !st.view.colored && this.fits(st.view)) {
        st.view.scrolled = false; this.editor(st.view, rel, true); cx.notify();
      }
      this.keepPreview(st, rel, st.view); return;
    }
    return cx.spawn(async (cx) => {
      if (!fresh()) return;
      const view = await this.read(st, abs, rel, kind, fresh).catch(() => ({ problem: "This file can't be read." }));
      if (view?.problem) view.failed = failedRead(view.problem);
      if (!view) return;
      if (!fresh()) { this.releasePreview(view); return; }
      const old = st.view;
      if (again && old && (view.text !== undefined ? view.text === old.text : view.problem && view.problem === old.problem)) return;
      if (old?.image && old.image !== view.image) this.uncache(old.image);
      // Asked to color, or scrolled while plain: still so for its new text, until it's opened again.
      view.force = again && old?.force; view.scrolled = again && old?.scrolled;
      if (view.text !== undefined && (kind === "text" || shared(KEY.markdown) === "code")) this.editor(view, rel, (!old?.code || this.small(view)) && this.fits(view));
      if (old?.code) old.code.release();
      st.view = view; this.keepPreview(st, rel, view);
      // Rewritten: colored again only once it holds, so an agent writing it stalls the window once, not every read.
      if (again && this.wantsColor(view)) this.colorLater(st, view, SETTLED, cx);
      cx.notify();
    });
  }

  releasePreview(view) { view?.code?.release(); if (view?.image) this.uncache(view.image); }

  keepPreview(st, rel, view) {
    st.previews.delete(rel); st.previews.set(rel, { born: st.fileBorn, view });
    for (const [path, kept] of [...st.previews].slice(0, -3)) { this.releasePreview(kept.view); st.previews.delete(path); }
  }

  /** @returns {Promise<any>} */
  async read(st, abs, rel, kind, fresh) {
    let size = null;
    if (st.on) {
      const p = await exec("sh", ["-c", PROBE, "probe", abs], { on: st.on });
      if (!fresh()) return null;
      if (p.code !== 0) return { problem: "This file can't be read." };
      const [bytes, nuls] = p.stdout.trim().split(" ").map(Number);
      size = bytes;
      if (kind !== "image" && bytes > TEXT_MAX) return { problem: "This file is larger than 1 MB, too large to preview." };
      if (kind !== "image" && nuls > 0) return { problem: "This is a binary file, so there's no text to show." };
    }
    if (kind === "image") {
      if (st.on && size > REMOTE_IMAGE) return { problem: `This image is larger than 512 KB, too large to bring over from ${st.on}.` };
      lastImage = Math.max(Date.now(), lastImage + 1);
      const name = `${CACHE}/${lastImage}-${nameOf(rel).replace(/[^\w.-]/g, "_")}`, dest = `${appHome()}/${name}`;
      await fs.mkdir(`${appHome()}/${CACHE}`, { recursive: true }).catch(() => null);
      if (!fresh()) return null;
      if (st.on) {
        const r = await exec("sh", ["-c", 'base64 < "$1"', "image", abs], { on: st.on, timeout: 60000 });
        if (!fresh()) return null;
        if (r.code !== 0) return { problem: "This image can't be read." };
        await fs.writeFile(dest, Buffer.from(r.stdout.replace(/\s+/g, ""), "base64"));
      } else {
        const r = await exec("cp", [abs, dest]);
        if (r.code !== 0) return { problem: "This image can't be read." };
      }
      if (!fresh()) { await fs.unlink(dest).catch(() => null); return null; }
      this.cached.add(name);
      return { image: name };
    }
    let text;
    try { text = await readTextFile(abs, { on: st.on }); }
    catch (e) { return { problem: readProblem(e) }; }
    if (text === null) return { problem: "This file isn't there anymore." };
    if (st.on && text.includes("\uFFFD")) return { problem: "This file isn't UTF-8 text, so there's nothing to show." };
    return { text };
  }

  uncache(name) {
    this.cached.delete(name);
    fs.unlink(`${appHome()}/${name}`).catch(() => null);
  }

  // The view's code, wrapped as this page's Wrap choice says (store.js), which it notes: the editor takes it only when made.
  // Colored if `color` and it has a language; else plain, for colorLater. Its old editor goes.
  editor(view, rel, color) {
    const t = theme(), old = view.code, font = /** @type {string} */ (settings().font_family);
    view.wrap = wrapLines(); view.lang = languageOf(nameOf(rel));
    view.colored = Boolean(view.lang) && color;
    view.style = editorStyle(t, font);
    view.code = EditorState.new({ language: view.colored ? view.lang : undefined, value: view.text, readonly: true, soft_wrap: view.wrap, font_family: font, font_size: 12,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
    old?.release();
  }

  fits(v) { return Boolean(v.force || v.text.length <= AUTO_MAX); }
  // Colored at once even where plain would do: a few ms.
  small(v) { return v.text.length <= SYNC_MAX; }
  // Plain code to color once left alone: not once scrolled, as the colored editor would start at the top.
  wantsColor(v) { return Boolean(v?.code && v.lang && !v.colored && !v.scrolled && this.fits(v)); }

  // Colored `ms` after the last call, if it's still what shows; else render asks again once it does.
  colorLater(st, view, ms, cx) {
    const stamp = view.stamp = (view.stamp ?? 0) + 1;
    view.waiting = true;
    cx.timer.after(ms, (cx) => {
      if (view.stamp !== stamp) return;
      view.waiting = false;
      if (st.view !== view || this.current() !== st || !this.shown() || !this.wantsColor(view) || view.wrap !== wrapLines()) return cx.notify();
      this.editor(view, st.file, true);
      cx.notify();
    });
  }

  // Every term, case aside, ranked (model.js rankPaths): over the folder's whole list here, on the machine itself elsewhere. The words go in
  // with what they found (st.found), so results never show under another search's words; words not searched yet show as being searched.
  find(st, query, cx, quiet = false) {
    query = query.slice(0, 256);
    this.setQuery(st, query);
    const words = terms(query), fresh = this.fresh(st, "search");
    if (!quiet) { this.changed(st); cx.notify(); }
    if (!words.length || !fresh()) return;
    return cx.spawn(async (cx) => {
      await cx.sleep(200);
      if (!fresh()) return;
      const done = (found) => {
        const next = { query, ...found };
        if (quiet && JSON.stringify(next) === JSON.stringify(st.found)) return;
        st.found = next; this.changed(st); cx.notify();
      };
      let found, more = false;
      if (st.on) {
        const r = await exec("sh", ["-c", REMOTE_SEARCH, "search", query], { cwd: st.root, on: st.on }).catch(() => null);
        if (!fresh()) return;
        if (!r || r.code !== 0) return done({ error: "Files can't be searched. Click to retry." });
        found = r.stdout.split("\n").filter(Boolean);
        more = found.length >= REMOTE_MAX;
      } else {
        if (!st.paths) {
          const r = st.git
            ? await exec("git", [...GIT, "ls-files", "-co", "--exclude-standard", "-z"], { cwd: st.root }).catch(() => null)
            : await exec("sh", ["-c", "find . -name .git -prune -o -type f -print | sed 's|^\\./||' | head -n 200000"], { cwd: st.root }).catch(() => null);
          if (!fresh()) return;
          if (!r || r.code !== 0) return done({ error: "Files can't be searched. Click to retry." });
          st.paths = r.stdout.split(st.git ? "\0" : "\n").filter(Boolean);
          st.lower = st.paths.map((p) => p.toLowerCase());
          st.last = null;
        }
        const from = narrows(query, st.last?.query) ? st.last.idx : null;
        const idx = await filterPaths(st.lower, words, from, () => cx.sleep(0), fresh);
        if (!idx) return;
        st.last = { query, idx };
        found = idx.map((i) => st.paths[i]);
      }
      const ranked = await rankPaths(found, words, RESULTS, () => cx.sleep(0));
      if (!fresh()) return;
      done({ results: ranked.map(path => ({ path })), total: found.length, more });
    });
  }

  setQuery(st, query) {
    if (st.query === query) return;
    this.supersedeReveal(st); st.searchClosed = new Set(); ticket(st, "expand"); st.expanding = false; st.expandAll = false;
    st.query = query;
  }

  clearSearch(st) {
    this.setQuery(st, ""); st.found = null;
  }

  // Draw the model's words now. Updating the native field waits until after the draw and uses the latest space and query.
  syncSearch(st, cx) {
    if (this.search.value() === st.query || this.searchQueued) return;
    this.searchQueued = true;
    cx.timer.after(0, cx => {
      this.searchQueued = false;
      const current = this.inPanel() && this.current();
      if (!current || this.search.value() === current.query) return;
      this.search.set_value(current.query); cx.notify();
    });
  }

  found(st) { return st.query.trim() && st.found?.query === st.query ? st.found : null; }

  // The menus' place: the space and tab they act on (menus.js closes one once they don't show).
  source(st) { return { space: st.id, tab: spaces().find(s => s.id === st.id)?.tabs.find(t => t.active)?.id, root: st.root, on: st.on }; }

  // A tree row's menu, at the pointer (or, from the keys, where the app puts one, its first row lit).
  rowMenu(st, path, keys = false) {
    const agent = terminalFor(st.id), editors = (knownTargets() ?? this.targets).filter(name => name !== "Finder");
    const n = rowItems({ remote: Boolean(st.on), platform: window()?.platform, agent, editors }).length;
    openMenu("row", { height: 8 + n * MENU_ROW }, { source: this.source(st), path, agent: agent ? { terminal: agent.terminal } : null, editors }, keys);
    this.opened = { id: `row:${path}`, at: Date.now() };
  }

  // A breadcrumb: the person's own move, so the tree takes the keyboard once it's there.
  navigate(st, path, cx) {
    st.flushReset?.();
    if (path && path === st.trail && path !== st.folder) { this.pick(st, path, cx, true); return; }
    navigateFolder(path, st.trail ?? st.file ?? path, Boolean(st.file));
    this.sync(cx, true);
  }

  rows(st) {
    if (st.rows) return st.rows;
    let rows;
    const results = this.found(st)?.results;
    if (results) {
      const kids = pathEntries(results);
      rows = treeRows(p => sortEntries(kids.get(p) ?? []), p => !st.searchClosed?.has(p), true);
    }
    else rows = treeRows(folderEntries(st), p => st.expanded.has(p), true);
    st.index = treeIndex(rows);
    return st.rows = rows;
  }

  // This space's reveal ticket and queued scroll live only for this run.
  supersedeReveal(st) {
    const id = `t3-files-tree-${st.id}`;
    if (this.treeReveal[id] !== undefined) revealRow(this, id, undefined);
    return ticket(st, "reveal");
  }

  select(st, path) { st.selected = path; return this.supersedeReveal(st); }

  /** @param {any} state */
  control(t, id, icon, label, press, state = {}) {
    const el = ghostButton(this, t, id, { icon: `${MOD}/icons/${icon}.svg`, label, act: press, surface: "chrome", ...state });
    const trigger = state.disabled ? div().flex_none().child(el).on_hover(glow(this, id)) : stop(this, t, id, el, 8);
    return tip(this, t, id, label, trigger);
  }

  // A row clicked or picked by the keys: lit, a file opened, a folder opened or closed.
  chooseRow(st, row, cx) {
    this.select(st, row.path); st.focus = row.path;
    if (row.dir) this.toggle(st, row.path, cx);
    else {
      if ((this.size?.width ?? 800) < NAV_NARROW) this.narrowNav = false;
      this.open(st, row.path, cx);
    }
    cx.notify();
  }

  render(cx) {
    if (props()?.files) return menuView(this);
    const t = theme(), all = spaces(), sp = all.find((s) => s.active);
    if (!sp) return div().id("t3-files").size_full();
    const ps = panes();
    const st = this.sync(cx, false, all, ps, true) ?? this.stateFor(sp, ps, cx, true);
    // Lines or style changed: the editor made again, just after this draw, as an editor can't be made in one.
    const v = st.view, style = editorStyle(t);
    if (v?.code && (v.wrap !== wrapLines() || v.style !== style)) cx.timer.after(0, (cx) => {
      if (st.view !== v || !v.code || (v.wrap === wrapLines() && v.style === editorStyle())) return;
      this.editor(v, st.file, this.small(v) && this.fits(v));
      cx.notify();
    });
    // Plain code shown: colored once left alone. Behind, not asked: a refresh draws it again once it's in front.
    else if (!v?.waiting && this.wantsColor(v) && this.shown()) this.colorLater(st, v, IDLE, cx);
    this.syncSearch(st, cx);
    const width = this.size?.width ?? 800, nav = navShown(width, this.navOpen, this.narrowNav);
    return focusRoot(this, v_flex().id("t3-files").relative().size_full().min_h(0).text_color(t.foreground).text_size(13)
      .track_focus(this.handle).on_mouse_down("left", () => this.handle.focus())
      .on_size_change((size, cx) => { this.size = { width: size.width / zoom(), height: size.height / zoom() }; cx.notify(); })
      .when(Boolean(st.file) || st.folder !== null, el => el.child(this.toolbar(st, t)))
      .child(div().flex_1().min_h(0).child(st.file ? withNav(t, "t3-files", width, { content: this.content(st, t), head: this.searchHead(st, t), list: this.tree(st, t), open: nav, handle: this.navHandle })
        : v_flex().size_full().min_h(0).child(treeHead("t3-files-head", this.searchHead(st, t))).child(div().flex_1().min_h(0).child(this.tree(st, t))))));
  }

  // 32 high, not T3's 40, so its centre is the work column's pane header's (specs/files.md); its controls centred, as Review's bar,
  // so Tree stays put between the pages.
  toolbar(st, t) {
    const width = this.size?.width ?? 800, nav = navShown(width, this.navOpen, this.narrowNav);
    const md = kindOf(st.file ?? "") === "markdown", code = shared(KEY.markdown) === "code";
    const parts = (st.trail ?? st.file)?.split("/").filter(Boolean) ?? [], current = st.folder ?? st.file;
    const crumb = (label, path, last) => {
      // The root's words sit where Review's scope button has them, so switching pages doesn't move the first letter (t3-tokens「规则」R1).
      const id = `crumb-${path}`, el = div().id(id).flex_none().max_w(160).truncate().px(2).when(path === "", el => el.pl(10)).rounded(4).text_color(last ? t.foreground : t.dim).when(last, el => el.font_medium())
        .when(!last, el => el.cursor_pointer().role("button").accessibility_label(`Go to ${label}`).hover(s => s.text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.navigate(st, path, cx)))
        .child(label);
      return last ? el : stop(this, t, id, el, 4);
    };
    // A folder's menu (menus.js), under its ›, its left edge with it; on while it's open, a second press closes it (trigger.js).
    const separator = path => { const id = `browse-${path}`, on = popupOpen(this, id, MENU_CLOSED);
      return stop(this, t, id, opener(this, { id, closed: MENU_CLOSED, onOpen: (b) => {
        openMenu("folder", { height: FOLDER_H, ...hang(b, MENU_W, { align: "start" }) }, { source: this.source(st), dir: path, file: st.file }, !b);
      } })(div().id(id).w(16).h(20).mx(2).rounded(4).flex_none().flex().items_center().justify_center().cursor_pointer()
        .when(on, s => s.bg(tint(t, "chrome", true))).when(!on, el => el.hover(s => s.bg(tint(t, "chrome", false)))))
      .child(svg(`${MOD}/icons/chevron-right.svg`).size(14).text_color(on ? t.foreground : t.dim)).role("button").accessibility_label(`Browse ${path || nameOf(st.root)}`), 4); };
    return h_flex().id("t3-files-toolbar").h(32).flex_none().px(12).gap(8).items_center()
        .child(h_flex().id("t3-files-breadcrumbs").flex_1().min_w(0).overflow_x_scroll().bg("#00000000").items_center().text_size(12)
          .when(Boolean(st.root), (el) => el.child(crumb(nameOf(st.root.replace(/\/$/, "")) || st.root, "", current === "")))
          .children(parts.flatMap((part, i) => [separator(parts.slice(0, i).join("/")), crumb(part, parts.slice(0, i + 1).join("/"), parts.slice(0, i + 1).join("/") === current)])))
        .child(this.openControl(st, t))
        .child(h_flex().id("t3-files-switches").flex_none().gap(GROUP_GAP).items_center()
          .child(this.control(t, "t3-files-render-mode", md && !code ? "code-xml" : "eye", md ? code ? "Show preview" : "Show code" : "Preview is not available for this file", cx => {
            if (!code && st.view?.text !== undefined && !st.view.code) this.editor(st.view, st.file, this.fits(st.view));
            setShared(KEY.markdown, code ? "preview" : "code"); cx.notify();
          }, { on: md && !code, disabled: !md, size: "sm", iconSize: 14 }))
          // Wrap or scroll long lines, this page's own choice.
          .child(this.control(t, "t3-files-wrap", "text-wrap", st.view?.code && (!md || code) ? wrapLines() ? "Disable word wrap" : "Enable word wrap" : "Word wrap is only available in code", (cx) => { setWrapLines(!wrapLines()); cx.notify(); }, { on: wrapLines(), disabled: !st.view?.code || md && !code, size: "sm", iconSize: 14 }))
          .child(this.control(t, "t3-files-nav-toggle", "folder-tree", !st.file ? "The file tree is always visible for folders" : nav ? "Hide the file tree" : "Show the file tree", cx => {
            if (width < NAV_NARROW) this.narrowNav = !nav;
            else { this.navOpen = !this.navOpen; setNavOpen(this.navOpen); }
            cx.notify();
          }, { on: !st.file || nav, disabled: !st.file, size: "sm", iconSize: 14 })));
  }

  // T3's OpenInPicker in its header, outlined: the app's icon opens the file or folder there; ⌄ picks the app (menus.js,
  // open-in.js's list, Details' too), its menu's right edge with the pair's.
  openControl(st, t) {
    const names = knownTargets() ?? this.targets, target = names.includes(shared(KEY.openTarget)) ? shared(KEY.openTarget) : "Finder", available = !st.on && window()?.platform === "macos";
    const id = "t3-files-open-in", moreId = "t3-files-open-more";
    const hover = key => (over, cx) => { if (over) this.hot = key; else if (this.hot === key) this.hot = null; cx.notify(); };
    const hot = this.hot === id || within(this, [id]) ? "main" : this.hot === moreId || within(this, [moreId]) ? "more" : null;
    // The keyboard walks only an enabled half.
    const kept = (key, el) => available ? stop(this, t, key, el, 8) : el;
    return split(t, { id: "t3-files-open-group", mainId: id, moreId, chevron: `${MOD}/icons/chevron-down.svg`, size: "xs", surface: "chrome", hot, on: popupOpen(this, moreId, MENU_CLOSED), disabled: !available, label: `Open in ${target}`, moreLabel: "Choose application" },
      main => tip(this, t, id, available ? `Open in ${target}` : "Local applications cannot open a remote file", kept(id, main.child(this.targetIcon(target, t, 14)).on_hover(hover(id))
        .when(available, el => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); launch(this.source(st), st.file ?? st.folder, target, rootOkay); })))),
      more => kept(moreId, more.on_hover(hover(moreId)).when(available, opener(this, { id: moreId, closed: MENU_CLOSED, onOpen: (b, cx) => {
        openMenu("open-in", { height: openInHeight(names), ...hang(b, MENU_W) }, { source: this.source(st), targets: names }, !b);
        cx.spawn(async cx => { this.targets = await installedTargets(); cx.notify(); });
      } }))));
  }

  targetIcon(name, t, size = 16) { return targetIcon(MOD, name, t, size); }

  // The file: Preview or Code for Markdown, the code, an image or why there's none. Only drawn with a file open.
  content(st, t) {
    const v = st.view, md = kindOf(st.file ?? "") === "markdown", code = shared(KEY.markdown) === "code";
    return div().id("t3-files-content").size_full().min_h(0).min_w(0).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(!v || v.loading ? loadingState(MOD, t, "t3-files-loading", "Loading the file…")
          // A file there's nothing to show of says why, as an empty page, with T3's Try again and a way to it in the tree.
          : v.problem ? v_flex().id("t3-files-problem").size_full().p(24).gap(12).items_center().justify_center().text_center().text_size(12).role("alert")
            .child(div().text_color(t.ansi1).child(v.problem))
            .child(div().max_w_full().whitespace_normal().child(st.file)).child(div().max_w_full().whitespace_normal().text_color(t.dim).child(st.root))
            .child(h_flex().gap(4)
              .child(this.control(t, "t3-files-retry-file", "refresh-cw", "Try reading the file again", cx => { st.view = { loading: true }; cx.notify(); this.loadPreview(st, st.file, cx, true); }))
              .child(this.control(t, "t3-files-locate", "folder-tree", "Locate the file in Files", cx => {
                if ((this.size?.width ?? 800) < NAV_NARROW) this.narrowNav = true;
                else { this.navOpen = true; setNavOpen(true); }
                this.reveal(st, st.file, cx, true);
              })))
          : v.image ? div().size_full().p(16).flex().items_center().justify_center().child(image(v.image).max_w_full().max_h_full())
          // The page's edge (t3-tokens「规则」R1), not T3's px-6.
          : md && !code ? div().id("t3-files-md").size_full().overflow_y_scrollbar().px(12).py(16).child(TextView.markdown(`t3-files-md-${st.id}-${st.file}`, v.text).selectable(true).scrollable(false).text_size(14))
          // Laid out at the width its room last held (nav-column.js holdWidth), cut off or short of it while the room moves.
          : v.code && v.lang && !v.colored && !this.fits(v) ? v_flex().size_full().min_h(0)
            .child(noticeBar(t, "t3-files-highlight", `Syntax highlighting is off for files over ${AUTO_MAX / 1024} KB.`, t.ansi3, "anyway", "Highlight anyway", (cx) => { v.force = true; this.editor(v, st.file, true); cx.notify(); }, this))
            .child(div().flex_1().min_h(0).child(this.codeView(v.code, v)))
          : v.code ? this.codeView(v.code, v)
          : div());
  }

  codeView(code, v) {
    const hold = this.codeHold;
    return div().id("t3-files-code").size_full().min_w(0).overflow_hidden()
      // Scrolled while plain: left so until opened again.
      .on_scroll_wheel(() => { if (!v.colored) v.scrolled = true; })
      .on_size_change((size, cx) => {
        const width = size.width / zoom();
        if (Math.abs(width - (hold.want ?? hold.at ?? -1)) < 1) return;
        holdWidth(hold, width, (ms, f) => cx.timer.after(ms, f));
        cx.notify();
      })
      // Always at the held width once known: switching to w_full lays the file out again at every step of a drag.
      .child(Editor.new(code).h_full().when(hold.at != null, (el) => el.w(hold.at)).when(hold.at == null, (el) => el.w_full()));
  }

  // The column's head: the search, as T3's ghost InputGroup, and Collapse all / Expand all. Its keys are the results'.
  searchHead(st, t) {
    this.rows(st);
    const folders = st.index.folders;
    // t3-tokens「规则」P3.
    return h_flex().id("t3-files-search").flex_1().min_w(0).h_full().gap(8).items_center()
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.find(st, "", cx); this.search.set_value(""); this.treeHandle.focus();
        cx.stop_propagation();
        cx.notify();
      })
      .child(this.control(t, "t3-files-refresh", "refresh-cw", "Refresh files", cx => this.recheck(st, cx)))
      // A tab stop as every control is; Enter or Space on it goes into the field.
      .child(stop(this, t, "t3-files-search-field", div().id("t3-files-search-field").relative().flex_1().min_w(0).h(28).px(9).rounded(6).border_1().border_color(this.searchFocused ? t.accent : "#00000000")
        .when(Boolean(this.searchFocused), el => el.bg(t.background))
        .on_mouse_down("left", (_e, cx) => { this.search.focus(); cx.stop_propagation(); })
        .child(this.search.value() === st.query ? Input.new(this.search).w_full().h_full().text_size(12).text_color(t.foreground).accessibility_label("Search files")
          : div().h_full().flex().items_center().truncate().text_size(12).text_color(st.query ? t.foreground : t.dim).child(st.query || "Search files"))
        .when(Boolean(this.searchFocused), el => el.child(div().id("t3-files-search-ring").absolute().inset_0().rounded(6).border(3).border_color(alpha(t.accent, "3d")))), 6, { enter: () => this.search.focus() }))
      .when(folders > 0, el => el.child(this.control(t, "t3-files-fold-all", this.allExpanded(st) ? "chevrons-down-up" : "chevrons-up-down", this.allExpanded(st) ? "Collapse all" : "Expand all", cx => this.foldAll(st, cx))));
  }

  // Collapse all while any folder is open; else open every folder, Git-ignored ones aside, EXPAND_MAX at most.
  allExpanded(st) { this.rows(st); return Boolean(st.expandAll || st.index.allExpanded); }

  foldAll(st, cx) {
    this.supersedeReveal(st);
    const collapse = this.allExpanded(st);
    st.expandAll = !collapse;
    const go = this.fresh(st, "expand"); // Collapse invalidates the in-flight expansion before any awaited read can reopen a folder.
    st.expanding = !collapse;
    const results = this.found(st)?.results;
    if (results) { st.expanding = false; st.searchClosed = collapse ? new Set([...pathEntries(results).keys()].filter(Boolean)) : new Set(); this.changed(st); cx.notify(); return; }
    if (collapse) { st.expanded.clear(); this.changed(st); cx.notify(); return; }
    cx.notify();
    cx.spawn(async (cx) => {
      const queue = [""];
      for (let n = 0; queue.length && n < EXPAND_MAX && go();) {
        const batch = queue.splice(0, Math.min(4, EXPAND_MAX - n));
        n += batch.length;
        await Promise.all(batch.map(async rel => {
          if (!go()) return;
          if (!st.entries.has(rel)) await this.list(st, rel);
          if (!go()) return;
          if (rel) st.expanded.add(rel);
          for (const e of st.entries.get(rel) ?? []) if (e.dir && !st.ignored.has(join(rel, e.name))) queue.push(join(rel, e.name));
        }));
      }
      if (!go()) return;
      st.expanding = false;
      this.changed(st);
      cx.notify();
    });
  }

  // A folder that couldn't be listed, at its row's end: `ansi1` words (t3-tokens: the destructive color is text only), the reason
  // on hover; a click reads it again, and doesn't open or close it.
  retryMark(st, t, path, retry) {
    const id = `t3-files-retry-${path}`;
    return tip(this, t, id, st.errors.get(path), div().id(id).flex_none().text_size(12).text_color(t.ansi1).cursor_pointer().role("button")
      .accessibility_label("Can't list this folder. Retry").child("Can't list · Retry").on_hover(glow(this, id))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); retry(path, cx); }), { below: true });
  }

  // The folder's tree, as T3's: a click opens a file or a folder; the keys move a ring, ↵ opens what it's on. The ring shows
  // only once the keys move in it (focus-visible), not for a click.
  tree(st, t) {
    if (!st.root) return div().p(8).text_size(12).text_color(t.dim).child("This space has no folder.");
    const retry = (path, cx) => cx.spawn(async (cx) => { await this.list(st, path); cx.notify(); });
    // The top folder unread: nothing else to draw, so its error is the page's. Any other says so on its own row (draw).
    if (st.errors.has("") && !st.entries.has("")) return div().id("t3-files-retry-").p(16).text_size(12).text_color(t.ansi1).cursor_pointer()
      .child("This folder can't be listed. Click to retry.").on_click((_e, cx) => retry("", cx));
    const found = this.found(st);
    if (found?.error) return div().p(16).text_size(12).text_color(t.ansi1).cursor_pointer().on_click((_e, cx) => this.find(st, st.query, cx)).child(found.error);
    if (st.query.trim() && !found || !st.entries.has("") && st.treeWaiting) return div().id("t3-files-tree-loading").px(12).py(4).text_size(12).text_color(t.dim).child("Loading files…");
    if (!st.entries.has("")) return div();
    const rows = this.rows(st);
    if (!rows.length) return st.query.trim() ? div().id("t3-files-no-matches").px(12).py(16).text_size(12).text_color(t.dim).child("No matching files.") : div();
    const ringed = this.treeHandle.is_focused() && this.treeKeys ? st.index.at.get(st.focus ?? st.file) ?? -1 : -1, selected = st.index.at.get(st.selected) ?? -1;
    const draw = (r, i) => {
      let label;
      if (r.dir && r.top !== r.path) {
        let path = parentOf(r.top);
        label = h_flex().min_w(0).overflow_hidden().gap(2).items_center().children(r.name.split(" / ").flatMap((name, j) => {
          path = join(path, name); const segment = path;
          const el = div().min_w(0).truncate().hover(s => s.underline()).child(name).on_click((_e, cx) => { cx.stop_propagation(); this.select(st, segment); st.focus = segment; this.toggle(st, r.path, cx); });
          return j ? [div().flex_none().text_color(t.dim).child("/"), el] : [el];
        }));
      }
      return treeRow(t, MOD, { ...r, label }, `row-${r.path}`, { selected: i === selected, focused: i === ringed, context: popupOpen(this, `row:${r.path}`, MENU_CLOSED), dim: r.ignored,
        drag: { path: join(st.root, r.top), on: st.on },
        guides: this.treeHot === "tree",
        trailing: r.dir && st.errors.has(r.path) ? this.retryMark(st, t, r.path, retry)
          : r.dir && r.open && st.loading.has(r.path) ? svg("mods/t3-files/icons/loader-circle.svg").size(14).text_color(t.dim) : null })
        .on_click((_e, cx) => this.chooseRow(st, r, cx))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.rowMenu(st, r.path); cx.notify(); });
    };
    return hoverKept(this, "treeHot", "tree", div().id("t3-files-tree").size_full().track_focus(this.treeHandle).tab_index(0)
      .on_mouse_down("left", (_e, cx) => { this.treeKeys = false; this.treeHandle.focus(); cx.stop_propagation(); })
      .on_key_down((e, cx) => {
        const at = rows.findIndex((r) => r.path === (st.focus ?? st.file));
        if (e.keystroke === "shift-f10") { const row = rows[at]; if (row) this.rowMenu(st, row.path, true); cx.stop_propagation(); cx.notify(); return; }
        const k = treeKey(e.key, rows, at);
        if (!k) return;
        this.treeKeys = true;
        if (k.at !== undefined) { this.supersedeReveal(st); st.focus = rows[k.at].path; revealRow(this, `t3-files-tree-${st.id}`, st.focus); }
        else if (k.pick) this.chooseRow(st, k.pick, cx);
        else { st.focus = k.toggle.path; this.toggle(st, k.toggle.path, cx); }
        cx.stop_propagation();
        cx.notify();
      })
      .child(v_flex().size_full().min_h(0)
        .when(Boolean(found && (found.more || found.total > found.results.length)), el => el.child(div().px(12).py(4).text_size(12).text_color(t.dim).child("More matches available. Refine your search.")))
        .child(div().flex_1().min_h(0).child(treeList(this, `t3-files-tree-${st.id}`, rows, draw)))));
  }

}
