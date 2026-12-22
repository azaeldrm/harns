import { act, fireEvent, render } from "@testing-library/react-native";
import { HarnsKeys } from "harns-keys";
import { useState } from "react";
import { pressed } from "@/services/keys";
import type { Recording } from "@/services/voice";
import { Composer, ENTER_AFTER_MS } from "./Composer";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]), router: { canGoBack: () => true } }));
const keys = HarnsKeys as unknown as Record<"take" | "back", jest.Mock>;
const key = (k: Parameters<typeof pressed>[0]) => act(async () => { pressed(k); await jest.advanceTimersByTimeAsync(ENTER_AFTER_MS); });
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

const onSend = jest.fn();
const recorder = () => ({ start: jest.fn(async () => {}), stop: jest.fn(async () => "fix the login"), cancel: jest.fn(), onLevel: jest.fn(() => () => {}) }) satisfies Recording;
function Box({ first = "", ...props }: { first?: string } & Partial<Parameters<typeof Composer>[0]>) {
  const [text, setText] = useState(first);
  return <Composer text={text} onChangeText={setText} onSend={onSend} {...props} />;
}
const typed = (v: any) => v.getByTestId("composer-input").props.value;

beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
afterEach(() => { jest.useRealTimers(); });

describe("a hardware keyboard in the box", () => {
  it("Enter sends what's typed, with the letters typed just before it", async () => {
    const v = await render(<Box first="fix the logi" />);
    await act(async () => { pressed("enter"); await fireEvent.changeText(v.getByTestId("composer-input"), "fix the login"); });
    await wait(ENTER_AFTER_MS);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(typed(v)).toBe("fix the login");
  });

  it("Enter in an empty box doesn't stop a working agent", async () => {
    await render(<Box working />);
    await key("enter");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("Alt+Enter queues what's typed, and Ctrl+V attaches the clipboard's image", async () => {
    const onQueue = jest.fn(), onPasteImage = jest.fn();
    await render(<Box first="then the docs" onQueue={onQueue} onPasteImage={onPasteImage} />);
    expect(keys.take).toHaveBeenCalledWith("paste", true);
    await key("queue");
    expect(onQueue).toHaveBeenCalledTimes(1);
    await key("paste");
    expect(onPasteImage).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("takes Enter only while the text has the focus", async () => {
    const v = await render(<Box />);
    await fireEvent(v.getByTestId("composer-input"), "focus");
    expect(keys.take).toHaveBeenLastCalledWith("box", true);
    await fireEvent(v.getByTestId("composer-input"), "blur");
    expect(keys.take).toHaveBeenLastCalledWith("box", false);
  });
});

describe("the voice key", () => {
  it("a tap records until the next one, which sends what was said, with sending as it's written off", async () => {
    const record = recorder();
    await render(<Box first="Please" record={record} />);
    await key("voice");
    await wait(2000);
    expect(record.start).toHaveBeenCalledTimes(1);
    expect(record.stop).not.toHaveBeenCalled();
    await key("voice");
    expect(record.stop).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("Please fix the login");
  });

  it("Enter while recording sends what was said, with sending as it's written off", async () => {
    const record = recorder();
    await render(<Box first="Please" record={record} />);
    await key("voice"); await key("enter");
    expect(onSend).toHaveBeenCalledWith("Please fix the login");
  });

  it("Shift+Enter while recording keeps it to edit, with sending as it's written on", async () => {
    const record = recorder();
    const v = await render(<Box record={record} sendSaid />);
    await key("voice"); await key("saidKeep");
    expect(typed(v)).toBe("fix the login");
    expect(onSend).not.toHaveBeenCalled();
    // the next one is the setting's again
    await key("voice"); await fireEvent.press(v.getByTestId("composer-done"));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("Esc while recording drops it, and is Back again after", async () => {
    const record = recorder();
    await render(<Box record={record} />);
    await key("voice"); await key("escape");
    expect(record.cancel).toHaveBeenCalled();
    expect(keys.back).not.toHaveBeenCalled();
    await key("escape");
    expect(keys.back).toHaveBeenCalledTimes(1);
  });

  it("is taken only where the box can dictate", async () => {
    await render(<Box />);
    expect(keys.take).not.toHaveBeenCalledWith("voice", true);
    await render(<Box record={recorder()} />);
    expect(keys.take).toHaveBeenCalledWith("voice", true);
  });
});
