import { HarnsPhone } from "harns-phone";
import { phoneTransport } from "./transport";

type Handler = (e: any) => void;

/** The native module with its events in the test's hands. */
function native() {
  const on: Record<string, Handler[]> = { onData: [], onClosed: [] };
  jest.mocked(HarnsPhone.addListener as any).mockImplementation((event: string, fn: Handler) => {
    on[event].push(fn);
    return { remove: () => { on[event] = on[event].filter((x) => x !== fn); } };
  });
  return { on, tell: (event: string, e: unknown) => on[event].slice().forEach((fn) => fn(e)), id: () => jest.mocked(HarnsPhone.openLink as any).mock.calls.at(-1)[0] as string };
}

describe("This phone's transport", () => {
  beforeEach(() => jest.clearAllMocks());

  it("carries its own link's bytes both ways, and stops listening once it closes", async () => {
    const n = native(), got: string[] = [], ends: string[] = [];
    const t = await phoneTransport(HarnsPhone, "this-phone")({ onData: (b) => got.push(String.fromCharCode(...b)), onClosed: (r) => ends.push(r) });
    n.tell("onData", { id: "another", data: "eA==" });
    n.tell("onData", { id: n.id(), data: "aGk=" });
    expect(got).toEqual(["hi"]);
    t.write(new Uint8Array([104, 105]));
    expect(HarnsPhone.write).toHaveBeenCalledWith(n.id(), "aGk=");
    n.tell("onClosed", { id: n.id(), reason: "eof" });
    expect(ends).toEqual(["eof"]);
    expect(n.on).toEqual({ onData: [], onClosed: [] });
  });

  it("leaves no listener behind when the phone's hc doesn't start", async () => {
    const n = native();
    jest.mocked(HarnsPhone.openLink).mockRejectedValueOnce(Object.assign(new Error("hc didn't start"), { code: "phone_failed" }));
    await expect(phoneTransport(HarnsPhone, "this-phone")({ onData: () => {}, onClosed: () => {} })).rejects.toThrow("hc didn't start");
    expect(n.on).toEqual({ onData: [], onClosed: [] });
  });
});
