import { composeAction, restoreAfterFailure } from "./compose";

describe("composer (R11)", () => {
  it("an attachment alone sends, even while the agent works", () => {
    expect(composeAction("working", "", 1)).toBe("send");
    expect(composeAction("working", "  ", 0)).toBe("interrupt");
    expect(composeAction("idle", "", 0)).toBe("send");
  });
  it("a failed send comes back ahead of what was typed meanwhile", () => {
    expect(restoreAfterFailure("", "fix it")).toBe("fix it");
    expect(restoreAfterFailure("and the tests", "fix it")).toBe("fix it\nand the tests");
  });
});
