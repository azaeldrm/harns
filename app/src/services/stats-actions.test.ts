import { agentActions } from "./agent-actions";
import { EXTRA_SCRIPT, PROBE_ARGV, parseExtra, parseProbeSample, readProbe, readStats } from "./machine-stats";

const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("machine stats", () => {
  it("parses a probe sample in core machineRows shape with GPU lines and timestamp", () => {
    const s = parseProbeSample('{"cpu": 12.5, "memory": 48, "gpus": {"nvidia": ["GPU-aaa, 86", "GPU-bbb, 10"]}}\n', 12345);
    expect(s).toEqual({ cpu: 12.5, memory: 48, gpu: ["GPU-aaa, 86", "GPU-bbb, 10"], at: 12345 });
    expect(parseProbeSample("python3: not found", 12345)).toBeNull();
    expect(parseProbeSample("{}", 12345)).toBeNull();
  });
  it("readProbe runs only the CPU/memory/GPU probe without the disks command", async () => {
    const conn = {
      call: jest.fn(async () => ({ code: 0, stdout: b64('{"cpu": 20, "memory": 55, "gpus": {"nvidia": ["g0, 42"]}}') })),
    };
    const sample = await readProbe(conn as never);
    expect(conn.call).toHaveBeenCalledTimes(1);
    expect(conn.call).toHaveBeenCalledWith("machine.exec", { argv: PROBE_ARGV, timeout: 15 });
    expect(sample).toMatchObject({ cpu: 20, memory: 55, gpu: ["g0, 42"] });
    expect(typeof sample?.at).toBe("number");
  });
  it("readProbe returns null when the probe exits non-zero", async () => {
    const conn = { call: jest.fn(async () => ({ code: 1, stdout: "", stderr: b64("no python") })) };
    await expect(readProbe(conn as never)).resolves.toBeNull();
  });
  it("readStats still runs both the probe and the disks script", async () => {
    const conn = {
      call: jest.fn(async (_m: string, p: { argv: string[] }) =>
        p.argv[0] === "sh"
          ? { code: 0, stdout: b64("/dev/sda1 1000 500 500 50% /\n---\nLinux\n") }
          : { code: 0, stdout: b64('{"cpu": 10, "memory": 30, "gpus": {"nvidia": ["g0, 42"]}}') },
      ),
    };
    const full = await readStats(conn as never);
    expect(conn.call).toHaveBeenCalledWith("machine.exec", { argv: PROBE_ARGV, timeout: 15 });
    expect(conn.call).toHaveBeenCalledWith("machine.exec", { argv: ["sh", "-c", EXTRA_SCRIPT], timeout: 15 });
    expect(full).toMatchObject({ cpu: 10, memory: 30, gpus: [{ id: "g0", load: 42 }], system: "Linux" });
    expect(full.disks).toHaveLength(1);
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
