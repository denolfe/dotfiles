// What a tab is called: its given name, else what runs in it (an agent first), else "Terminal".
export function tabLabel(tab, tabPanes) {
  if (tab.named) return tab.name;
  const program = tabPanes.find((p) => p.program?.agent)?.program ?? tabPanes[0]?.program;
  return program?.name ?? "Terminal";
}

// Where a dragged tab lands, 1-based as tab.move wants it; null when it did not move.
export function dropIndex(tabs, fromIndex, toIndex) {
  if (fromIndex === null || fromIndex === toIndex || !tabs[fromIndex] || !tabs[toIndex]) return null;
  return toIndex + 1;
}
