// node mods/vsc-tabs/check.cjs: tab labels and drag targets.
const assert = require("node:assert/strict");
const path = require("node:path");

async function main() {
  const { tabLabel, dropIndex } = await import(path.join(__dirname, "model.js"));
  const shell = { program: { name: "zsh", agent: false } };
  const claude = { program: { name: "Claude Code", agent: true } };
  assert.equal(tabLabel({ named: true, name: "fix login" }, [claude]), "fix login");
  assert.equal(tabLabel({ named: false, name: "1" }, [shell, claude]), "Claude Code", "an agent wins over a shell");
  assert.equal(tabLabel({ named: false, name: "2" }, [shell]), "zsh");
  assert.equal(tabLabel({ named: false, name: "3" }, []), "Terminal");
  const tabs = [{}, {}, {}];
  assert.equal(dropIndex(tabs, 0, 2), 3);
  assert.equal(dropIndex(tabs, 1, 1), null);
  assert.equal(dropIndex(tabs, null, 1), null);
  assert.equal(dropIndex(tabs, 0, 5), null);
  console.log("vsc-tabs: all checks passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
