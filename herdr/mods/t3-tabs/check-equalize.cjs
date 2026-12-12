// node mods/t3-tabs/check-equalize.cjs: equalize.js's pure logic, without a window.
const assert = require("node:assert/strict");
const path = require("node:path");

async function main() {
  const { tabTree, rowWeights, columnsOf, panelWidth } = await import(path.join(__dirname, "equalize.js"));

  // A tab as the core keeps it: two panes, then a column of two.
  const root = { id: "tb1", type: "row", children: [
    { id: "pa", type: "block", size: { weight: 0.5 } },
    { id: "pb", type: "block", size: { weight: 0.25 } },
    { id: "s1", type: "column", size: { weight: 0.25 }, children: [{ id: "pc", type: "block" }, { id: "pd", type: "block" }] },
  ] };
  const doc = { "herdr-app": { value: { spaces: [{ id: "sp1", tabs: [{ id: "tb0", root: null }, { id: "tb1", root }] }] } } };

  // tabTree
  assert.equal(tabTree(doc, "tb1"), root);
  assert.equal(tabTree(doc, "missing"), null);
  assert.equal(tabTree({}, "tb1"), null);

  // rowWeights: the row's children only; the column's panes keep their heights.
  assert.deepEqual(rowWeights(root), [{ id: "pa", weight: 1 }, { id: "pb", weight: 1 }, { id: "s1", weight: 1 }]);
  // A row inside a column is balanced too.
  const nested = { id: "tb2", type: "column", children: [
    { id: "top", type: "block" },
    { id: "r1", type: "row", children: [{ id: "pe", type: "block" }, { id: "pf", type: "block" }] },
  ] };
  assert.deepEqual(rowWeights(nested), [{ id: "pe", weight: 1 }, { id: "pf", weight: 1 }]);
  assert.deepEqual(rowWeights({ id: "tb3", type: "row", children: [{ id: "solo", type: "block" }] }), []);

  // columnsOf
  assert.equal(columnsOf(root), 3);
  assert.equal(columnsOf(nested), 1);

  // panelWidth: herdr-t3's frame. 1728 wide: 1728 - 256 sidebar - 2 dividers - 16 padding - 2 * 8 gaps = 1438, over 4.
  const frame = ({ panelHidden = false, sidebarHidden = false, workHidden = false } = {}) => ({
    id: "root", type: "row", divider: { width: 1 }, children: [
      { id: "sidebar", type: "column", size: { px: 256 }, hidden: sidebarHidden },
      { id: "work", type: "column", hidden: workHidden, children: [
        { id: "work-body", type: "row", padding: [0, 8], children: [{ id: "main", type: "block", content: { pane: { gap: 8 } } }] },
      ] },
      { id: "panel", type: "column", size: { px: 540 }, min: 360, hidden: panelHidden },
    ],
  });
  const viewport = { width: 1728, height: 1080 };
  assert.equal(panelWidth({ layout: frame(), viewport, columns: 3 }), 360);
  assert.equal(panelWidth({ layout: frame(), viewport, columns: 2 }), Math.round((1728 - 256 - 2 - 16 - 8) / 3));
  // No sidebar: its width goes to the columns.
  assert.equal(panelWidth({ layout: frame({ sidebarHidden: true }), viewport, columns: 1 }), Math.round((1728 - 1 - 16) / 2));
  // The panel's min holds when the columns are narrower.
  assert.equal(panelWidth({ layout: frame(), viewport: { width: 1200, height: 800 }, columns: 3 }), 360);
  // Closed, wide (work hidden) or unmeasured: leave the panel alone.
  assert.equal(panelWidth({ layout: frame({ panelHidden: true }), viewport, columns: 2 }), null);
  assert.equal(panelWidth({ layout: frame({ workHidden: true }), viewport, columns: 2 }), null);
  assert.equal(panelWidth({ layout: frame(), viewport: null, columns: 2 }), null);

  console.log("t3-tabs equalize checks passed");
}

main().catch((err) => { console.error(err); process.exit(1); });
