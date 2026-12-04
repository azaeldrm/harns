import { HarnsVoice } from "harns-voice";
import { canDictate, dictate, withSaid } from "./voice";

describe("voice", () => {
  it("offers the mic while a speech app answers, Hex or another", () => {
    (HarnsVoice.answerer as jest.Mock).mockReturnValueOnce("hex").mockReturnValueOnce("other").mockReturnValueOnce(null);
    expect([canDictate(), canDictate(), canDictate()]).toEqual([true, true, false]);
  });
  it("gives back what was said, trimmed; nothing when cancelled or silent", async () => {
    (HarnsVoice.listen as jest.Mock).mockResolvedValueOnce("  restart immich  ").mockResolvedValueOnce(null).mockResolvedValueOnce("   ");
    expect([await dictate(), await dictate(), await dictate()]).toEqual(["restart immich", null, null]);
  });
  it("no speech app: says how to turn Hex's on", async () => {
    (HarnsVoice.listen as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("none"), { code: "none" }));
    await expect(dictate()).rejects.toThrow(/Answer apps' speech requests/);
  });
  it("adds what was said to the box: alone when empty, after a space otherwise", () => {
    expect([withSaid("", "hi"), withSaid("check", "the disk"), withSaid("check ", "the disk")]).toEqual(["hi", "check the disk", "check the disk"]);
  });
});
