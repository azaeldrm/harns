import { families, walk } from "./agent-walk";

const agent = (address: string, created_ms: number, more: object = {}) => ({ address, created_ms, state: "live", status: { state: "idle" }, title: address, cwd: "/srv/work/ripple", foreground: { argv: ["claude"], name: "claude" }, labels: {}, ...more });
const shell = (address: string) => ({ ...agent(address, 9), foreground: { argv: ["bash"], name: "bash" }, status: undefined });
const on = (...list: { address: string }[]) => ({ seq: 1, terminals: Object.fromEntries(list.map((t) => [t.address, t])) });
const machines = [{ id: "hilltop" }, { id: "empty" }, { id: "hilltop-compute" }];
const byMachine = {
  hilltop: on(agent("t1", 1), agent("t2", 2, { labels: { "herdr.pinned": "1" } }), agent("t3", 3, { parent: "t1" }), agent("t4", 4, { parent: "t3" }), shell("t5")),
  "hilltop-compute": on(agent("t1", 1), agent("t2", 2)),
};
const list = families(machines, byMachine, ["hilltop-compute/t2@2", "hilltop-compute/t1@1"]);

describe("walking the agents", () => {
  it("goes in the tree's order: pinned first, then as ordered, sub-agents under theirs, no terminals", () => {
    expect(list.map((f) => f.agent)).toEqual(["hilltop/t2", "hilltop/t1", "hilltop-compute/t2", "hilltop-compute/t1"]);
    expect(list[1].subs).toEqual(["hilltop/t3", "hilltop/t4"]);
  });

  it.each([
    ["the next agent", "agentDown", "hilltop/t2", "hilltop/t1"],
    ["on to the next machine's", "agentDown", "hilltop/t1", "hilltop-compute/t2"],
    ["round at the end", "agentDown", "hilltop-compute/t1", "hilltop/t2"],
    ["the one before", "agentUp", "hilltop/t2", "hilltop-compute/t1"],
    ["from a sub-agent, its agent's neighbours", "agentUp", "hilltop/t4", "hilltop/t2"],
    ["with none shown, the first", "agentDown", undefined, "hilltop/t2"],
    ["with none shown, the last", "agentUp", undefined, "hilltop-compute/t1"],
    ["with one that's gone, the first", "agentDown", "hilltop/t99", "hilltop/t2"],
    ["the next machine's first, past an empty one", "machineDown", "hilltop/t1", "hilltop-compute/t2"],
    ["round to the first machine", "machineDown", "hilltop-compute/t1", "hilltop/t2"],
    ["the machine before", "machineUp", "hilltop-compute/t1", "hilltop/t2"],
    ["into the sub-agents", "subDown", "hilltop/t1", "hilltop/t3"],
    ["deeper", "subDown", "hilltop/t3", "hilltop/t4"],
    ["back to the agent", "subDown", "hilltop/t4", "hilltop/t1"],
    ["the last sub-agent", "subUp", "hilltop/t1", "hilltop/t4"],
    ["no sub-agents", "subDown", "hilltop/t2", null],
    ["another key", "enter", "hilltop/t2", null],
  ] as const)("%s", (_name, key, from, to) => { expect(walk(key, list, from)).toBe(to); });

  it("stays put with one machine, one agent or none", () => {
    const one = families([{ id: "hilltop" }], { hilltop: on(agent("t1", 1), agent("t2", 2)) }, []);
    expect(walk("machineDown", one, one[1].agent)).toBeNull();
    expect(walk("agentDown", one.slice(0, 1), one[0].agent)).toBeNull();
    expect(walk("agentDown", [], undefined)).toBeNull();
  });
});
