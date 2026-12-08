// node mods/vsc-panel/check.cjs: how the strip reads its stack's views.
const assert = require("node:assert/strict");
const path = require("node:path");

async function main() {
  const { findNode, slotsOf } = await import(path.join(__dirname, "slots.js"));
  const stack = {
    id: "panel-body", type: "stack", active: "changes", children: [
      { id: "files", type: "block", content: { mod: "files", props: { title: "Files", icon: "mods/x/files.svg" } } },
      { id: "changes", type: "block", content: { mod: "better-changes" } },
      { id: "quick", type: "block", content: { terminal: "t1" } },
    ],
  };
  const slots = slotsOf(stack, "mods/x/default.svg");
  assert.deepEqual(slots.map((s) => s.title), ["Files", "Changes", "Quick"]);
  assert.equal(slots[0].icon, "mods/x/files.svg");
  assert.equal(slots[1].icon, "mods/x/default.svg", "a slot without an icon gets the fallback");
  assert.deepEqual(slots.map((s) => s.active), [false, true, false]);
  assert.deepEqual(slotsOf(null, "x"), []);
  assert.equal(findNode({ id: "root", children: [stack] }, "files").id, "files");
  console.log("vsc-panel: all checks passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
