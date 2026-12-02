import { act, renderHook } from "@testing-library/react-native";
import { useViewMode } from "./useViewMode";

const settings = { openAsChat: true, defaultView: "chat" as const };
const kept = () => { const m = new Map<string, "chat" | "terminal">(); return { get: (k: string) => m.get(k), set: (k: string, v: any) => (v ? m.set(k, v) : m.delete(k)) }; };

describe("an agent's view", () => {
  it("a just-started terminal opens in Terminal, then turns to Chat once its program is known", async () => {
    const views = kept();
    const h = await renderHook(({ readable }: { readable: boolean }) => useViewMode("m/t1", readable, settings, views), { initialProps: { readable: false } });
    expect(h.result.current[0]).toBe("terminal");
    await act(async () => h.rerender({ readable: true }));
    expect(h.result.current[0]).toBe("chat");
  });
  it("a view the person picked stays", async () => {
    const views = kept();
    const h = await renderHook(({ readable }: { readable: boolean }) => useViewMode("m/t2", readable, settings, views), { initialProps: { readable: false } });
    await act(async () => h.result.current[1]("terminal"));
    await act(async () => h.rerender({ readable: true }));
    expect(h.result.current[0]).toBe("terminal");
  });
});
