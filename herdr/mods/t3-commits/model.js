// Pure logic for the Commits page: no Herdr APIs, so check.cjs can test it.
// timeAgo, expandTabs and the diff row shapes follow munza/herdr-mods better-changes (git/model.js), Apache-2.0.

export const COMMIT_CAP = 500;
// Bounds each diff row's width, so one minified line cannot stall drawing.
export const LINE_CAP = 1000;
// Larger file diffs draw plain: the lexer runs on every row at once and could pass Herdr's JS time limit.
export const HIGHLIGHT_ROWS = 4000;

/** One `git log` record: sha, short sha, author, commit time, refs, subject. The subject is last, so a
 * separator typed into it stays part of it. */
export const LOG_FORMAT = "%H%x1f%h%x1f%an%x1f%ct%x1f%D%x1f%s%x1e";

/** `git show -s` format for the detail: author, author time, then the whole message. */
export const META_FORMAT = "%an%x1f%at%x1f%B";

/** `git log --format=LOG_FORMAT` output into commits. */
export function parseLog(text) {
  return text
    .split("\x1e")
    .map((record) => record.replace(/^\n/, ""))
    .filter((record) => record.includes("\x1f"))
    .map((record) => {
      const [sha, short, author, at, refs, ...subject] = record.split("\x1f");
      return { sha, short, author, at: Number(at), refs: parseRefs(refs), subject: subject.join("\x1f") };
    });
}

/** `%D` into short names: "HEAD -> main, tag: v1" -> ["main", "v1"]. A detached HEAD stays "HEAD". */
export function parseRefs(decoration) {
  return (decoration ?? "")
    .split(", ")
    .map((ref) => ref.replace(/^HEAD -> /, "").replace(/^tag: /, "").trim())
    .filter((ref) => ref && !ref.endsWith("/HEAD"));
}

/** `git show -s --format=META_FORMAT` into the message's subject and body (markdown source). */
export function parseMeta(text) {
  const [author = "", at = "0", ...rest] = text.split("\x1f");
  const message = rest.join("\x1f").replace(/\s+$/, "");
  const [subject = "", ...body] = message.split("\n");
  return { author, at: Number(at), subject, body: body.join("\n").replace(/^\n+/, "") };
}

/**
 * A message body into prose and fenced code: `{ kind: "md", text }` and `{ kind: "code", lang, lines }`.
 * TextView draws markdown but colors no code, so fences are drawn apart. An unclosed fence runs to the end.
 */
export function splitFences(body) {
  const parts = [];
  let prose = [];
  let code = null;
  const flushProse = () => {
    const text = prose.join("\n").replace(/^\n+|\n+$/g, "");
    if (text) parts.push({ kind: "md", text });
    prose = [];
  };
  for (const line of body.split("\n")) {
    if (code) {
      if (new RegExp(`^ {0,3}${code.fence[0]}{${code.fence.length},}\\s*$`).test(line)) {
        parts.push({ kind: "code", lang: code.lang, lines: code.lines });
        code = null;
      } else code.lines.push(expandTabs(line));
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
    if (!open) {
      prose.push(line);
      continue;
    }
    flushProse();
    code = { fence: open[1], lang: open[2].toLowerCase(), lines: [] };
  }
  if (code) parts.push({ kind: "code", lang: code.lang, lines: code.lines });
  flushProse();
  return parts;
}

/**
 * True for a diff or patch fence, or an untagged one holding a diff: colored by whole line (added, removed,
 * hunk header), not lexed.
 */
export function isDiffFence(lang, lines = []) {
  if (lang === "diff" || lang === "patch" || lang === "udiff") return true;
  if (lang) return false;
  return lines.some((line) => line.startsWith("diff --git ") || line.startsWith("@@ "));
}

/**
 * Heights of the commit's top box: the message scroll, then the files scroll under a fixed heading.
 * The files keep up to `minRows` rows in view; the message takes what is left of `cap` (at least
 * `minMessage`), the files the rest. All in px; `message` is the message's own measured height.
 */
export function infoLayout({ cap, message, files, row, group, pad, minRows, minMessage }) {
  const filesFull = files * row + pad;
  const filesMin = Math.min(filesFull, minRows * row + pad);
  const messageRoom = Math.max(minMessage, cap - group - filesMin - 1);
  const messageHeight = Math.min(message, messageRoom);
  const filesHeight = Math.max(Math.min(filesFull, row + pad), Math.min(filesFull, cap - messageHeight - group - 1));
  return { message: messageHeight, files: filesHeight, total: messageHeight + group + filesHeight + 1 };
}

/**
 * The commit's files in `--name-status` order, each with its counts and its diff rows.
 * nameStatus: `--name-status -z` output; numstat: `--numstat -z` output; patch: `--patch` output.
 */
export function commitFiles({ nameStatus, numstat, patch }) {
  const counts = parseNumstat(numstat);
  const diffs = patchByPath(patch);
  return parseNameStatus(nameStatus).map((file) => {
    const count = counts.get(file.path) ?? { add: 0, del: 0, binary: false };
    const diff = diffs.get(file.path);
    return { ...file, ...count, rows: diff ?? [{ kind: "", text: count.binary ? "Binary file, no text diff" : "No text changes" }] };
  });
}

/**
 * `--name-status -z` output into files. Renames and copies carry two paths (old, new);
 * every other status carries one.
 */
export function parseNameStatus(text) {
  const fields = text.replace(/^\n+/, "").split("\0");
  const files = [];
  for (let i = 0; i < fields.length; ) {
    const code = fields[i].trim();
    if (!code) {
      i++;
      continue;
    }
    const status = code[0];
    if (status === "R" || status === "C") {
      files.push({ status, oldPath: fields[i + 1], path: fields[i + 2] });
      i += 3;
    } else {
      files.push({ status, path: fields[i + 1] });
      i += 2;
    }
  }
  return files.filter((file) => file.path);
}

/** `--numstat -z` output into counts by (new) path. A rename's record has an empty path, then old and new. */
export function parseNumstat(text) {
  const fields = text.replace(/^\n+/, "").split("\0");
  const counts = new Map();
  for (let i = 0; i < fields.length; i++) {
    const match = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(fields[i].replace(/^\n+/, ""));
    if (!match) continue;
    let path = match[3];
    if (!path) {
      path = fields[i + 2];
      i += 2;
    }
    const binary = match[1] === "-";
    counts.set(path, { add: binary ? 0 : Number(match[1]), del: binary ? 0 : Number(match[2]), binary });
  }
  return counts;
}

/** A whole `--patch` output into each file's diff rows, by its new path (its old one when deleted). */
export function patchByPath(text) {
  const diffs = new Map();
  const lines = text.replace(/\n$/, "").split("\n");
  let at = lines.findIndex((line) => line.startsWith("diff --git "));
  if (at < 0) return diffs;
  while (at < lines.length) {
    const start = at;
    let to = null;
    let plus = null;
    let minus = null;
    for (at++; at < lines.length && !lines[at].startsWith("@@") && !lines[at].startsWith("diff --git "); at++) {
      const line = lines[at];
      if (line.startsWith("rename to ")) to = line.slice(10);
      else if (line.startsWith("copy to ")) to = line.slice(8);
      else if (line.startsWith("+++ ")) plus = stripSide(line.slice(4));
      else if (line.startsWith("--- ")) minus = stripSide(line.slice(4));
    }
    const path = to ?? plus ?? minus ?? fallbackPath(lines[start]);
    let next = at;
    while (next < lines.length && !lines[next].startsWith("diff --git ")) next++;
    // Binary and mode-only changes have no hunks: commitFiles says so instead.
    if (next > at) diffs.set(path, diffRows(lines.slice(at, next)));
    at = next;
  }
  return diffs;
}

/** Hunk lines into rows with old/new line numbers, as better-changes draws them. */
export function diffRows(lines) {
  let oldLine = 0;
  let newLine = 0;
  return lines.map((raw) => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(raw);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      return { kind: "@", text: clip(raw) };
    }
    const kind = raw[0];
    const text = clip(expandTabs(raw.slice(1)));
    if (kind === "-") return { kind, old: oldLine++, text };
    if (kind === "+") return { kind, next: newLine++, text };
    if (kind === " ") return { kind, old: oldLine++, next: newLine++, text };
    return { kind: "", text: raw };
  });
}

const stripSide = (path) => (path === "/dev/null" ? null : path.replace(/^[ab]\//, ""));
const fallbackPath = (line) => /^diff --git a\/.* b\/(.*)$/.exec(line)?.[1] ?? line.slice(11);

/** Splits a path into its file name and folder. */
export function splitPath(path) {
  const at = path.lastIndexOf("/");
  return at < 0 ? { name: path, dir: "" } : { name: path.slice(at + 1), dir: path.slice(0, at) };
}

/** The dim text beside a file's name: its folder, and where a rename or copy came from. */
export function fileDetail({ path, oldPath }) {
  const { dir } = splitPath(path);
  if (!oldPath || oldPath === path) return dir;
  return dir ? `${dir} · from ${oldPath}` : `from ${oldPath}`;
}

/** "owner/repo" for a github.com remote URL, else null. */
export function githubRepo(remoteUrl) {
  const match = /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(
    (remoteUrl ?? "").trim(),
  );
  return match ? match[1] : null;
}

/** The key a press names: the typed character with no ctrl/alt/cmd ("G", "j"), else the chord ("ctrl-d", "enter"). */
export function keyName({ key, keystroke, key_char, modifiers }) {
  const m = modifiers ?? {};
  if (m.control || m.alt || m.platform || m.function) return keystroke;
  if (key === "space" || key_char === " ") return "space";
  if (key_char && key_char.length === 1 && key_char >= " " && key_char !== "\x7f") return key_char;
  return key;
}

/** fzf's keys as gli binds them, and n/N between the selected commit's files. */
export const LIST_KEYS = {
  j: ["commit", 1],
  down: ["commit", 1],
  k: ["commit", -1],
  up: ["commit", -1],
  n: ["file", 1],
  N: ["file", -1],
  enter: ["open"],
  "ctrl-y": ["copy"],
  "ctrl-o": ["browse"],
  "cmd-enter": ["split"],
  q: ["quit"],
};

/** An opened commit, its message holding the keys: less's keys scroll the message, n/N pick a file, enter its diff. */
export const COMMIT_KEYS = {
  j: ["line", 1],
  down: ["line", 1],
  k: ["line", -1],
  up: ["line", -1],
  d: ["half", 1],
  "ctrl-d": ["half", 1],
  u: ["half", -1],
  "ctrl-u": ["half", -1],
  space: ["page", 1],
  f: ["page", 1],
  pagedown: ["page", 1],
  b: ["page", -1],
  w: ["page", -1],
  pageup: ["page", -1],
  g: ["top"],
  home: ["top"],
  G: ["bottom"],
  end: ["bottom"],
  n: ["file", 1],
  N: ["file", -1],
  enter: ["diff"],
  l: ["diff"],
  right: ["diff"],
  "ctrl-y": ["copy"],
  "ctrl-o": ["browse"],
  "cmd-enter": ["split"],
  q: ["back"],
  escape: ["back"],
  h: ["back"],
  left: ["back"],
};

/** The focused diff: less's keys as delta pages with them (w a window up), n/N between files, q back to the message. */
export const DIFF_KEYS = {
  j: ["line", 1],
  down: ["line", 1],
  e: ["line", 1],
  enter: ["line", 1],
  "ctrl-e": ["line", 1],
  k: ["line", -1],
  up: ["line", -1],
  y: ["line", -1],
  "ctrl-y": ["line", -1],
  space: ["page", 1],
  f: ["page", 1],
  "ctrl-f": ["page", 1],
  pagedown: ["page", 1],
  b: ["page", -1],
  w: ["page", -1],
  "ctrl-b": ["page", -1],
  pageup: ["page", -1],
  d: ["half", 1],
  "ctrl-d": ["half", 1],
  u: ["half", -1],
  "ctrl-u": ["half", -1],
  g: ["top"],
  home: ["top"],
  "<": ["top"],
  G: ["bottom"],
  end: ["bottom"],
  ">": ["bottom"],
  n: ["file", 1],
  N: ["file", -1],
  "ctrl-o": ["browse"],
  "cmd-enter": ["split"],
  q: ["message"],
  escape: ["message"],
  h: ["message"],
};

/**
 * The message's new scroll offset (px) for a move or a wheel `delta`, kept between 0 and content - view.
 * Scrolled by hand: Herdr's scroll handles can't set an offset, only bring a child into view.
 */
export function messageOffset({ move = null, delta = 0, offset, view, content, line }) {
  const last = Math.max(0, content - view);
  const clamp = (n) => Math.min(last, Math.max(0, n));
  if (!move) return clamp(offset + delta);
  const [what, dir] = move;
  if (what === "line") return clamp(offset + dir * line);
  if (what === "half") return clamp(offset + dir * Math.max(line, Math.floor(view / 2)));
  if (what === "page") return clamp(offset + dir * Math.max(line, view - line));
  if (what === "top") return 0;
  if (what === "bottom") return last;
  return clamp(offset);
}

/** A diff pane in the main area: the diff keys, with q/esc closing it; no browse, as it has no repo. */
export const PANE_KEYS = (() => {
  const { "ctrl-o": _browse, "cmd-enter": _split, ...keys } = DIFF_KEYS;
  return { ...keys, q: ["close"], escape: ["close"], h: ["close"] };
})();

/**
 * Where cmd-enter's diff goes: the shown tab, its diff pane if it has one (`existing`, retargeted), else the pane
 * to split (`anchor`: the tab's focused pane, preferring a terminal). Null with no shown tab.
 */
export function splitPlan({ spaces, panes, mod }) {
  const tab = spaces.find((s) => s.active)?.tabs?.find((t) => t.active);
  if (!tab) return null;
  const inTab = panes.filter((p) => p.tab === tab.id);
  const existing = inTab.find((p) => p.mod === mod)?.pane ?? null;
  const anchor = (inTab.find((p) => p.focused && p.mod !== mod) ?? inTab.find((p) => p.terminal) ?? inTab[0])?.pane ?? null;
  return { tab: tab.id, existing, anchor };
}

/** The shared tab → diff-pane target map with `tab` set, dropping tabs whose diff pane is gone. */
export function paneTargets({ map, tab, target, panes, mod }) {
  const alive = new Set(panes.filter((p) => p.mod === mod).map((p) => p.tab));
  const next = Object.fromEntries(Object.entries(map ?? {}).filter(([id]) => alive.has(id)));
  next[tab] = target;
  return next;
}

const SCROLL_DIRS = { 1: "down", "-1": "up" };

/** A diff scroll move as a mod command name (`scroll-line-down`, `scroll-top`), for the panel to send its preview. */
export function scrollCommand([what, dir]) {
  if (what === "top" || what === "bottom") return `scroll-${what}`;
  const way = SCROLL_DIRS[dir];
  return way && ["line", "half", "page"].includes(what) ? `scroll-${what}-${way}` : null;
}

/** The move a `scrollCommand` name stands for, or null for any other command. */
export function scrollMove(command) {
  const match = /^scroll-(top|bottom|line|half|page)(?:-(up|down))?$/.exec(command ?? "");
  if (!match) return null;
  const [, what, way] = match;
  if (what === "top" || what === "bottom") return way ? null : [what];
  if (!way) return null;
  return [what, way === "down" ? 1 : -1];
}

/** The pager's new top row for a scroll move, kept inside the rows. `page` is the rows on screen. */
export function pagerTop({ move, top, page, count }) {
  const last = Math.max(0, count - page);
  const clamp = (n) => Math.min(last, Math.max(0, n));
  const [what, dir] = move;
  if (what === "line") return clamp(top + dir);
  if (what === "page") return clamp(top + dir * Math.max(1, page));
  if (what === "half") return clamp(top + dir * Math.max(1, Math.floor(page / 2)));
  if (what === "top") return 0;
  if (what === "bottom") return last;
  return top;
}

/** An index moved by `dir`, kept in 0..count-1 (no wrap, as fzf and delta stop at the ends). */
export function step(index, dir, count) {
  return Math.min(Math.max(0, count - 1), Math.max(0, index + dir));
}

/**
 * The row to reveal so `next` becomes the top row. A virtual list's scroll_to_item only brings a row on
 * screen by the least scroll, so going down reveals the new view's last row, going up its first.
 */
export function revealRow({ top, next, page, count }) {
  if (next > top) return Math.min(Math.max(0, count - 1), next + Math.max(1, page) - 1);
  return next;
}

/**
 * The folder the page follows: the focused terminal's, else the first pane's in the shown
 * space (its shown tab first), else the space's own folder.
 */
export function workFolder({ spaces, panes, focused, previous }) {
  const space = spaces.find((s) => s.active);
  if (!space) return null;
  const at = (folder) => ({ folder, machine: space.machine ?? null, space: space.id });
  const inSpace = !focused?.space || focused.space === space.id;
  if (focused?.cwd && inSpace) return at(focused.cwd);
  // This page has the keyboard: no terminal is focused, so the last folder stays.
  if (!focused?.terminal && inSpace && previous?.space === space.id) return previous;
  const tabs = [...(space.tabs ?? [])].sort((a, b) => Number(b.active) - Number(a.active));
  for (const tab of tabs) {
    const pane = panes.find((p) => p.tab === tab.id && p.cwd);
    if (pane) return at(pane.cwd);
  }
  return space.folder ? at(space.folder) : null;
}

/** True when the block holding `mod` is on screen: no hidden ancestor, and each stack shows it. */
export function isShown(node, mod) {
  if (!node || typeof node !== "object" || node.hidden) return false;
  if (node.type === "block") return node.content?.mod === mod;
  const children = node.children ?? [];
  if (node.type === "stack") {
    const active = children.find((c) => c.id === node.active) ?? children[0];
    return isShown(active, mod);
  }
  return children.some((child) => isShown(child, mod));
}

export function timeAgo(at, now = Date.now() / 1000) {
  const seconds = Math.max(0, now - at);
  for (const [unit, size] of [
    ["y", 31536000],
    ["mo", 2592000],
    ["w", 604800],
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
  ])
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit} ago`;
  return "just now";
}

// Text draws a tab as nothing. Expand it to the next four-column stop.
export function expandTabs(text) {
  return text.replace(/[^\t]*\t/g, (part) =>
    part.slice(0, -1).padEnd(part.length - 1 - ((part.length - 1) % 4) + 4),
  );
}

function clip(text) {
  return text.length > LINE_CAP ? `${text.slice(0, LINE_CAP)}…` : text;
}
