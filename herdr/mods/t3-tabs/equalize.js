// Equal widths for the shown tab's side-by-side panes, and the space panel too while it is open beside them.
// Herdr gives mods no pane tree, so it comes from the core's own document: a tab's splits are layout nodes there,
// sized by weight, and layout.resize takes their ids. Pure, for check-equalize.cjs; main.js runs the commands.

/** The core's document, under the home folder. */
export const CORE_DOC = ".local/state/herdr-core/default/docs.json";
const PANEL_MIN = 360;

/** The tab's split tree in the core's document, or null. */
export function tabTree(doc, tabId) {
  for (const space of doc?.["herdr-app"]?.value?.spaces ?? []) {
    const tab = (space.tabs ?? []).find((c) => c.id === tabId);
    if (tab) return tab.root ?? null;
  }
  return null;
}

/** Weight 1 for every child of every row, at any depth: columns keep their heights. */
export function rowWeights(node) {
  const kids = node?.children ?? [];
  const own = node?.type === "row" && kids.length > 1 ? kids.map((c) => ({ id: c.id, weight: 1 })) : [];
  return [...own, ...kids.flatMap(rowWeights)];
}

/** How many panes sit side by side at the tab's top level. */
export const columnsOf = (root) => root?.type === "row" ? Math.max(1, root.children?.length ?? 0) : 1;

/**
 * The panel's px so it is as wide as one of `columns` panes beside it, or null when it isn't open beside the work column.
 * The window's width less the sidebar, the dividers and the work column's side padding is shared by the panes, their gaps and the panel.
 * `viewport` is in layout px (window px over Herdr's zoom).
 */
export function panelWidth({ layout: root, viewport, columns }) {
  const node = (id) => find(root, id);
  const panel = node("panel"), work = node("work"), sidebar = node("sidebar");
  if (!panel || panel.hidden || !panel.size?.px || !work || work.hidden || !viewport?.width) return null;
  const shown = (root.children ?? []).filter((c) => !c.hidden).length;
  const dividers = Math.max(0, shown - 1) * (root.divider?.width ?? 0);
  const side = sidebar && !sidebar.hidden ? sidebar.size?.px ?? 0 : 0;
  const pad = 2 * [].concat(node("work-body")?.padding ?? 0).at(-1);
  const gap = node("main")?.content?.pane?.gap ?? 0;
  const room = viewport.width - side - dividers - pad - (columns - 1) * gap;
  return Math.max(panel.min ?? PANEL_MIN, Math.round(room / (columns + 1)));
}

const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);
