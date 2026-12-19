import { machineRows } from "@harns/core/model/agents.js";
import { fromSnapshot, tree } from "@harns/core/model/terminals.js";
import { blockShift, clampDragY, edgeScrollStep, groupAgentBlocks, targetSlot } from "./agent-drag";

describe("agent drag geometry", () => {
  it("groups pinned agents, unpinned agents with their sub-agents, and trailing shells", () => {
    const claude = { status: { app: "claude-code", state: "idle" }, state: "live" };
    const snap = fromSnapshot({
      seq: 1,
      terminals: [
        { address: "p1", created_ms: 1, ...claude, labels: { "herdr.pinned": "1" } },
        { address: "a1", created_ms: 2, ...claude },
        { address: "a1s", created_ms: 3, parent: "a1", ...claude },
        { address: "a2", created_ms: 4, ...claude },
        { address: "sh", created_ms: 5, state: "live", foreground: { name: "bash" } },
      ],
    });
    const rows = machineRows(tree(snap));
    const grouped = groupAgentBlocks(rows, (r) => `m1/${r.view.address}@${r.view.createdMs}`);
    expect(grouped.pinned.map((b) => b.row.view.address)).toEqual(["p1"]);
    expect(grouped.unpinned.map((b) => [b.row.view.address, b.subs.map((s) => s.view.address)])).toEqual([
      ["a2", []],
      ["a1", ["a1s"]],
    ]);
    expect(grouped.terminals.map((r) => r.view.address)).toEqual(["sh"]);
  });

  it("clamps dragY strictly inside the group's vertical bounds", () => {
    const heights = [60, 120, 60];
    expect(clampDragY(heights, 0, -50)).toBe(0);
    expect(clampDragY(heights, 0, 500)).toBe(180);
    expect(clampDragY(heights, 1, -200)).toBe(-60);
    expect(clampDragY(heights, 1, 200)).toBe(60);
    expect(clampDragY(heights, 2, 50)).toBe(0);
    expect(clampDragY(heights, 2, -500)).toBe(-180);
  });

  it("computes monotonic target slots for variable-height blocks without boundary oscillation", () => {
    // tall parent+sub block (120) over short sibling (60): crosses at half of 60 (30)
    expect(targetSlot([120, 60], 0, 29)).toBe(0);
    expect(targetSlot([120, 60], 0, 30)).toBe(1);
    // reverse: short sibling (60) over tall block (120): crosses at half of 120 (60)
    expect(targetSlot([60, 120], 0, 59)).toBe(0);
    expect(targetSlot([60, 120], 0, 60)).toBe(1);
    // dragging bottom tall block up over short block: crosses at -30
    expect(targetSlot([60, 120], 1, -29)).toBe(1);
    expect(targetSlot([60, 120], 1, -31)).toBe(0);
  });

  it("shifts intervening blocks by the dragged block's height", () => {
    expect(blockShift(0, 0, 2, 100)).toBe(0);
    expect(blockShift(1, 0, 2, 100)).toBe(-100);
    expect(blockShift(2, 0, 2, 100)).toBe(-100);
    expect(blockShift(3, 0, 2, 100)).toBe(0);
    expect(blockShift(0, 2, 0, 80)).toBe(80);
    expect(blockShift(1, 2, 0, 80)).toBe(80);
    expect(blockShift(2, 2, 0, 80)).toBe(0);
  });

  it("auto-scrolls near the top and bottom edges and stops at boundaries or in the middle", () => {
    expect(edgeScrollStep(110, 100, 500, 100, 1200)).toBeLessThan(0);
    expect(edgeScrollStep(110, 100, 500, 0, 1200)).toBe(0);
    expect(edgeScrollStep(350, 100, 500, 100, 1200)).toBe(0);
    expect(edgeScrollStep(590, 100, 500, 100, 1200)).toBeGreaterThan(0);
    expect(edgeScrollStep(590, 100, 500, 700, 1200)).toBe(0);
  });
});
