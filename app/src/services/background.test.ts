import { background } from "./background";

describe("background work", () => {
  it("reports a failure instead of leaving it unhandled", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    background(Promise.reject(new Error("boom")));
    await new Promise((r) => setTimeout(r, 0));
    expect(warn).toHaveBeenCalledWith("harns: background work failed:", expect.objectContaining({ message: "boom" }));
    warn.mockRestore();
  });
  it("takes a value that isn't a promise (an optional native call)", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    background(undefined);
    await new Promise((r) => setTimeout(r, 0));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
