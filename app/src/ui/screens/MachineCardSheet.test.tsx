import { act, render } from "@testing-library/react-native";
import { HarnsPhone, type PhoneDeviceInfo } from "harns-phone";
import { readDetails } from "@/services/machine-details";
import { readStats } from "@/services/machine-stats";
import { useMachines } from "@/stores";
import { THIS_PHONE } from "@/stores/machines";
import { MachineCardSheet } from "./MachineCardSheet";

let mockMachine = "m1";
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ machine: mockMachine }) }));
const mockConn = { call: jest.fn(async () => ({ version: "0.1.23" })) };
let mockServiceConn: typeof mockConn | undefined = mockConn;
jest.mock("@/services/links", () => ({ links: { service: () => (mockServiceConn ? { conn: mockServiceConn } : undefined) } }));
jest.mock("@/services/machine-stats", () => ({
  readStats: jest.fn(async () => ({ cpu: 1, memory: 89, gpus: [{ id: "0", load: 0 }, { id: "1", load: 3 }], disks: [{ mount: "/", used: 5e11, size: 2e12 }], system: "Pop!_OS 24.04 LTS" })),
}));
jest.mock("@/services/machine-details", () => ({
  ...jest.requireActual("@/services/machine-details"),
  readDetails: jest.fn(async () => ({
    os: "Pop!_OS 24.04 LTS", kernel: "6.9", uptime: 1807063, board: "ASUSTeK ROG STRIX X570-E GAMING", ip: "100.64.0.10", hc: "0.9.1",
    cpu: { model: "AMD Ryzen 9 5900X", cores: 12, threads: 24, temp: 54.5 }, memory: { total: 128 * 1024 ** 3, available: 14 * 1024 ** 3 },
    load: [0.84, 0.81, 0.64], disks: [{ mount: "/", total: 2e12, free: 1.5e12 }, { mount: "/srv/disk", total: 4e12, free: 1e12 }],
    gpus: [0, 1].map(() => ({ name: "NVIDIA GeForce RTX 3090", load: 0, memUsed: 4 * 1024 ** 3, memTotal: 24 * 1024 ** 3, temp: 48, power: 17, powerLimit: 350 })),
  })),
}));

const phoneInfo = (over: Partial<PhoneDeviceInfo> = {}): PhoneDeviceInfo => ({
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
  mockMachine = "m1";
  mockServiceConn = mockConn;
  useMachines.setState({ machines: [{ id: "m1", name: "hilltop-compute" } as any], states: {} });
});

describe("machine card", () => {
  it("shows what the desktop's card does: system, uptime, address, hc, CPU, memory, each GPU, every disk, the board", async () => {
    const v = await render(<MachineCardSheet />);
    await act(async () => {});
    for (const text of ["Pop!_OS 24.04 LTS · up 20d 21h", "100.64.0.10 · hc 0.9.1", "AMD Ryzen 9 5900X", "55°C", "12 cores · 24 threads · load 0.84 0.81 0.64",
      "114 GB / 128 GB", "4.0 GB / 24.0 GB", "Disk /", "Disk /srv/disk", "ASUSTeK ROG STRIX X570-E GAMING", "350 W"]) {
      expect(v.queryAllByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))).length).toBeGreaterThan(0);
    }
    expect(v.getAllByText("RTX 3090").length).toBe(2); // the rings are named for their GPUs
    expect(v.getAllByText("NVIDIA GeForce RTX 3090").length).toBe(2);
  });
  it("only shows the machine: starting an agent or a terminal is the + menu's", async () => {
    const v = await render(<MachineCardSheet />);
    expect(v.queryByLabelText("New agent here")).toBeNull();
    expect(v.queryByLabelText("New terminal")).toBeNull();
    expect(v.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("This phone card", () => {
  beforeEach(() => {
    mockMachine = THIS_PHONE.id;
    jest.mocked(HarnsPhone.hasToolset).mockReturnValue(true);
    jest.mocked(HarnsPhone.status).mockReturnValue({ unpacked: true, commands: ["pi", "codex"] });
    jest.mocked(HarnsPhone.deviceInfo).mockResolvedValue(phoneInfo());
    useMachines.setState({ machines: [THIS_PHONE], states: { [THIS_PHONE.id]: { state: "connected" } } });
  });

  it("reads hardware, battery and harns toolset natively instead of shell probes", async () => {
    const v = await render(<MachineCardSheet />);
    await act(async () => {});
    expect(readStats).not.toHaveBeenCalled();
    expect(readDetails).not.toHaveBeenCalled();
    expect(HarnsPhone.deviceInfo).toHaveBeenCalled();

    for (const text of [
      "This phone",
      "Android 15 (API 35) · up 3d 4h",
      "Google Pixel 9 · hc 0.1.23",
      "Google Tensor G4",
      "8 cores",
      "7.5 GB / 12.0 GB",
      "62.0 GB / 128 GB",
      "84% · charging",
      "hc running · tools a1b2c3d4e5f60718",
      "Codex · Pi 1.11.0",
    ]) {
      expect(v.queryAllByText(text).length).toBeGreaterThan(0);
    }
    expect(v.getByLabelText("RAM 63%")).toBeTruthy();
    expect(v.getByLabelText("Storage 48%")).toBeTruthy();
    expect(v.getByLabelText("Battery 84%")).toBeTruthy();
    expect(v.queryByLabelText(/^CPU /)).toBeNull(); // omitted when /proc/stat is restricted
  });

  it("shows CPU ring and load averages when Android allows reading them", async () => {
    jest.mocked(HarnsPhone.deviceInfo).mockResolvedValue(phoneInfo({
      cpuPercent: 27,
      cpuLoad: [0.42, 0.38, 0.31],
      batteryCharging: false,
    }));
    const v = await render(<MachineCardSheet />);
    await act(async () => {});
    expect(v.getByLabelText("CPU 27%")).toBeTruthy();
    expect(v.getByText("8 cores · load 0.42 0.38 0.31")).toBeTruthy();
    expect(v.getAllByText("84%")).toHaveLength(2);
    expect(v.queryByText(/charging/)).toBeNull();
  });

  it("still renders device readings when hc is stopped and tools are not unpacked", async () => {
    mockServiceConn = undefined;
    useMachines.setState({ machines: [THIS_PHONE], states: { [THIS_PHONE.id]: { state: "offline" } } });
    jest.mocked(HarnsPhone.status).mockReturnValue({ unpacked: false, commands: [] });
    jest.mocked(HarnsPhone.deviceInfo).mockResolvedValue(phoneInfo({ toolsVersion: null, piVersion: null, batteryCharging: false }));
    const v = await render(<MachineCardSheet />);
    await act(async () => {});
    expect(v.getByText("Google Pixel 9")).toBeTruthy();
    expect(v.getByText("hc stopped · tools not unpacked")).toBeTruthy();
  });

  it("refreshes native readings every 5 s like other machine cards", async () => {
    jest.useFakeTimers();
    try {
      jest.mocked(HarnsPhone.deviceInfo)
        .mockResolvedValueOnce(phoneInfo({ batteryLevel: 84 }))
        .mockResolvedValueOnce(phoneInfo({ batteryLevel: 85 }));
      const v = await render(<MachineCardSheet />);
      await act(async () => {});
      expect(v.getByLabelText("Battery 84%")).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(5000); });
      expect(v.getByLabelText("Battery 85%")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
