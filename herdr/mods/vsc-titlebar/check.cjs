// node mods/vsc-titlebar/check.cjs: the title bar's pure logic, without a window.
const assert = require("node:assert/strict");
const path = require("node:path");

const load = (file) => import(path.join(__dirname, file));

async function main() {
  const { findNode, bottomRect, bottomLayout, sameRect } = await load("tree.js");
  const { titleText, projectName } = await load("title.js");
  const { BUILTINS, faceOf } = await load("model.js");
  const { shellQuote } = await load("shell.js");

  // The vsc layout's frame: title bar, body row (side bars around the work column), status row.
  const frame = ({ sidebarHidden = false, panelHidden = true } = {}) => ({
    id: "root", type: "column", children: [
      { id: "titlebar", type: "block", size: { px: 38 } },
      { id: "body", type: "row", padding: [0, 6], gap: 6, children: [
        { id: "sidebar", type: "block", size: { px: 280 }, hidden: sidebarHidden },
        { id: "work", type: "column", gap: 6, children: [{ id: "main-card", type: "column" }] },
        { id: "panel", type: "column", size: { px: 368 }, hidden: panelHidden },
      ] },
      { id: "status-row", type: "row", size: { px: 24 } },
      { id: "notifications", type: "block", size: { px: 0 } },
    ],
  });
  const viewport = { width: 1400, height: 900 };

  // tree
  assert.equal(findNode(frame(), "sidebar").size.px, 280);
  assert.equal(findNode(frame(), "missing"), null);

  // The panel covers the work column's last `height` px, above the status row.
  assert.deepEqual(bottomRect({ tree: frame(), viewport, height: 240 }), { x: 292, y: 636, width: 1102, height: 240 });
  assert.deepEqual(bottomRect({ tree: frame({ sidebarHidden: true }), viewport, height: 240 }),
    { x: 6, y: 636, width: 1388, height: 240 }, "no sidebar: from the body's left padding");
  assert.deepEqual(bottomRect({ tree: frame({ panelHidden: false }), viewport, height: 240 }),
    { x: 292, y: 636, width: 728, height: 240 }, "the right panel takes its width and a gap");
  assert.deepEqual(bottomRect({ tree: frame(), viewport: { width: 1400, height: 400 }, height: 240 }),
    { x: 292, y: 238, width: 1102, height: 138 }, "never taller than the body less a 200px floor");
  assert.equal(bottomRect({ tree: { id: "root", children: [] }, viewport, height: 240 }), null, "not the vsc frame");
  assert.equal(bottomRect({ tree: frame(), viewport: null, height: 240 }), null, "no window yet");

  assert.ok(sameRect({ x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 2, width: 3, height: 4 }));
  assert.ok(!sameRect({ x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 2, width: 5, height: 4 }));
  assert.ok(!sameRect(null, { x: 1, y: 2, width: 3, height: 4 }));

  const overlay = bottomLayout("t9");
  assert.equal(findNode(overlay, "quick").content.terminal, "t9");
  assert.equal(findNode(overlay, "bottom-head").content.mod, "vsc-bottom");

  // title
  assert.equal(titleText("dotfiles", "main"), "dotfiles - main");
  assert.equal(titleText("dotfiles", null), "dotfiles");
  assert.equal(titleText(null, "main"), "main");
  assert.equal(titleText(null, null), "Herdr");
  assert.equal(projectName("/Users/me/code/app/.git", "/Users/me/wt/app/feat"), "app");
  assert.equal(projectName("/Users/me/code/bare.git", "/Users/me/wt/x"), "bare");
  assert.equal(projectName(null, "/Users/me/code/app"), "app");
  assert.equal(projectName(null, null), null);

  // actions model
  assert.deepEqual(BUILTINS.map((a) => a.id), ["vscode", "finder", "pr", "copy"]);
  assert.equal(faceOf(undefined, []).id, "vscode", "VS Code until something else runs");
  assert.equal(faceOf("finder", []).id, "finder");
  const scripts = [{ id: "a1", name: "Dev", command: "pnpm dev", icon: "play" }];
  assert.equal(faceOf("script:a1", scripts).label, "Dev");
  assert.equal(faceOf("script:gone", scripts).id, "vscode", "a deleted script falls back to VS Code");

  // shell
  assert.equal(shellQuote("/a b/c"), "'/a b/c'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");

  console.log("vsc-titlebar: all checks passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
