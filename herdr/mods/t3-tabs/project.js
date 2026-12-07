// A space's mark, as T3 Code's sidebar draws a project (ProjectFavicon): the project's own icon when it has
// one, else its GitHub owner's avatar, else a monogram tinted with a color its name picks.
import { image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, readTextFile, appHome, settings, shared, setShared, spaces, panes, run } from "herdr";
import { Buffer } from "buffer";
import { createHash } from "crypto";
import * as fs from "fs/promises";
import { KEY } from "./store.js";
import { alpha } from "./color.js";
import { prepareSpace } from "./space-arrival.js";

// T3's project colors in its order, each as Tailwind's 400 (dark themes) and 600 (light).
const PALETTE = [
  ["#9ca3af", "#4b5563"], ["#f87171", "#dc2626"], ["#fb923c", "#ea580c"], ["#fbbf24", "#d97706"],
  ["#facc15", "#ca8a04"], ["#a3e635", "#65a30d"], ["#4ade80", "#16a34a"], ["#34d399", "#059669"],
  ["#2dd4bf", "#0d9488"], ["#22d3ee", "#0891b2"], ["#38bdf8", "#0284c7"], ["#60a5fa", "#2563eb"],
  ["#818cf8", "#4f46e5"], ["#a78bfa", "#7c3aed"], ["#c084fc", "#9333ea"], ["#e879f9", "#c026d3"],
  ["#f472b6", "#db2777"], ["#fb7185", "#e11d48"],
];

// The name's first letter or digit, capitalized: one glyph, where T3 spells two (a CJK pair only fits
// squeezed). A name without letters or digits (home's "~") spells nothing.
function monogram(name) {
  const first = name.normalize("NFKC").match(/[\p{L}\p{N}]/u)?.[0];
  return first ? [...first.toUpperCase()][0] : "";
}

// As T3: the name, folded, hashed into the palette, so a name has one color everywhere.
export function monogramColor(name, dark) {
  const seed = name.normalize("NFKC").trim().toLocaleLowerCase("en-US") || "project";
  let i = 0;
  for (const g of seed) i = (i * 31 + g.codePointAt(0)) % PALETTE.length;
  return PALETTE[i][dark ? 0 : 1];
}

function isDark(t) {
  const hex = /^#([0-9a-f]{6})/i.exec(t.background ?? "");
  if (!hex) return true;
  const n = parseInt(hex[1], 16);
  return (n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 128;
}

// Each list panes() gave, indexed once, as a draw asks about every space (tree.js byParent): each tab's first pane with a
// folder, and what every mark of that draw reads alike, the known icons and the letters' font. Herdr gives a new list each
// call, so a list never outlives its draw.
const draws = new WeakMap();
function drawOf(ps) {
  let d = draws.get(ps);
  if (!d) {
    d = { first: new Map(), icons: undefined, font: undefined };
    let i = 0;
    for (const p of ps) { if (p.cwd && !d.first.has(p.tab)) d.first.set(p.tab, { i, cwd: p.cwd }); i++; }
    draws.set(ps, d);
  }
  return d;
}

// `ps`: panes(), read once by the caller's draw (each read copies every pane). `follow`: drawn beside a mod that keeps looking
// (t3-spaces, t3-inbox), so it asks only where no one has answered yet.
export function projectMark(mod, s, size, t, ps, follow) {
  const icon = s && projectIcon(s, ps, follow);
  if (icon) return image(icon).size(size).flex_none().rounded(size / 4);
  const text = monogram(s?.name ?? "");
  // Nothing to spell: T3's plain folder.
  if (!text) return h_flex().size(size).flex_none().items_center().justify_center()
    .child(svg(`${mod}/icons/folder.svg`).size(size).text_color(t.dim));
  const color = monogramColor(s.name, isDark(t));
  // As T3's ProjectMonogram.
  return h_flex().size(size).flex_none().rounded(size / 4).bg(alpha(color, "24")).items_center().justify_center()
    .font_family(fontOf(ps)).font_bold().text_size(size * 8.25 / 16).text_color(color)
    .child(text);
}

// T3's well-known places (ProjectFaviconResolver), less the .icns ones an image here can't be.
const PLACES = ["favicon.svg", "favicon.ico", "favicon.png", "public/favicon.svg", "public/favicon.ico", "public/favicon.png",
  "app/favicon.ico", "app/favicon.png", "app/icon.svg", "app/icon.png", "app/icon.ico", "src/favicon.ico", "src/favicon.svg",
  "src/app/favicon.ico", "src/app/icon.svg", "src/app/icon.png", "assets/icon.svg", "assets/icon.png", "assets/logo.svg",
  "assets/logo.png", ".idea/icon.svg"];
// Then the pages that may link one.
const PAGES = ["index.html", "public/index.html", "app/routes/__root.tsx", "src/routes/__root.tsx", "app/root.tsx", "src/root.tsx", "src/index.html"];

const ICON_EXTS = new Set([".svg", ".png", ".ico", ".jpg", ".jpeg", ".webp", ".gif"]);

// As T3: an HTML <link rel="icon" href>, else a route's { rel: "icon", href }.
function linkedIcon(source) {
  const html = /<link\b(?=[^>]*\brel=["'](?:icon|shortcut icon)["'])(?=[^>]*\bhref=["']([^"'?#]+))[^>]*>/i.exec(source);
  if (html) return html[1];
  for (const run of source.split("}")) {
    if (!/\brel\s*:\s*["'](?:icon|shortcut icon)["']/i.test(run)) continue;
    const href = /\bhref\s*:\s*["']([^"'?#]+)/i.exec(run);
    if (href) return href[1];
  }
  return null;
}

// Each folder's project top (its repo's, as T3's project root, else the folder) and the first well-known place there,
// NUL-separated: one command for all of them, as each command Herdr starts forks its whole process.
const ICON_SCAN = `for d; do top=$(cd "$d" 2>/dev/null && git --no-optional-locks -c core.fsmonitor=false rev-parse --show-toplevel 2>/dev/null)
  [ -n "$top" ] || top=$d; hit=
  for f in ${PLACES.join(" ")}; do [ -f "$top/$f" ] && { hit=$f; break; }; done
  printf '%s\\0%s\\0' "$top" "$hit"; done`;

// The icon of the project each folder is in, copied under the app's folder (images show only from there); null if it has
// none, undefined if it couldn't be read. All through exec and readTextFile, so another machine's space works the same.
async function lookUpAll(on, dirs) {
  const out = (await exec("sh", ["-c", ICON_SCAN, "sh", ...dirs], { on })).stdout.split("\0");
  return Promise.all(dirs.map((dir, i) => finishLook(on, out[2 * i] || dir, out[2 * i + 1] || null).catch(() => undefined)));
}

async function finishLook(on, root, hit) {
  const first = async (paths) => (await exec("sh", ["-c", 'for f; do [ -f "$f" ] && { printf %s "$f"; exit; }; done', "sh", ...paths], { cwd: root, on })).stdout || null;
  for (const page of PAGES) {
    if (hit) break;
    const href = linkedIcon((await readTextFile(`${root}/${page}`, { on })) ?? "")?.replace(/^\//, "");
    // Inside the folder only, as T3 keeps it.
    if (href && !href.split("/").includes("..")) hit = await first([`public/${href}`, href]);
  }
  if (!hit) return ownerAvatar(on, root);
  const dot = hit.lastIndexOf(".");
  const ext = dot > hit.lastIndexOf("/") ? hit.slice(dot).toLowerCase() : "";
  if (!ICON_EXTS.has(ext)) return null;
  const r = await exec("sh", ["-c", 'base64 < "$1"', "sh", hit], { cwd: root, on });
  if (r.code !== 0) return null;
  return keepIcon(Buffer.from(r.stdout.replace(/\s+/g, ""), "base64"), ext);
}

// A repo with no icon of its own: its GitHub owner's avatar. Fetched here, not on the space's machine, at most once a day
// per owner, as every repo of that owner shares it; a failed fetch waits an hour.
const AVATAR_FRESH = 86_400_000, AVATAR_RETRY = 3_600_000;
const AVATAR_EXTS = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" };
const avatars = () => (globalThis.t3OwnerAvatars ??= new Map()); // owner -> { until, icon }
async function ownerAvatar(on, root) {
  const origin = await exec("git", ["--no-optional-locks", "remote", "get-url", "origin"], { cwd: root, on });
  const owner = origin.code === 0 ? /github\.com[:/]+([A-Za-z0-9-]+)\//i.exec(origin.stdout.trim())?.[1] : null;
  if (!owner) return null;
  const kept = avatars().get(owner);
  if (kept && Date.now() < kept.until) return kept.icon;
  const icon = await fetchAvatar(owner).catch(() => null);
  avatars().set(owner, { until: Date.now() + (icon ? AVATAR_FRESH : AVATAR_RETRY), icon });
  return icon;
}

async function fetchAvatar(owner) {
  await fs.mkdir(`${appHome()}/cache/t3-icons`, { recursive: true });
  const tmp = `${appHome()}/cache/t3-icons/avatar-${owner}.download`;
  const r = await exec("curl", ["-fsSL", "--max-time", "10", "-o", tmp, "-w", "%{content_type}", `https://github.com/${owner}.png?size=96`]);
  const ext = r.code === 0 ? AVATAR_EXTS[r.stdout.trim().split(";")[0].toLowerCase()] : undefined;
  const bytes = ext ? await fs.readFile(tmp) : null;
  await fs.unlink(tmp).catch(() => {});
  return bytes ? keepIcon(bytes, ext) : null;
}

// Named by its content: a changed icon is a new file, so nothing keeps showing the old one.
async function keepIcon(bytes, ext) {
  const name = `cache/t3-icons/${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}${ext}`;
  if (!(await fs.exists(`${appHome()}/${name}`))) {
    await fs.mkdir(`${appHome()}/cache/t3-icons`, { recursive: true });
    await fs.writeFile(`${appHome()}/${name}`, bytes);
  }
  return name;
}

// Where a space is now, as t3-spaces has it: its first terminal's live folder, else where it was made.
export function placeOf(s, ps) {
  if (!ps) return s.folder;
  const { first } = drawOf(ps);
  let hit;
  for (const c of s.tabs ?? []) { const f = first.get(c.id); if (f && (!hit || f.i < hit.i)) hit = f; }
  return hit?.cwd || s.folder;
}

// A terminal tab where the space is now, as its mark and folder say: Herdr's tab.new alone starts where the space was made.
export const newTab = (s) => {
  prepareSpace(s.id);
  return run("tab.new", { space: s.id, folder: placeOf(s, panes()) });
};

// Shared KEY.spaceIcons: [machine, folder] -> the copy's path or null, so every mod shows what one found.
// shortcut: folders with an icon that no space uses any more stay listed; prune them if the list ever grows noticeably.
const looked = () => (globalThis.t3ProjectLooked ??= new Map()); // [machine, folder] -> when any copy last looked
const lastIcon = new Map(); // space -> its icon where it last had an answer
const iconKey = (s, ps) => JSON.stringify([s.machine ?? null, placeOf(s, ps)]);
const iconsOf = (ps) => (ps ? drawOf(ps).icons ??= shared(KEY.spaceIcons) ?? {} : shared(KEY.spaceIcons) ?? {});
const fontOf = (ps) => (ps ? drawOf(ps).font ??= settings().font_family ?? "JetBrains Mono" : settings().font_family ?? "JetBrains Mono");
function projectIcon(s, ps, follow) {
  const folder = placeOf(s, ps);
  if (!folder) return null;
  const key = iconKey(s, ps), icons = iconsOf(ps), known = icons[key] ?? null;
  if (checking()) return known;
  const seen = looked();
  // As T3's cache: a missing icon is looked for again sooner than a found one.
  const stale = !seen.has(key) || Date.now() - seen.get(key) > (known ? 600000 : 60000);
  if (stale && !(follow && key in icons)) {
    seen.set(key, Date.now());
    lookLater(s.machine ?? null, key, folder);
  }
  // Until a place new to it answers (a cd), the space keeps the icon it had, not a flash of its letter.
  if (!(key in icons)) return lastIcon.get(s.id) ?? null;
  lastIcon.set(s.id, known);
  return known;
}

// machine -> key -> folder, due since its last scan. One scan at a time on each machine; what comes due meanwhile waits for it.
const iconsDue = new Map(), iconScans = new Set();
function lookLater(on, key, folder) {
  if (!iconsDue.has(on)) iconsDue.set(on, new Map());
  iconsDue.get(on).set(key, folder);
  if (iconScans.has(on)) return;
  iconScans.add(on);
  // After the draw, so the scan takes every place it found due.
  Promise.resolve().then(() => scanIcons(on));
}

async function scanIcons(on) {
  const batch = [...iconsDue.get(on)];
  iconsDue.delete(on);
  try {
    const found = await lookUpAll(on, batch.map(([, folder]) => folder));
    publishIcons(batch.map(([key], i) => [key, found[i]]).filter(([, icon]) => icon !== undefined));
  } catch {} // a machine away, no sh: the next look tries again
  if (iconsDue.has(on)) scanIcons(on);
  else iconScans.delete(on);
}

function publishIcons(found) {
  const all = shared(KEY.spaceIcons) ?? {};
  if (found.every(([key, icon]) => all[key] === icon)) return;
  // Each folder a terminal passes through would otherwise stay listed as having none.
  const ps = panes(), used = new Set(spaces().map((x) => iconKey(x, ps)));
  setShared(KEY.spaceIcons, { ...Object.fromEntries(Object.entries(all).filter(([k, icon]) => icon || used.has(k))), ...Object.fromEntries(found) });
}
