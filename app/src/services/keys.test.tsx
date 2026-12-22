import { render } from "@testing-library/react-native";
import { HarnsKeys } from "harns-keys";
import { useEffect } from "react";
import { KEY_TABLE } from "./key-table";
import { pressed, startKeys, useKeyboardReady, useKeys, useTaking, useTakingEnter, type OnKey } from "./keys";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { canGoBack: jest.fn(() => true) } }));
const { router } = jest.requireMock("expo-router");
const native = HarnsKeys as unknown as Record<"start" | "take" | "back" | "hasKeyboard" | "addListener", jest.Mock>;
beforeEach(() => { jest.clearAllMocks(); });

/** What native tells `event`'s listener. */
const tell = (event: string, e?: object) => native.addListener.mock.calls.filter(([name]) => name === event).forEach(([, fn]) => fn(e));

function Takes({ onKey, part }: { onKey: OnKey; part?: boolean }) { useKeys(onKey, part); return null; }
function Ready({ ready }: { ready: () => void }) { useKeyboardReady(ready); return null; }

describe("keys", () => {
  it("go to a screen's parts, then the screen, then Back", async () => {
    const seen: string[] = [];
    const v = await render(<><Takes onKey={() => { seen.push("screen"); return false; }} /><Takes part onKey={(k) => { seen.push("part"); return k === "enter"; }} /></>);
    pressed("enter");
    expect(seen).toEqual(["part"]);
    pressed("escape");
    expect(seen).toEqual(["part", "part", "screen"]);
    expect(native.back).toHaveBeenCalledTimes(1);
    await v.unmount();
    pressed("swipe");
    expect(seen).toHaveLength(3);
    expect(native.back).toHaveBeenCalledTimes(2);
  });

  it("never take the person out of harns, and only Esc and the swipe go back", () => {
    router.canGoBack.mockReturnValueOnce(false);
    pressed("escape");
    pressed("enter");
    pressed("voice");
    expect(native.back).not.toHaveBeenCalled();
  });

  it("come from the native module once started", () => {
    startKeys();
    expect(native.start).toHaveBeenCalledWith(KEY_TABLE);
    tell("onKey", { key: "escape" });
    expect(native.back).toHaveBeenCalledTimes(1);
  });
});

describe("keys taken", () => {
  function Wants({ on }: { on: boolean }) { useTaking("voice", on); return null; }
  const focused = jest.fn<void, [boolean]>();
  function Box() { const take = useTakingEnter(); useEffect(() => { focused.mockImplementation(take); }, [take]); return null; }

  it("are for as long as one screen wants them", async () => {
    const a = await render(<Wants on />), b = await render(<Wants on />);
    expect(native.take.mock.calls).toEqual([["voice", true]]);
    await a.rerender(<Wants on={false} />);
    expect(native.take).toHaveBeenCalledTimes(1);
    await b.unmount();
    expect(native.take).toHaveBeenLastCalledWith("voice", false);
  });

  it("a box that goes away after the next one has the focus leaves it Enter", async () => {
    const old = await render(<Box />);
    focused(true);
    await render(<Box />);
    focused(true);
    await old.unmount();
    expect(native.take.mock.calls).toEqual([["box", true]]);
    focused(false);
    expect(native.take).toHaveBeenLastCalledWith("box", false);
  });
});

describe("a hardware keyboard", () => {
  it("readies the box as its screen opens", async () => {
    native.hasKeyboard.mockReturnValueOnce(true);
    const ready = jest.fn();
    await render(<Ready ready={ready} />);
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it("connected later, readies it then; without one, never", async () => {
    const ready = jest.fn();
    await render(<Ready ready={ready} />);
    expect(ready).not.toHaveBeenCalled();
    tell("onKeyboard");
    expect(ready).toHaveBeenCalledTimes(1);
  });
});
