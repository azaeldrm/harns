import { barKey, withModifiers } from "./keybar";

const none = { ctrl: false, alt: false };
describe("key bar", () => {
  it("arrows and esc send xterm sequences", () => {
    expect(barKey("↑", none)).toBe("\x1b[A");
    expect(barKey("←", none)).toBe("\x1b[D");
    expect(barKey("esc", none)).toBe("\x1b");
  });
  it("sticky ctrl turns the next letter into its control code (ctrl+c)", () => {
    expect(withModifiers("c", { ctrl: true, alt: false })).toBe("\x03");
    expect(withModifiers("C", { ctrl: true, alt: false })).toBe("\x03");
  });
  it("sticky alt prefixes ESC (alt+b)", () => {
    expect(withModifiers("b", { ctrl: false, alt: true })).toBe("\x1bb");
  });
  it("modifiers only arm: they send nothing themselves", () => {
    expect(barKey("ctrl", none)).toBeNull();
  });
});
