import { act, fireEvent, render, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { COMPOSER, Composer, DICTATION_CAP_MS, barsIn, lastLevels } from "./Composer";
import { VoiceError, type Recording } from "@/services/voice";
import { ThemeProvider } from "./theme";

jest.mock("expo-router", () => ({ useFocusEffect: (f: () => void) => jest.requireActual("react").useEffect(f, [f]) }));
const base = { onChangeText: () => {}, onSend: () => {}, onAttach: () => {} };
const flat = (el: { props: Record<string, unknown> }) => StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

describe("Composer", () => {
  it.each([
    ["empty", { text: "" }],
    ["wrapped", { text: "Why is the last trail's line clipped on my phone? ".repeat(3) }],
    ["with attachment", { text: "see this", attachments: [{ name: "shot.png", path: "~/x/shot.png" }] }],
    ["working", { text: "", working: true }],
  ])("%s: one card holds the text and, under it, the row of round buttons", async (_name, props) => {
    const view = await render(<Composer {...base} {...props} />);
    const box = view.getByTestId("composer-box"), row = within(box).getByTestId("composer-row");
    expect(within(box).getByTestId("composer-input")).toBeTruthy();
    for (const id of ["composer-attach", "composer-send"]) {
      expect(within(row).getByTestId(id)).toBeTruthy();
      expect(flat(view.getByTestId(id)).height).toBe(COMPOSER.slot);
    }
    expect(flat(view.getByTestId("composer-input")).maxHeight).toBe(COMPOSER.line * 5 + 12);
  });
  it("puts the session's line between the paperclip and send", async () => {
    const { Text } = require("react-native");
    const view = await render(<Composer {...base} text="" line={<Text>Opus 5.5</Text>} />);
    expect(within(view.getByTestId("composer-row")).getByText("Opus 5.5")).toBeTruthy();
  });
  it("what's typed is in the chat font, not the app font", async () => {
    const view = await render(<ThemeProvider name="mono" font="Geist Mono" chatFont="Serif"><Composer {...base} text="hi" /></ThemeProvider>);
    expect(flat(view.getByTestId("composer-input")).fontFamily).toBe("serif");
  });
  it("send turns into stop while the agent works", async () => {
    const view = await render(<Composer {...base} text="" working />);
    expect(view.getByLabelText("Stop")).toBeTruthy();
  });
  it("shows attachment chips above the field", async () => {
    const view = await render(<Composer {...base} text="" attachments={[{ name: "a.png", path: "~/a.png" }]} />);
    expect(view.getByTestId("composer-attachments")).toBeTruthy();
    expect(view.getByText("~/a.png")).toBeTruthy();
  });
});

const stubRecord = (said: string | null = null): Recording => ({
  start: jest.fn(async () => {}),
  stop: jest.fn(async () => said),
  cancel: jest.fn(),
  onLevel: jest.fn(() => () => {}),
});

describe("Composer mic", () => {
  it("with the box empty, the mic takes send's place; with text, send is back and the mic sits at its left", async () => {
    const rec = stubRecord();
    const empty = await render(<Composer {...base} text="" record={rec} />);
    expect(within(empty.getByTestId("composer-row")).getAllByTestId("composer-mic")).toHaveLength(1);
    expect(empty.queryByTestId("composer-send")).toBeNull();
    // the closed slot is hidden from TalkBack and touch
    expect(empty.getByTestId("composer-mic-slot", { includeHiddenElements: true }).props.pointerEvents).toBe("none");
    const typed = await render(<Composer {...base} text="hi" record={rec} />);
    expect(typed.getByTestId("composer-send")).toBeTruthy();
    const slot = typed.getByTestId("composer-mic-slot");
    expect(within(slot).getByTestId("composer-mic")).toBeTruthy();
    expect(slot.props.pointerEvents).toBe("auto");
    const row = typed.getByTestId("composer-row");
    const order = (n: any): string[] => [n.props?.testID, ...(n.children ?? []).flatMap((c: any) => (typeof c === "object" ? order(c) : []))].filter(Boolean);
    const ids = order(row);
    expect(ids.indexOf("composer-mic")).toBeLessThan(ids.indexOf("composer-send"));
  });
  it("what was said with text in the box goes in where the cursor was", async () => {
    const onChangeText = jest.fn();
    const view = await render(<Composer {...base} text="restart now" onChangeText={onChangeText} record={stubRecord("immich")} />);
    await fireEvent(view.getByTestId("composer-input"), "selectionChange", { nativeEvent: { selection: { start: 8, end: 8 } } });
    await fireEvent.press(view.getByTestId("composer-mic"));
    await fireEvent.press(view.getByTestId("composer-done"));
    expect(onChangeText).toHaveBeenCalledWith("restart immich now");
  });
  it("without the cursor ever placed, what was said goes at the end", async () => {
    const onChangeText = jest.fn();
    const view = await render(<Composer {...base} text="check" onChangeText={onChangeText} record={stubRecord("the disk")} />);
    await fireEvent.press(view.getByTestId("composer-mic"));
    await fireEvent.press(view.getByTestId("composer-done"));
    expect(onChangeText).toHaveBeenCalledWith("check the disk");
  });
  it("while the agent works, the mic sits beside Stop", async () => {
    const view = await render(<Composer {...base} text="" working record={stubRecord()} />);
    expect(view.getByTestId("composer-mic")).toBeTruthy();
    expect(view.getByLabelText("Stop")).toBeTruthy();
  });
  it("no mic without a recorder", async () => {
    const view = await render(<Composer {...base} text="" />);
    expect(view.queryByTestId("composer-mic")).toBeNull();
  });
  it("what was said goes into the box, not sent", async () => {
    const onChangeText = jest.fn(), onSend = jest.fn();
    const view = await render(<Composer {...base} onChangeText={onChangeText} onSend={onSend} text="" record={stubRecord("restart immich")} />);
    await fireEvent.press(view.getByTestId("composer-mic"));
    await fireEvent.press(view.getByTestId("composer-done"));
    expect(onChangeText).toHaveBeenCalledWith("restart immich");
    expect(onSend).not.toHaveBeenCalled();
  });
});

describe("Composer dictating in the box (on this phone)", () => {
  /** A recording whose stop answers when the test says, and whose level the test plays. */
  const recorder = (over: Partial<Recording> = {}) => {
    let level: ((l: number, ms: number) => void) | null = null;
    let answer: (s: string | null) => void = () => {};
    let fail: (e: Error) => void = () => {};
    const rec: Recording & { level(l: number, ms: number): void; answer(s: string | null): void; fail(e: Error): void } = {
      start: jest.fn(async () => {}),
      stop: jest.fn(() => new Promise<string | null>((ok, no) => { answer = ok; fail = no; })),
      cancel: jest.fn(() => answer(null)),
      onLevel: jest.fn((fn) => { level = fn; return () => { level = null; }; }),
      level: (l, ms) => level?.(l, ms),
      answer: (s) => answer(s),
      fail: (e) => fail(e),
      ...over,
    };
    return rec;
  };
  const press = async (v: any, id: string) => fireEvent.press(v.getByTestId(id));

  it("tapping the mic records: ✕ for the paperclip, dot, waveform and timer for the session's icons, ✓ for send", async () => {
    const { Text } = require("react-native");
    const rec = recorder();
    const v = await render(<Composer {...base} text="" record={rec} line={<Text>Opus 5.5</Text>} />);
    await press(v, "composer-mic");
    expect(rec.start).toHaveBeenCalled();
    const row = v.getByTestId("composer-row");
    for (const id of ["composer-cancel", "composer-rec", "composer-dot", "composer-done"]) expect(within(row).getByTestId(id)).toBeTruthy();
    expect(v.queryByTestId("composer-attach")).toBeNull();
    expect(v.queryByText("Opus 5.5")).toBeNull();
    expect(v.queryByTestId("composer-send")).toBeNull();
    expect(flat(v.getByTestId("composer-done")).backgroundColor).toBeTruthy();
  });
  it("the waveform fills its width with bars, again when that changes, and keeps the newest levels at the right", async () => {
    const v = await render(<Composer {...base} text="" record={recorder()} />);
    await press(v, "composer-mic");
    const wave = () => v.getByTestId("composer-wave");
    for (const [width, bars] of [[598, 120], [201, 40]]) {
      await fireEvent(wave(), "layout", { nativeEvent: { layout: { width } } });
      expect(wave().children).toHaveLength(bars);
    }
    expect(barsIn(0)).toBe(0);
    expect(lastLevels([0.2, 0.4, 0.6], 2)).toEqual([0.4, 0.6]);
    expect(lastLevels([0.2, 0.4], 4)).toEqual([0, 0, 0.2, 0.4]);
    expect(lastLevels([0.2], 0)).toEqual([]);
  });
  it("the timer follows the recording", async () => {
    const rec = recorder();
    const v = await render(<Composer {...base} text="" record={rec} />);
    await press(v, "composer-mic");
    expect(v.getByTestId("composer-timer").props.children).toBe("0:00");
    await act(async () => rec.level(0.6, 7_400));
    expect(v.getByTestId("composer-timer").props.children).toBe("0:07");
  });
  it("✓ transcribes (a spinner in its place, ✕ still there), then the words go into the box, not sent", async () => {
    const onChangeText = jest.fn(), onSend = jest.fn();
    const rec = recorder();
    const v = await render(<Composer {...base} text="" onChangeText={onChangeText} onSend={onSend} record={rec} working />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    expect(v.getByTestId("composer-transcribing")).toBeTruthy();
    expect(v.getByTestId("composer-cancel")).toBeTruthy();
    expect(v.queryByTestId("composer-dot")).toBeNull();
    await act(async () => rec.answer("the disk"));
    expect(onChangeText).toHaveBeenCalledWith("the disk");
    expect(onSend).not.toHaveBeenCalled();
    expect(v.getByLabelText("Stop")).toBeTruthy();
  });
  it("with send-as-soon-as-it's-written on, ✓ sends what was said with what was already in the box", async () => {
    const onChangeText = jest.fn(), onSend = jest.fn();
    const rec = recorder();
    const v = await render(<Composer {...base} text="check" onChangeText={onChangeText} onSend={onSend} record={rec} sendSaid />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    await act(async () => rec.answer("the disk"));
    expect(onSend).toHaveBeenCalledWith("check the disk");
  });
  it("what was said is sent with what the screen holds when it's written, not when ✓ was tapped", async () => {
    const before = jest.fn(), after = jest.fn();
    const rec = recorder();
    const v = await render(<Composer {...base} text="" record={rec} sendSaid onSend={before} attachments={[{ name: "a.png", path: "/x/a.png" }]} />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    // the attachment is removed while Whisper writes: the screen hands over a new onSend
    await v.rerender(<Composer {...base} text="" record={rec} sendSaid onSend={after} attachments={[]} />);
    await act(async () => rec.answer("the disk"));
    expect(after).toHaveBeenCalledWith("the disk");
    expect(before).not.toHaveBeenCalled();
  });
  it("nothing said, nothing sent", async () => {
    const onSend = jest.fn();
    const rec = recorder();
    const v = await render(<Composer {...base} text="" onSend={onSend} record={rec} sendSaid />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    await act(async () => rec.answer(null));
    expect(onSend).not.toHaveBeenCalled();
  });
  it("✕ while recording drops it: nothing goes into the box", async () => {
    const onChangeText = jest.fn();
    const rec = recorder();
    const v = await render(<Composer {...base} text="" onChangeText={onChangeText} record={rec} />);
    await press(v, "composer-mic");
    await press(v, "composer-cancel");
    expect(rec.cancel).toHaveBeenCalled();
    expect(v.getByTestId("composer-mic")).toBeTruthy();
    expect(onChangeText).not.toHaveBeenCalled();
  });
  it("✕ while transcribing stops it, and a late answer is ignored", async () => {
    const onChangeText = jest.fn();
    let late: (s: string) => void = () => {};
    const rec = recorder({ stop: jest.fn(() => new Promise<string | null>((ok) => { late = ok; })), cancel: jest.fn() });
    const v = await render(<Composer {...base} text="" onChangeText={onChangeText} record={rec} />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    await press(v, "composer-cancel");
    expect(rec.cancel).toHaveBeenCalled();
    await act(async () => late("too late"));
    expect(onChangeText).not.toHaveBeenCalled();
    expect(v.getByTestId("composer-mic")).toBeTruthy();
  });
  it("at 1:00 it stops by itself and transcribes", async () => {
    const rec = recorder();
    const v = await render(<Composer {...base} text="" record={rec} />);
    await press(v, "composer-mic");
    await act(async () => rec.level(0.2, DICTATION_CAP_MS));
    expect(rec.stop).toHaveBeenCalledTimes(1);
    expect(v.getByTestId("composer-transcribing")).toBeTruthy();
  });
  it("a failure to start shows its line and code, and the box is back as it was", async () => {
    const onError = jest.fn();
    const rec = recorder({ start: jest.fn(async () => { throw new VoiceError("permission", "harns may not use the microphone."); }) });
    const v = await render(<Composer {...base} text="" onError={onError} record={rec} />);
    await press(v, "composer-mic");
    expect(onError).toHaveBeenCalledWith("harns may not use the microphone.", "permission");
    expect(v.getByTestId("composer-mic")).toBeTruthy();
  });
  it("nothing heard: its line once transcribing ends", async () => {
    const onError = jest.fn();
    const rec = recorder();
    const v = await render(<Composer {...base} text="" onError={onError} record={rec} />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    await act(async () => rec.fail(new VoiceError("silent", "Nothing heard.")));
    expect(onError).toHaveBeenCalledWith("Nothing heard.", "silent");
    expect(v.getByTestId("composer-mic")).toBeTruthy();
  });
  /** A recording whose start waits (Android's microphone prompt) until the test lets it go. */
  const slowStart = () => { let go: () => void = () => {}; const rec = recorder({ start: jest.fn(() => new Promise<void>((ok) => { go = ok; })) }); return { rec, go: () => go() }; };
  it("✕ while the microphone prompt is up: once it's allowed, what it started is stopped", async () => {
    const { rec, go } = slowStart();
    const v = await render(<Composer {...base} text="" record={rec} />);
    await press(v, "composer-mic");
    await press(v, "composer-cancel");
    expect(rec.cancel).toHaveBeenCalledTimes(1);
    await act(async () => go());
    expect(rec.cancel).toHaveBeenCalledTimes(2);
    expect(v.getByTestId("composer-mic")).toBeTruthy();
  });
  it("✓ while the microphone prompt is up waits for it, then stops and transcribes", async () => {
    const onChangeText = jest.fn();
    const { rec, go } = slowStart();
    const v = await render(<Composer {...base} text="" onChangeText={onChangeText} record={rec} />);
    await press(v, "composer-mic");
    await press(v, "composer-done");
    expect(rec.stop).not.toHaveBeenCalled();
    await act(async () => go());
    expect(rec.stop).toHaveBeenCalled();
    await act(async () => rec.answer("the disk"));
    expect(onChangeText).toHaveBeenCalledWith("the disk");
  });
  it("leaving the chat while the microphone prompt is up stops what it starts", async () => {
    const { rec, go } = slowStart();
    const v = await render(<Composer {...base} text="" record={rec} />);
    await press(v, "composer-mic");
    await act(async () => v.unmount());
    await act(async () => go());
    expect(rec.cancel).toHaveBeenCalledTimes(2);
  });
  it("leaving the chat while recording drops the recording", async () => {
    const rec = recorder();
    const v = await render(<Composer {...base} text="" record={rec} />);
    await press(v, "composer-mic");
    await act(async () => { await v.unmount(); });
    expect(rec.cancel).toHaveBeenCalled();
  });
});

describe("Composer attachments", () => {
  const base = { text: "", onChangeText: () => {}, onSend: () => {}, onAttach: () => {} };
  it("a file still uploading shows as such and can't be sent on its own", async () => {
    const v = await render(<Composer {...base} attachments={[{ name: "shot.png", uploading: true }]} />);
    expect(v.getByLabelText("attachment shot.png").props.children).toBe("shot.png…");
    expect(v.getByLabelText("Send").props.accessibilityState?.disabled ?? v.getByLabelText("Send").props.disabled).toBeTruthy();
  });
  it("a landed file shows its path on the machine and can be sent without text", async () => {
    const v = await render(<Composer {...base} attachments={[{ name: "shot.png", path: "/tmp/hc/t7/shot.png" }]} />);
    expect(v.getByLabelText("attachment shot.png").props.children).toBe("/tmp/hc/t7/shot.png");
    expect(v.getByLabelText("Send").props.accessibilityState?.disabled ?? v.getByLabelText("Send").props.disabled).toBeFalsy();
  });
  it("a failed upload says it wasn't sent", async () => {
    const v = await render(<Composer {...base} attachments={[{ name: "big.mov", error: "too large" }]} />);
    expect(v.getByLabelText("attachment big.mov").props.children).toBe("big.mov: not sent (too large)");
  });
  it("removes an attachment with its ×, but not one still sending", async () => {
    const onRemove = jest.fn();
    const v = await render(<Composer {...base} onRemove={onRemove} attachments={[{ name: "a.png", path: "/w/a.png" }, { name: "b.png", uploading: true }]} />);
    await fireEvent.press(v.getByLabelText("Remove a.png"));
    expect(onRemove).toHaveBeenCalledWith("a.png");
    expect(v.queryByLabelText("Remove b.png")).toBeNull();
  });
  it("holding send and sliding up queues the message for after this turn, without leaving the box", async () => {
    const { QUEUE_REACH } = require("./Composer");
    const onQueue = jest.fn(), onSend = jest.fn();
    const v = await render(<Composer {...base} text="later" onSend={onSend} onQueue={onQueue} />);
    const hold = v.getByTestId("composer-send-hold");
    await fireEvent(hold, "touchStart", { nativeEvent: { pageY: 800 } });
    await fireEvent(v.getByLabelText("Send"), "longPress");
    expect(v.getByLabelText("Slide up to queue")).toBeTruthy();
    await fireEvent(hold, "touchMove", { nativeEvent: { pageY: 800 - QUEUE_REACH } });
    expect(v.getByLabelText("Let go to queue")).toBeTruthy();
    await fireEvent(hold, "touchEnd", { nativeEvent: { pageY: 800 - QUEUE_REACH } });
    expect(onQueue).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    expect(v.queryByTestId("composer-queue-target")).toBeNull();
  });
  it("letting go of a held send without sliding up queues nothing and sends nothing", async () => {
    const onQueue = jest.fn(), onSend = jest.fn();
    const v = await render(<Composer {...base} text="later" onSend={onSend} onQueue={onQueue} />);
    const hold = v.getByTestId("composer-send-hold");
    await fireEvent(hold, "touchStart", { nativeEvent: { pageY: 800 } });
    await fireEvent(v.getByLabelText("Send"), "longPress");
    await fireEvent(hold, "touchMove", { nativeEvent: { pageY: 790 } });
    await fireEvent(hold, "touchEnd", { nativeEvent: { pageY: 790 } });
    expect(onQueue).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    expect(v.queryByTestId("composer-queue-target")).toBeNull();
  });
  it("a slide without a hold first is no queue: a tap still just sends", async () => {
    const onQueue = jest.fn(), onSend = jest.fn();
    const v = await render(<Composer {...base} text="now" onSend={onSend} onQueue={onQueue} />);
    const hold = v.getByTestId("composer-send-hold");
    await fireEvent(hold, "touchStart", { nativeEvent: { pageY: 800 } });
    await fireEvent(hold, "touchMove", { nativeEvent: { pageY: 700 } });
    await fireEvent(hold, "touchEnd", { nativeEvent: { pageY: 700 } });
    await fireEvent.press(v.getByLabelText("Send"));
    expect(onQueue).not.toHaveBeenCalled();
    expect(onSend).toHaveBeenCalledTimes(1);
  });
  it("screen readers queue through send's action", async () => {
    const onQueue = jest.fn();
    const v = await render(<Composer {...base} text="later" onQueue={onQueue} />);
    await fireEvent(v.getByLabelText("Send"), "accessibilityAction", { nativeEvent: { actionName: "queue" } });
    expect(onQueue).toHaveBeenCalledTimes(1);
  });
});

describe("the box's spacing", () => {
  it("sits on the screen's gutter, with the same space above and below it", async () => {
    const { GUTTER } = require("./Composer");
    const { StyleSheet } = require("react-native");
    const view = await render(<Composer text="" onChangeText={() => {}} onSend={() => {}} onAttach={() => {}} />);
    const wrap = StyleSheet.flatten(view.getByTestId("composer").props.style);
    expect(GUTTER).toBe(16);
    expect(wrap.paddingHorizontal).toBe(GUTTER);
    expect(wrap.paddingTop).toBe(wrap.paddingBottom);
  });
});

describe("what sits inside the box", () => {
  it("shows `top` (the queued messages) inside the box, above the text", async () => {
    const { Text } = require("react-native");
    const view = await render(<Composer text="" onChangeText={() => {}} onSend={() => {}} top={<Text testID="queued-row">later</Text>} />);
    const box = view.getByTestId("composer-box");
    expect(within(box).getByTestId("queued-row")).toBeTruthy();
    const kids = (box.children as any[]).map((k) => k?.props?.testID);
    expect(kids).toEqual(["queued-row", "composer-body"]);
    expect(within(view.getByTestId("composer-body")).getByTestId("composer-input")).toBeTruthy();
  });
});

describe("the box in one row (the chat in landscape)", () => {
  const order = (n: any): string[] => [n.props?.testID, ...(n.children ?? []).flatMap((c: any) => (typeof c === "object" ? order(c) : []))].filter(Boolean);
  it("puts the text and every button side by side, the paperclip first, one button tall", async () => {
    const view = await render(<Composer {...base} text="hi" oneRow record={stubRecord()} />);
    const body = view.getByTestId("composer-body");
    expect(flat(body)).toMatchObject({ flexDirection: "row", minHeight: COMPOSER.slot });
    const ids = order(body).filter((id) => ["composer-input", "composer-attach", "composer-mic", "composer-send"].includes(id));
    expect(ids).toEqual(["composer-input", "composer-attach", "composer-mic", "composer-send"]);
    // one line of text is as tall as the buttons, and it still grows to five
    const input = flat(view.getByTestId("composer-input")) as Record<string, number>;
    expect(COMPOSER.line + input.paddingTop + input.paddingBottom).toBe(COMPOSER.slot);
    expect(input.maxHeight).toBe(COMPOSER.line * COMPOSER.maxLines + input.paddingTop + input.paddingBottom);
  });
  it("without it, the buttons stay under the text", async () => {
    const view = await render(<Composer {...base} text="hi" />);
    expect(flat(view.getByTestId("composer-body")) ?? {}).toEqual({});
    expect(flat(view.getByTestId("composer-input"))).toMatchObject({ paddingTop: 2, paddingBottom: 8 });
    expect(flat(view.getByTestId("composer-box")).paddingTop).toBe(10);
  });
  it("turning the phone while dictating keeps the recording", async () => {
    const rec = stubRecord();
    const view = await render(<Composer {...base} text="" record={rec} />);
    await fireEvent.press(view.getByTestId("composer-mic"));
    await view.rerender(<Composer {...base} text="" record={rec} oneRow />);
    expect(view.getByTestId("composer-done")).toBeTruthy();
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(rec.cancel).not.toHaveBeenCalled();
  });
});
