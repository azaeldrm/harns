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
  it("shows Compacting conversation… while a compaction is in flight", () => {
    const { chatActivity } = require("./compose");
    expect(chatActivity({ status: { state: "idle" } }, false, true)).toBe("Compacting conversation…");
    expect(chatActivity({ status: { state: "working" } }, true, true)).toBe("Compacting conversation…");
    expect(chatActivity({ status: { state: "working", msg: "Harns App Compact Command Feedback" } }, true, true)).toBe("Compacting conversation…");
    expect(chatActivity({ status: { state: "working", msg: "Running tests" } }, true, false)).toBe("Running tests…");
    expect(chatActivity({ status: { state: "idle" } }, false, false)).toBeUndefined();
  });
  it("uses log activity for log-driven harnesses instead of echoing the conversation title", () => {
    const { chatActivity } = require("./compose");
    const agy = { activity: "log" };
    const term = { status: { state: "working", msg: "Harns App Compact Command Feedback" } };
    const msgs = [{ kind: "message", role: "user", text: "go" }, { kind: "tools", calls: [{ k: "shell", d: "npm test", l: "Run full layout tests" }] }];
    expect(chatActivity(term, true, false, { title: "Harns App Compact Command Feedback" }, agy, msgs)).toBe("Run full layout tests…");
    expect(chatActivity(term, true, false, { title: "Harns App Compact Command Feedback" }, agy, [])).toBe("Working…");
    expect(chatActivity(term, true, false, { title: "Other" }, {}, [])).toBe("Harns App Compact Command Feedback…");
  });
});

describe("showing a sent message at once (as the desktop)", () => {
  const { shouldShowPending } = require("./compose");
  it("shows a message, not a slash command nor an answer to a question", () => {
    expect(shouldShowPending("Fix the tests", "working")).toBe(true);
    expect(shouldShowPending("/compact", "idle")).toBe(false);
    expect(shouldShowPending("yes", "blocked")).toBe(false);
    expect(shouldShowPending("   ", "idle")).toBe(false);
  });
});
