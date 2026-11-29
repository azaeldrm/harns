import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { COMPOSER, Composer } from "./Composer";

const base = { onChangeText: () => {}, onSend: () => {}, onAttach: () => {} };
const flat = (el: { props: Record<string, unknown> }) => StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

describe("Composer", () => {
  it.each([
    ["empty", { text: "" }],
    ["one line", { text: "Make the line follow the accent" }],
    ["wrapped", { text: "Why is the last trail's line clipped on my phone? ".repeat(3) }],
    ["with attachment", { text: "see this", attachments: [{ name: "shot.png", path: "~/x/shot.png" }] }],
    ["working", { text: "", working: true }],
  ])("%s: paperclip, text slot and send share one bottom edge", async (_name, props) => {
    const view = await render(<Composer {...base} {...props} />);
    expect(flat(view.getByTestId("composer-row")).alignItems).toBe("flex-end");
    for (const id of ["composer-attach", "composer-send"]) expect(flat(view.getByTestId(id)).height).toBe(COMPOSER.slot);
    const input = flat(view.getByTestId("composer-input"));
    expect(input.minHeight).toBe(COMPOSER.slot);
    expect(input.maxHeight).toBe(COMPOSER.line * 5 + 18);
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
