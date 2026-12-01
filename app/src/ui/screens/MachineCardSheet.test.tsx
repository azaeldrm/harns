import { act, fireEvent, render } from "@testing-library/react-native";
import { useMachines } from "@/stores";
import { MachineCardSheet } from "./MachineCardSheet";

jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ machine: "m1" }), router: { replace: jest.fn() } }));
const mockConn = { call: jest.fn(async (method: string) => (method === "terminal.run" ? { address: "t42" } : {})) };
jest.mock("@/services/links", () => ({ links: { service: () => ({ conn: mockConn }) } }));
jest.mock("@/services/machine-stats", () => ({
  readStats: jest.fn(async () => ({ cpu: 1, memory: 89, gpus: [{ id: "0", load: 0 }, { id: "1", load: 3 }], disks: [{ mount: "/", used: 5e11, size: 2e12 }], system: "Pop!_OS 24.04 LTS" })),
}));
jest.mock("@/services/machine-details", () => ({
  ...jest.requireActual("@/services/machine-details"),
  readDetails: jest.fn(async () => ({
    os: "Pop!_OS 24.04 LTS", kernel: "6.9", uptime: 1807063, board: "ASUSTeK ROG STRIX X570-E GAMING", ip: "100.96.252.75", hc: "0.9.1",
    cpu: { model: "AMD Ryzen 9 5900X", cores: 12, threads: 24, temp: 54.5 }, memory: { total: 128 * 1024 ** 3, available: 14 * 1024 ** 3 },
    load: [0.84, 0.81, 0.64], disks: [{ mount: "/", total: 2e12, free: 1.5e12 }, { mount: "/srv/data", total: 4e12, free: 1e12 }],
    gpus: [0, 1].map(() => ({ name: "NVIDIA GeForce RTX 3090", load: 0, memUsed: 4 * 1024 ** 3, memTotal: 24 * 1024 ** 3, temp: 48, power: 17, powerLimit: 350 })),
  })),
}));
const router = jest.requireMock("expo-router").router;

beforeEach(() => useMachines.setState({ machines: [{ id: "m1", name: "homelab-compute" } as any] }));

describe("machine card", () => {
  it("shows what the desktop's card does: system, uptime, address, hc, CPU, memory, each GPU, every disk, the board", async () => {
    const v = await render(<MachineCardSheet />);
    await act(async () => {});
    for (const text of ["Pop!_OS 24.04 LTS · up 20d 21h", "100.96.252.75 · hc 0.9.1", "AMD Ryzen 9 5900X", "55°C", "12 cores · 24 threads · load 0.84 0.81 0.64",
      "114 GB / 128 GB", "4.0 GB / 24.0 GB", "Disk /", "Disk /srv/data", "ASUSTeK ROG STRIX X570-E GAMING", "350 W"]) {
      expect(v.queryAllByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))).length).toBeGreaterThan(0);
    }
    expect(v.getAllByText("RTX 3090").length).toBe(2); // the rings are named for their GPUs
    expect(v.getAllByText("NVIDIA GeForce RTX 3090").length).toBe(2);
  });
  it("New terminal opens a shell there and goes to it", async () => {
    const v = await render(<MachineCardSheet />);
    await act(async () => fireEvent.press(v.getByLabelText("New terminal")));
    expect(mockConn.call).toHaveBeenCalledWith("terminal.run", expect.objectContaining({ line: expect.stringContaining("-l"), no_parent: true }));
    expect(router.replace).toHaveBeenCalledWith({ pathname: "/agent/[machine]/[address]", params: { machine: "m1", address: "t42" } });
  });
});
