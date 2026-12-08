// node mods/vsc-status/check.cjs: the status bar's parsing and picks.
const assert = require("node:assert/strict");
const path = require("node:path");

async function main() {
  const { parseDrift, agentCounts, ciFor, prIcon, ciIcon } = await import(path.join(__dirname, "model.js"));
  assert.deepEqual(parseDrift("2\t5\n"), { ahead: 5, behind: 2 });
  assert.equal(parseDrift(""), null);
  assert.equal(parseDrift("fatal: no upstream"), null);
  assert.deepEqual(agentCounts([{ status: "working" }, { status: "blocked" }, { status: "working" }, { status: "idle" }]), { working: 2, blocked: 1 });
  assert.equal(ciFor(null, "s1"), null);
  assert.equal(ciFor({ s1: { state: "passed" } }, "s1").state, "passed");
  assert.equal(ciFor({ s1: { state: "passed" } }, "s2"), null);
  assert.equal(prIcon({ state: "OPEN", isDraft: true }).icon, "git-pull-request-draft");
  assert.equal(prIcon({ state: "MERGED" }).color, "ansi5");
  assert.equal(ciIcon("failed").icon, "x");
  assert.equal(ciIcon(null), null);
  console.log("vsc-status: all checks passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
