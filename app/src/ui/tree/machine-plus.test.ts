import { links } from "@/services/links";
import { MACHINE_MENU_SIZE, anchorFromPress, canStartOnMachine, launchMachineTerminal, menuPosition } from "./machine-plus";

const mockConn = { call: jest.fn(async () => ({ address: "t42" })) };
jest.mock("@/services/links", () => ({ links: { service: jest.fn() } }));
const service = links.service as jest.Mock;

describe("machine + menu helpers", () => {
  beforeEach(() => {
    mockConn.call.mockClear();
    service.mockReset();
    service.mockReturnValue({ conn: mockConn });
  });

  it("canStartOnMachine allows starting only when connected", () => {
    expect(canStartOnMachine("connected")).toBe(true);
    expect(canStartOnMachine("offline")).toBe(false);
    expect(canStartOnMachine("connecting")).toBe(false);
    expect(canStartOnMachine("incompatible")).toBe(false);
    expect(canStartOnMachine(undefined)).toBe(false);
  });

  it("menuPosition opens below and right-aligned to the + button when there is room", () => {
    const pos = menuPosition({ x: 358, y: 120, width: 36, height: 36 }, { width: 400, height: 850 });
    expect(pos).toEqual({ top: 160, left: 214 });
  });

  it("menuPosition aligns under a drawer's + button inside the viewport", () => {
    const pos = menuPosition({ x: 302, y: 120, width: 36, height: 36 }, { width: 400, height: 850 });
    expect(pos).toEqual({ top: 160, left: 162 });
  });

  it("menuPosition flips above the + button near the bottom edge", () => {
    const pos = menuPosition({ x: 358, y: 760, width: 36, height: 36 }, { width: 400, height: 850 });
    expect(pos).toEqual({ top: 760 - MACHINE_MENU_SIZE.height - 4, left: 214 });
  });

  it("menuPosition clamps inside viewport margins and falls back when unmeasured", () => {
    expect(menuPosition({ x: 4, y: 4, width: 36, height: 36 }, { width: 400, height: 850 })).toEqual({ top: 44, left: 10 });
    expect(menuPosition(null, { width: 400, height: 850 }, MACHINE_MENU_SIZE, 96)).toEqual({ top: 96, left: 214 });
  });

  it("anchorFromPress estimates the button rect from touch coordinates and ignores missing/zero coords", () => {
    expect(anchorFromPress({ nativeEvent: { pageX: 376, pageY: 138, locationX: 18, locationY: 18 } })).toEqual({ x: 358, y: 120, width: 36, height: 36 });
    expect(anchorFromPress({ nativeEvent: { pageX: 0, pageY: 0 } })).toBeNull();
    expect(anchorFromPress(undefined)).toBeNull();
  });

  it("launchMachineTerminal starts a login shell in the machine's latest herdr space when connected", async () => {
    const address = await launchMachineTerminal("m1", "connected", {
      t1: { address: "t1", created_ms: 10, labels: { "herdr.space": "sp-old" } },
      t2: { address: "t2", created_ms: 20, labels: { "herdr.space": "sp-new" } },
    });
    expect(address).toBe("t42");
    expect(mockConn.call).toHaveBeenCalledWith("terminal.run", expect.objectContaining({
      line: expect.stringContaining("-l"),
      labels: { "herdr.space": "sp-new" },
      no_parent: true,
    }));
  });

  it("launchMachineTerminal returns null without calling hc when disconnected or missing a link", async () => {
    expect(await launchMachineTerminal("m1", "offline", {})).toBeNull();
    expect(await launchMachineTerminal("m1", "connecting", {})).toBeNull();
    expect(await launchMachineTerminal("m1", "incompatible", {})).toBeNull();
    service.mockReturnValue(undefined);
    expect(await launchMachineTerminal("m1", "connected", {})).toBeNull();
    expect(mockConn.call).not.toHaveBeenCalled();
  });
});
