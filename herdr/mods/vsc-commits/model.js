// Pure logic for the Commits view and the diff pane: no Herdr APIs, so check.cjs can test it.
// diffRows, expandTabs and timeAgo are adapted from munza/herdr-mods better-changes (git/model.js), Apache-2.0.

export const COMMIT_CAP = 200;
// Bounds each diff row's width, so one minified line cannot stall drawing.
export const LINE_CAP = 1000;

/** One `git log` record: sha, short sha, author, time, subject. The subject is last, so a
 * separator typed into it stays part of it. */
export const LOG_FORMAT = "%H%x1f%h%x1f%an%x1f%ct%x1f%s%x1e";

/**
 * The branch commits are counted from: origin/HEAD's target, else a local main, else master.
 * `originHead` is `git rev-parse --abbrev-ref origin/HEAD` output, or null when it failed.
 */
export function chooseBase({ originHead, hasMain, hasMaster }) {
  const head = (originHead ?? "").trim();
  if (head && head !== "origin/HEAD" && head !== "HEAD") return head;
  if (hasMain) return "main";
  if (hasMaster) return "master";
  return null;
}

/** True when the checked-out branch is the base itself (main on origin/main). */
export function isOnBase(branch, base) {
  if (!branch || !base) return false;
  return branch === base || `origin/${branch}` === base;
}

/** The header line above the list. */
export function summary({ base, branch, count }) {
  if (!base) return "No base branch (origin/HEAD, main or master)";
  if (isOnBase(branch, base)) {
    if (!count) return `On the base branch ${branch}`;
    return `On the base branch ${branch}: ${plural(count, "commit")} not on ${base}`;
  }
  return `${plural(count, "commit")} since ${base}`;
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** `git log --format=LOG_FORMAT` output into commits. */
export function parseLog(text) {
  return text
    .split("\x1e")
    .map((record) => record.replace(/^\n/, ""))
    .filter((record) => record.includes("\x1f"))
    .map((record) => {
      const [sha, short, author, at, ...subject] = record.split("\x1f");
      return { sha, short, subject: subject.join("\x1f"), author, at: Number(at) };
    });
}

/**
 * `git show --name-status -z --format= <sha>` output into files. Renames and copies carry
 * two paths (old, new); every other status carries one.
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

/** Theme color name for a name-status letter. */
export function statusColor(status) {
  return { A: "ansi2", M: "ansi3", D: "ansi1", R: "ansi4", C: "ansi4", U: "ansi1" }[status] ?? "muted";
}

/**
 * The list's rows: each commit, then its files when expanded. `files` maps a sha to
 * `{ loading, error, files }`.
 */
export function listRows({ commits, expanded, files, total }) {
  const rows = [];
  for (const commit of commits) {
    const open = expanded.has(commit.sha);
    rows.push({ kind: "commit", key: `c-${commit.sha}`, commit, open });
    if (!open) continue;
    const entry = files[commit.sha];
    if (!entry || entry.loading) rows.push({ kind: "note", key: `l-${commit.sha}`, text: "Loading files…" });
    else if (entry.error) rows.push({ kind: "note", key: `e-${commit.sha}`, text: entry.error });
    else if (!entry.files.length) rows.push({ kind: "note", key: `n-${commit.sha}`, text: "No file changes" });
    else
      for (const file of entry.files)
        rows.push({ kind: "file", key: `f-${commit.sha}-${file.path}`, commit, file });
  }
  if (total > commits.length)
    rows.push({ kind: "cap", key: "cap", text: `Showing ${commits.length} of ${total} commits` });
  return rows;
}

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

/**
 * The folder the view follows: the focused terminal's, else the first pane's in the shown
 * space (its shown tab first), else the space's own folder. A focused mod pane (a diff this
 * view opened) has no folder, so `previous` stays while it is in the same space.
 */
export function workFolder({ spaces, panes, focused, previous }) {
  const space = spaces.find((s) => s.active);
  if (!space) return null;
  const at = (folder) => ({ folder, machine: space.machine ?? null, space: space.id });
  const inSpace = !focused?.space || focused.space === space.id;
  if (focused?.cwd && inSpace) return at(focused.cwd);
  if (focused?.pane && !focused.terminal && inSpace && previous?.space === space.id) return previous;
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

/** True when `mod` has a block anywhere in the layout, shown or not. */
export function hasBlock(node, mod) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "block") return node.content?.mod === mod;
  return (node.children ?? []).some((child) => hasBlock(child, mod));
}

// Text draws a tab as nothing. Expand it to the next four-column stop.
export function expandTabs(text) {
  return text.replace(/[^\t]*\t/g, (part) =>
    part.slice(0, -1).padEnd(part.length - 1 - ((part.length - 1) % 4) + 4),
  );
}

/**
 * `git show --format= <sha> -- <path>` output into rows with old/new line numbers. File headers
 * before the first hunk are dropped; a diff with no hunk gives one note row (binary, mode only).
 */
export function diffRows(text) {
  const lines = text.replace(/\n$/, "").split("\n");
  const first = lines.findIndex((line) => line.startsWith("@@"));
  if (first < 0) {
    const binary = lines.some((line) => line.startsWith("Binary files"));
    const note = binary ? "Binary file, no text diff" : "No text changes (mode or rename only)";
    return [{ kind: "", text: note }];
  }
  let oldLine = 0;
  let newLine = 0;
  return lines.slice(first).map((raw) => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(raw);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      return { kind: "@", text: raw };
    }
    const kind = raw[0];
    const text = clip(expandTabs(raw.slice(1)));
    if (kind === "-") return { kind, old: oldLine++, text };
    if (kind === "+") return { kind, next: newLine++, text };
    if (kind === " ") return { kind, old: oldLine++, next: newLine++, text };
    return { kind: "", text: raw };
  });
}

function clip(text) {
  return text.length > LINE_CAP ? `${text.slice(0, LINE_CAP)}…` : text;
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
