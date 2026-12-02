import { fireEvent, render, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { COMPOSER, Composer } from "./Composer";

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
    fireEvent.press(v.getByLabelText("Remove a.png"));
    expect(onRemove).toHaveBeenCalledWith("a.png");
    expect(v.queryByLabelText("Remove b.png")).toBeNull();
  });
  it("long-pressing send offers to queue the message for after this turn", async () => {
    const onQueue = jest.fn(), onSend = jest.fn();
    const v = await render(<Composer {...base} text="later" onSend={onSend} onQueue={onQueue} />);
    await fireEvent(v.getByLabelText("Send"), "longPress");
    await fireEvent.press(v.getByLabelText("Queue after this turn"));
    expect(onQueue).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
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
    const kids = box.children as any[];
    const order = (id: string) => kids.findIndex((k) => k?.props?.testID === id || (k?.findAllByProps && k.findAllByProps({ testID: id }).length));
    expect(order("queued-row")).toBeLessThan(order("composer-input"));
  });
});
