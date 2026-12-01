import { DETAILS_ARGV, gpuShort, parseDetails, readDetails, upFor } from "./machine-details";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const RAW = {
  host: "homelab-compute", os: "Pop!_OS 24.04 LTS", kernel: "6.9", uptime: 1807063, board: "ASUSTeK ROG STRIX X570-E GAMING",
  cpu: { model: "AMD Ryzen 9 5900X 12-Core Processor", cores: 12, threads: 24, temp: 54.5 },
  memory: { total: 134960508928, available: 20e9 }, load: [0.84, 0.81, 0.64],
  disks: [{ mount: "/", total: 2e12, free: 1.5e12 }, { mount: "/srv/data", total: 4e12, free: 1e12 }],
  nvidia: ["NVIDIA GeForce RTX 3090, 12, 4096, 24576, 48, 16.86, 350.00"],
};

describe("machine details (as the desktop's machine card)", () => {
  it("runs the desktop's Linux probe with python3", () => {
    expect(DETAILS_ARGV[0]).toBe("python3");
    expect(DETAILS_ARGV[1]).toBe("-c");
    expect(DETAILS_ARGV[2]).toContain("/proc/meminfo");
  });
  it("reads the probe's JSON into the card's shape: CPU, memory, every disk, each GPU's VRAM, temperature and power", () => {
    const d = parseDetails(`${JSON.stringify(RAW)}\n`)!;
    expect(d.cpu).toEqual({ model: "AMD Ryzen 9 5900X 12-Core Processor", cores: 12, threads: 24, temp: 54.5 });
    expect(d.disks.map((k) => k.mount)).toEqual(["/", "/srv/data"]);
    expect(d.gpus[0]).toMatchObject({ name: "NVIDIA GeForce RTX 3090", load: 12, temp: 48, power: 16.86, powerLimit: 350 });
    expect(d.gpus[0].memTotal).toBe(24576 * 1048576);
    expect(d.board).toBe("ASUSTeK ROG STRIX X570-E GAMING");
  });
  it("a probe that printed no JSON reads as nothing", () => {
    expect(parseDetails("Traceback (most recent call last)")).toBeNull();
  });
  it("adds the tailnet address and hc version", async () => {
    const conn = { call: jest.fn(async (method: string, p: any) => {
      if (method === "server.status") return { version: "0.9.1" };
      return { stdout: b64(p.argv[0] === "python3" ? JSON.stringify(RAW) : "100.96.252.75\n") };
    }) };
    const d = await readDetails(conn);
    expect(d).toMatchObject({ ip: "100.96.252.75", hc: "0.9.1", os: "Pop!_OS 24.04 LTS" });
  });
  it("uptime and GPU labels read as on the card", () => {
    expect([540, 18720, 1807063].map(upFor)).toEqual(["up 9m", "up 5h 12m", "up 20d 21h"]);
    expect(upFor(null)).toBe("");
    expect(gpuShort("NVIDIA GeForce RTX 3090")).toBe("RTX 3090");
    expect(gpuShort("NVIDIA RTX A6000")).toBe("RTX A6000");
  });
});
