import { test } from "node:test";
import assert from "node:assert/strict";
import { usedMinutes, fits, row, BUDGET_MINUTES } from "./cloud-log.mjs";

const log = "# Cloud\n\n| started (UTC) | session | minutes | purpose | result |\n|---|---|---|---|---|\n"
  + row({ started: "2026-11-29T10:00Z", session: "a", minutes: 12, purpose: "smoke", result: "pass" })
  + row({ started: "2026-11-29T11:00Z", session: "b", minutes: 30, purpose: "tree | chat", result: "fail" })
  + "| not a date | x | 999 | junk | - |\n";

test("sums the minutes of dated rows only", () => assert.equal(usedMinutes(log), 42));
test("the budget is 20 hours", () => assert.equal(BUDGET_MINUTES, 1200));
test("a session that fits is allowed", () => assert.equal(fits(log, 30), true));
test("a session past the budget is refused", () => assert.equal(fits(log, 1200 - 42 + 1), false));
test("an empty log has the whole budget", () => assert.equal(fits("", 1200), true));
test("pipes in cells can't break the table", () => assert.match(row({ started: "2026-01-01", session: "s", minutes: 1, purpose: "a|b", result: "ok" }), /a\/b/));
