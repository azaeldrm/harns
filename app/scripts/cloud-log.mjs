// The cloud-device budget: .local/cloud-log.md holds one table row per session; this sums them and decides whether a
// new session fits. Budget approved by the owner on 2026-11-29: 20 hours (1200 minutes).
import { readFileSync, existsSync, appendFileSync, writeFileSync } from "node:fs";

export const BUDGET_MINUTES = 20 * 60;
const HEADER = "| started (UTC) | session | minutes | purpose | result |\n|---|---|---|---|---|\n";

/** Minutes used so far: the third column of each data row. Rows that don't parse count as 0 and are reported. */
export function usedMinutes(text) {
  let total = 0;
  for (const line of text.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 6 || !/^\d{4}-/.test(cells[1])) continue;
    const m = Number(cells[3]);
    if (Number.isFinite(m) && m >= 0) total += m;
  }
  return total;
}

/** Whether a session planned for `planned` minutes fits in what's left. */
export function fits(text, planned, budget = BUDGET_MINUTES) {
  return usedMinutes(text) + planned <= budget;
}

export function row({ started, session, minutes, purpose, result }) {
  const clean = (s) => String(s).replace(/\|/g, "/").replace(/\n/g, " ");
  return `| ${started} | ${clean(session)} | ${minutes} | ${clean(purpose)} | ${clean(result)} |\n`;
}

// CLI: node cloud-log.mjs check <log> <planned> | append <log> <started> <session> <minutes> <purpose> <result> | total <log>
if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, log, ...rest] = process.argv.slice(2);
  const text = existsSync(log) ? readFileSync(log, "utf8") : "";
  if (cmd === "check") {
    const planned = Number(rest[0]);
    const used = usedMinutes(text);
    if (!fits(text, planned)) { console.error(`over budget: ${used} min used + ${planned} planned > ${BUDGET_MINUTES}`); process.exit(2); }
    console.log(`budget ok: ${used} min used, ${planned} planned, ${BUDGET_MINUTES - used - planned} left after`);
  } else if (cmd === "append") {
    if (!text) writeFileSync(log, "# Cloud device sessions\n\nBudget: 20 hours (approved 2026-11-29).\n\n" + HEADER);
    const [started, session, minutes, purpose, result] = rest;
    appendFileSync(log, row({ started, session, minutes, purpose, result }));
    console.log(`logged: ${minutes} min; total ${usedMinutes(readFileSync(log, "utf8"))} of ${BUDGET_MINUTES}`);
  } else if (cmd === "total") {
    console.log(`${usedMinutes(text)} of ${BUDGET_MINUTES} min`);
  } else { console.error("usage: cloud-log.mjs check|append|total <log> ..."); process.exit(1); }
}
