import { HarnsPhone, type PhoneDeviceInfo } from "harns-phone";
import { useMachines } from "@/stores";
import { THIS_PHONE } from "@/stores/machines";
import { deviceName, readPhoneDetails, thisPhoneStatus } from "./phone-details";

const sampleInfo = (over: Partial<PhoneDeviceInfo> = {}): PhoneDeviceInfo => ({
  manufacturer: "Google",
  model: "Pixel 9",
  androidVersion: "15",
  sdkInt: 35,
  cpuModel: "Google Tensor G4",
  cpuCores: 8,
  cpuLoad: null,
  cpuPercent: null,
  memoryTotal: 12 * 1024 ** 3,
  memoryAvailable: 4.5 * 1024 ** 3,
  storageTotal: 128 * 1024 ** 3,
  storageAvailable: 66 * 1024 ** 3,
  batteryLevel: 84,
  batteryCharging: true,
  uptimeSec: 273_600,
  toolsVersion: "a1b2c3d4e5f60718",
  piVersion: "1.11.0",
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(HarnsPhone.hasToolset).mockReturnValue(true);
  jest.mocked(HarnsPhone.status).mockReturnValue({ unpacked: true, commands: ["pi", "codex"] });
  jest.mocked(HarnsPhone.deviceInfo).mockResolvedValue(sampleInfo());
  useMachines.setState({ machines: [THIS_PHONE], states: { [THIS_PHONE.id]: { state: "connected" } } });
});

describe("deviceName", () => {
  it("joins maker and model, capitalizing lowercase makers and avoiding duplicates", () => {
    expect(deviceName("Google", "Pixel 9")).toBe("Google Pixel 9");
    expect(deviceName("samsung", "SM-S928B")).toBe("Samsung SM-S928B");
    expect(deviceName("ONYX", "ONYX BOOX Palma")).toBe("ONYX BOOX Palma");
    expect(deviceName("OnePlus", "13")).toBe("OnePlus 13");
    expect(deviceName("", "Pixel 9")).toBe("Pixel 9");
    expect(deviceName("google", "")).toBe("Google");
  });
});

describe("thisPhoneStatus", () => {
  it("returns null when the build has no toolset", () => {
    jest.mocked(HarnsPhone.hasToolset).mockReturnValue(false);
    expect(thisPhoneStatus()).toBeNull();
    expect(HarnsPhone.status).not.toHaveBeenCalled();
  });

  it("reports unpacked state, hc connection and installed harnesses", () => {
    expect(thisPhoneStatus()).toEqual({ toolsUnpacked: true, hcConnected: true, harnesses: ["codex", "pi"] });
  });
});

describe("readPhoneDetails", () => {
  it("combines native device info, toolset status and hc version", async () => {
    const conn = { call: jest.fn(async () => ({ version: "0.1.23" })) } as any;
    const d = await readPhoneDetails(THIS_PHONE.id, conn);
    expect(d).toEqual({
      device: "Google Pixel 9",
      os: "Android 15 (API 35)",
      uptime: 273_600,
      cpu: { model: "Google Tensor G4", cores: 8, load: null, percent: null },
      memory: { total: 12 * 1024 ** 3, available: 4.5 * 1024 ** 3 },
      storage: { total: 128 * 1024 ** 3, available: 66 * 1024 ** 3 },
      battery: { level: 84, charging: true },
      hc: { version: "0.1.23", connected: true, state: "connected" },
      tools: { unpacked: true, version: "a1b2c3d4e5f60718" },
      harnesses: [
        { id: "codex", name: "Codex", version: null },
        { id: "pi", name: "Pi", version: "1.11.0" },
      ],
    });
    expect(conn.call).toHaveBeenCalledWith("server.status", {});
  });

  it("still returns native readings when hc is offline or server.status fails", async () => {
    useMachines.setState({ machines: [THIS_PHONE], states: { [THIS_PHONE.id]: { state: "offline" } } });
    jest.mocked(HarnsPhone.status).mockReturnValue({ unpacked: false, commands: [] });
    jest.mocked(HarnsPhone.deviceInfo).mockResolvedValue(sampleInfo({ toolsVersion: null, piVersion: null, batteryCharging: false }));
    const conn = { call: jest.fn(async () => { throw new Error("closed"); }) } as any;
    const d = await readPhoneDetails(THIS_PHONE.id, conn);
    expect(d.hc).toEqual({ version: "", connected: false, state: "offline" });
    expect(d.tools).toEqual({ unpacked: false, version: null });
    expect(d.harnesses).toEqual([]);
    expect(d.battery).toEqual({ level: 84, charging: false });
  });
});
