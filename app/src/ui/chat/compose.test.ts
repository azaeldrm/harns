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

describe("working line (found on the S24)", () => {
  it("says what the agent is doing, as the desktop does", () => {
    const { activityLine } = require("./compose");
    expect(activityLine({ status: { state: "working", msg: "Reading /tmp/x.png" } })).toBe("Reading /tmp/x.png…");
    expect(activityLine({ report: { msg: "Back to Chat; read key bar code…" }, status: { msg: "other" } })).toBe("Back to Chat; read key bar code…");
    expect(activityLine({ status: { state: "working" } })).toBe("Working…");
  });
});
