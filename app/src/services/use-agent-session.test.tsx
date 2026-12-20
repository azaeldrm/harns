import { act, renderHook } from "@testing-library/react-native";

const mockOpen = jest.fn();
const mockPoke = jest.fn();
const mockClose = jest.fn();
const mockSetRecorded = jest.fn();
const mockSetPaused = jest.fn();

jest.mock("./reading", () => ({
  READ: new Set(["claude-code"]),
  sessionKey: (m: string, a: string, c: number) => `${m}/${a}@${c}`,
  SessionReader: jest.fn().mockImplementation(function (this: any, t: any) {
    this.key = `${t.machineId}/${t.address}@${t.createdMs}`;
    this.open = mockOpen;
    this.poke = mockPoke;
    this.close = mockClose;
    this.setRecorded = mockSetRecorded;
    this.setPaused = mockSetPaused;
  }),
}));
jest.mock("@/storage/db", () => ({ database: () => null }));

import { useTerminals } from "@/stores";
import { useAgentSession } from "./use-agent-session";

describe("useAgentSession", () => {
  beforeEach(() => {
    mockOpen.mockClear(); mockPoke.mockClear(); mockClose.mockClear();
    mockSetRecorded.mockClear(); mockSetPaused.mockClear();
    useTerminals.setState({ byMachine: { m1: { terminals: {
      t1: { address: "t1", created_ms: 100, pid: 1, cwd: "/w", foreground: { argv: ["claude"] }, status: { state: "idle", app: "claude-code" }, turn: 1, title: "one" },
    } } } } as any);
  });

  it("opens once on mount without firing a duplicate poke, and pokes on subsequent terminal updates", async () => {
    const { result, unmount } = await renderHook(() => useAgentSession("m1", "t1"));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockPoke).toHaveBeenCalledTimes(0);

    await act(() => {
      useTerminals.setState({ byMachine: { m1: { terminals: {
        t1: { address: "t1", created_ms: 100, pid: 1, cwd: "/w", foreground: { argv: ["claude"] }, status: { state: "working", app: "claude-code" }, turn: 2, title: "one" },
      } } } } as any);
    });
    expect(mockPoke).toHaveBeenCalledTimes(1);

    await act(() => { result.current.setActive(false); });
    expect(mockSetPaused).toHaveBeenCalledWith(true);

    await unmount();
    expect(mockClose).toHaveBeenCalledTimes(1);
  });
});
