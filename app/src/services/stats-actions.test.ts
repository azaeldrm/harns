import { agentActions } from "./agent-actions";
import { parseExtra, parseProbe } from "./machine-stats";

describe("machine stats", () => {
  it("parses the probe's JSON into CPU, memory and per-GPU load", () => {
    const s = parseProbe('{"cpu": 32.5, "memory": 61.2, "gpus": {"nvidia": ["GPU-aaa, 86", "GPU-bbb, 10"]}}\n');
    expect(s.cpu).toBe(32.5);
    expect(s.memory).toBe(61.2);
    expect(s.gpus).toEqual([{ id: "GPU-aaa", load: 86 }, { id: "GPU-bbb", load: 10 }]);
  });
  it("survives a probe that printed nothing useful", () => {
    expect(parseProbe("python3: not found")).toEqual({ cpu: null, memory: null, gpus: [] });
  });
  it("parses df into disks (one per device) and the system name", () => {
    const out = "/dev/nvme0n1p2 975175260 412001280 513559052 45% /\n/dev/nvme0n1p2 975175260 412001280 513559052 45% /home\n/dev/sda1 1953513560 1581000000 372513560 81% /mnt/models\n---\nPop!_OS 24.04 LTS\n";
    const e = parseExtra(out);
    expect(e.disks.map((d) => d.mount)).toEqual(["/", "/mnt/models"]);
    expect(e.disks[1].used / e.disks[1].size).toBeCloseTo(0.81, 2);
    expect(e.system).toBe("Pop!_OS 24.04 LTS");
  });
});

describe("agent actions", () => {
  const conn = { call: jest.fn(async () => ({})) };
  beforeEach(() => conn.call.mockClear());
  const cases: { name: string; act: () => Promise<unknown>; method: string; params: object; timeout?: number }[] = [
    { name: "interrupt", act: () => agentActions(conn, "t7").interrupt(), method: "terminal.interrupt", params: { terminal: "t7" }, timeout: 30000 },
    { name: "pin", act: () => agentActions(conn, "t7").pin(true), method: "terminal.label", params: { terminal: "t7", labels: { "herdr.pinned": "1" } } },
    { name: "unpin", act: () => agentActions(conn, "t7").pin(false), method: "terminal.label", params: { terminal: "t7", labels: { "herdr.pinned": "" } } },
    { name: "rename", act: () => agentActions(conn, "t7").rename(" Spec review "), method: "terminal.label", params: { terminal: "t7", labels: { "harns.title": "Spec review" } } },
    { name: "close", act: () => agentActions(conn, "t7").close(), method: "terminal.kill", params: { terminal: "t7" } },
  ];
  it.each(cases)("$name calls the right hc method", async ({ act, method, params, timeout }) => {
    await act();
    expect(conn.call).toHaveBeenCalledWith(method, params, ...(timeout ? [timeout] : []));
  });
});
