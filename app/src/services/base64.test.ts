import { base64TextStream, base64ToBytes, base64ToText, bytesToBase64, textToBase64 } from "./base64";

describe("Base64", () => {
  it("round-trips UTF-8 text and bytes", () => {
    const text = "naïve café — 日本 🚀";
    expect(base64ToText(textToBase64(text))).toBe(text);
    const bytes = Uint8Array.from([0, 1, 127, 128, 255]);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual([0, 1, 127, 128, 255]);
  });
  it("encodes a large buffer (past one String.fromCharCode call's limit)", () => {
    const big = new Uint8Array(200_000).map((_, i) => i % 251);
    expect(base64ToBytes(bytesToBase64(big))).toEqual(big);
  });
  it("reads nothing for none or input that isn't Base64", () => {
    expect([base64ToText(undefined), base64ToText(""), base64ToText("%%%")]).toEqual(["", "", ""]);
  });
  it("a character split between two chunks reads whole", () => {
    const bytes = new TextEncoder().encode("é🚀");
    const s = base64TextStream();
    const out = s.read(bytesToBase64(bytes.subarray(0, 1))) + s.read(bytesToBase64(bytes.subarray(1, 4))) + s.read(bytesToBase64(bytes.subarray(4))) + s.end();
    expect(out).toBe("é🚀");
  });
});
