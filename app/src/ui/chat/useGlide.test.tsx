import { act, renderHook } from "@testing-library/react-native";
import { useGlide } from "./useGlide";

describe("scrolling the chat from the keyboard", () => {
  const to = jest.fn();
  const last = () => to.mock.calls.at(-1)![0];
  beforeEach(() => { jest.useFakeTimers(); to.mockClear(); });
  afterEach(() => { jest.useRealTimers(); });
  const start = async (y: number, end: number) => {
    const { result } = await renderHook(() => useGlide({ current: { scrollToOffset: to } as never }));
    result.current.scrolled(y, end);
    return result.current;
  };

  it("a press goes a few lines", async () => {
    const g = await start(100, 5000);
    g.glide(1); g.endGlide();
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(to.mock.calls).toEqual([[{ offset: 172, animated: true }]]);
  });

  it("held, it goes on until let go", async () => {
    const g = await start(100, 5000);
    g.glide(1);
    await act(async () => { jest.advanceTimersByTime(660); });
    const at = last().offset;
    expect(at).toBeGreaterThan(700);
    expect(at).toBeLessThan(1000);
    g.endGlide();
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(last().offset).toBe(at);
  });

  it("stops at both ends", async () => {
    const g = await start(20, 400);
    g.glide(-1);
    expect(last().offset).toBe(0);
    g.glide(1);
    await act(async () => { jest.advanceTimersByTime(1500); });
    expect(last().offset).toBe(400);
    g.endGlide();
  });

  it("works on a chat not scrolled yet, whose end nobody has told", async () => {
    const { result } = await renderHook(() => useGlide({ current: { scrollToOffset: to } as never }));
    result.current.glide(1);
    result.current.endGlide();
    expect(last()).toEqual({ offset: 72, animated: true });
  });
});
