import { act, renderHook } from "@testing-library/react-native";
import { useThrottled } from "./useThrottled";

type Props = { value: string; on: boolean };
const render = (value: string, on = true) => renderHook((p: Props) => useThrottled(p.value, 1000, p.on), { initialProps: { value, on } });
const tick = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

/** The ids of the hook's pending-change timers (React has timers of its own; time stands still, so a wait is 1000). */
let waits: () => unknown[];

describe("useThrottled", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    const set = jest.spyOn(globalThis, "setTimeout");
    waits = () => set.mock.calls.flatMap((c, i) => (c[1] === 1000 ? [set.mock.results[i].value] : []));
  });
  afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

  it("gives the first value and the first change at once, then at most one change a second, ending on the latest", async () => {
    const h = await render("a");
    expect(h.result.current).toBe("a");
    await h.rerender({ value: "b", on: true });
    expect(h.result.current).toBe("b");
    await h.rerender({ value: "c", on: true });
    await tick(500);
    await h.rerender({ value: "d", on: true });
    await tick(499);
    expect(h.result.current).toBe("b");
    await tick(1);
    expect(h.result.current).toBe("d");
    await h.rerender({ value: "e", on: true });
    await tick(999);
    expect(h.result.current).toBe("d");
    await tick(1);
    expect(h.result.current).toBe("e");
  });

  it("after a quiet second a change shows at once", async () => {
    const h = await render("a");
    await h.rerender({ value: "b", on: true });
    await tick(1000);
    await h.rerender({ value: "c", on: true });
    expect(h.result.current).toBe("c");
  });

  it("a value that goes back before the second is up changes nothing", async () => {
    const h = await render("a");
    await h.rerender({ value: "b", on: true });
    await h.rerender({ value: "c", on: true });
    await h.rerender({ value: "b", on: true });
    await tick(1000);
    expect(h.result.current).toBe("b");
  });

  it("off, it is the value itself, with no timers", async () => {
    const h = await render("a", false);
    await h.rerender({ value: "b", on: false });
    await h.rerender({ value: "c", on: false });
    expect(h.result.current).toBe("c");
    expect(waits()).toEqual([]);
  });

  it("switched on, it starts from the value there is; switched off, it drops what was pending", async () => {
    const clear = jest.spyOn(globalThis, "clearTimeout");
    const h = await render("a", false);
    await h.rerender({ value: "b", on: false });
    await h.rerender({ value: "b", on: true });
    expect(h.result.current).toBe("b");
    await h.rerender({ value: "c", on: true });
    await h.rerender({ value: "d", on: true });
    await h.rerender({ value: "d", on: false });
    expect(h.result.current).toBe("d");
    expect(clear).toHaveBeenCalledWith(waits()[0]);
    await h.rerender({ value: "e", on: true });
    expect(h.result.current).toBe("e");
  });

  it("unmounting clears the pending change", async () => {
    const clear = jest.spyOn(globalThis, "clearTimeout");
    const h = await render("a");
    await h.rerender({ value: "b", on: true });
    await h.rerender({ value: "c", on: true });
    expect(waits()).toHaveLength(1);
    await h.unmount();
    expect(clear).toHaveBeenCalledWith(waits()[0]);
  });
});
