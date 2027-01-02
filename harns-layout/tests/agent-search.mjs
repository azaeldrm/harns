import assert from "node:assert/strict";
import { buildAgentSearchItems, filterAgentSearch } from "../layouts/harns/mods/machine-sidebar/agent-search.js";

const namedSession = (s) => s.title || "";
const namedSub = (k) => k.title || "";
const folderName = (p) => (p ? p.split(/[\\/]/).filter(Boolean).at(-1) || "" : "");

const terminals = [
  { address: "hilltop/t1", state: "live", title: "Ripple Agent", cwd: "/srv/work/ripple", branch: "main", program: { name: "Claude Code" } },
  { address: "hilltop/t2", state: "live", parent: "hilltop/t1", title: "[EO] Ripple NPU", cwd: "/srv/work/ripple", program: { name: "Antigravity" } },
  { address: "t3", state: "live", title: "Amber UI", cwd: "C:\\work\\amber", branch: "feat/search", program: { name: "OpenCode" } },
];
const agents = [
  { address: "hilltop/t1", pane: "p1", space: "sp1", tab: "tb1", status: "working", program: { name: "Claude Code" } },
  { address: "t3", pane: "p3", space: "sp2", tab: "tb3", status: "blocked", program: { name: "OpenCode" } },
];
const machines = [{ name: null }, { name: "hilltop" }];
const kidsOf = (addr) => terminals.filter(t => t.state === "live" && t.parent === addr);
const kidStatus = () => "working";

const items = buildAgentSearchItems({
  agents, terminals, machines, spaces: [], panes: [], localLabel: "This computer",
  namedSession, namedSub, folderName, kidsOf, kidStatus,
});

assert.equal(items.length, 3);
assert.deepEqual(items.map(i => [i.address, i.isSub, i.machine, i.folder]), [
  ["hilltop/t1", false, "hilltop", "ripple"],
  ["hilltop/t2", true, "hilltop", "ripple"],
  ["t3", false, "This computer", "amber"],
]);
assert.equal(items[1].parentTitle, "Ripple Agent");

assert.equal(filterAgentSearch(items, "").length, 3);
assert.deepEqual(filterAgentSearch(items, "npu").map(i => i.address), ["hilltop/t2"]);
assert.deepEqual(filterAgentSearch(items, "amber search").map(i => i.address), ["t3"]);
assert.deepEqual(filterAgentSearch(items, "hilltop ripple").map(i => i.address), ["hilltop/t1", "hilltop/t2"]);
assert.deepEqual(filterAgentSearch(items, "ripple").map(i => i.address), ["hilltop/t1", "hilltop/t2"]);

console.log("agent-search ok");
