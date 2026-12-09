import { HARNESSES, TOKEN_PROBE, dailyUsage, dayKey } from "@harns/core/model/token-usage.js";
import { current, fromProbe, tellingError } from "@harns/core/model/usage.js";
import { pythonAccountProbe } from "@harns/core/probes/probes.js";
import type { Driver } from "@/storage/db";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";
import type { Program } from "@/ui/ProgramLogo";

/** One machine's reading: `{harness: {slot (epoch s): [fresh, cached]}}`. */
export type Slots = Record<string, Record<string, [number, number]>>;
export type Window = { used: number; resetsAt: number | null } | null;
/** A service's 5-hour and weekly limits, or the reason they couldn't be read. */
export type Quota = { fiveHour?: Window; sevenDay?: Window; error?: string };

/** The services whose limits the usage sheet shows. */
export const SERVICES = ["Claude", "Codex", "Antigravity"] as const;
export type Service = (typeof SERVICES)[number];


/** Runs core's token-usage probe on a machine (python3, then python); throws when neither answers with its JSON. */
export async function readUsage(conn: Conn, days = 14): Promise<Slots> {
  let last = "No Python answered";
  for (const py of ["python3", "python"]) {
    try {
      const r = await conn.call("machine.exec", { argv: [py, "-c", TOKEN_PROBE, String(days)], timeout: 120 }, 130_000);
      if (r?.code === 0) return JSON.parse(decode(r.stdout).trim());
      last = decode(r?.stderr).trim().split("\n").at(-1) || last;
    } catch (e) { last = (e as Error).message; }
  }
  throw new Error(last);
}

/** Local midnight of a `YYYY-MM-DD` day, in epoch seconds (the slot a stored day comes back as). */
const dayStartS = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d).getTime() / 1000; };

/**
 * Usage kept on the phone (SPEC §4.2 `usage_days`): one row per machine, day and harness. A new reading replaces that
 * machine's rows; a failed one leaves them, so the tab keeps showing the last reading.
 */
export class UsageStore {
  constructor(private readonly db: Driver) {}

  save(machineId: string, slots: Slots, now = Date.now()) {
    const days = dailyUsage({ [machineId]: slots }, now, 14);
    this.db.execSync("BEGIN");
    try {
      this.db.runSync("DELETE FROM usage_days WHERE machine_id = ?", machineId);
      for (const d of days) for (const [h, v] of Object.entries(d.harnesses as Record<string, { fresh: number; cached: number }>)) {
        this.db.runSync("INSERT INTO usage_days (machine_id, day, harness, fresh, cached) VALUES (?, ?, ?, ?, ?)", machineId, d.key, h, v.fresh, v.cached);
      }
      this.db.execSync("COMMIT");
    } catch (e) { this.db.execSync("ROLLBACK"); throw e; }
  }

  /** Every machine's kept days as slots again (one per day, at its local midnight), for core's dailyUsage. */
  load(): Record<string, Slots> {
    const out: Record<string, Slots> = {};
    for (const r of this.db.getAllSync<{ machine_id: string; day: string; harness: string; fresh: number; cached: number }>("SELECT machine_id, day, harness, fresh, cached FROM usage_days")) {
      ((out[r.machine_id] ??= {})[r.harness] ??= {})[String(dayStartS(r.day))] = [r.fresh, r.cached];
    }
    return out;
  }
}

/**
 * Each service's limits, from the first machine that reads them (the account is the same on every machine). Of machines
 * that can't, core's tellingError keeps the reading that says most: one that has the service but didn't answer over one
 * signed out, either over one that hasn't it, so "Not installed" means no machine has it.
 */
export async function readQuota(conns: Conn[]): Promise<Record<Service, Quota>> {
  const got: Partial<Record<Service, Quota>> = {};
  for (const conn of conns) {
    const want = SERVICES.filter((s) => !got[s] || got[s].error);
    if (!want.length) break;
    try {
      const r = await conn.call("machine.exec", { argv: ["python3", "-c", pythonAccountProbe(want)], timeout: 30 }, 40_000);
      const out = JSON.parse(decode(r?.stdout).trim() || "{}");
      for (const s of want) {
        const raw = fromProbe(out[s]);
        const q: Quota = "fiveHour" in raw ? { fiveHour: raw.fiveHour, sevenDay: raw.sevenDay } : { error: raw.error };
        got[s] = q.error ? tellingError(got[s], q) : q;
      }
    } catch {
      for (const s of want) got[s] = tellingError(got[s], { error: "No answer" });
    }
  }
  return Object.fromEntries(SERVICES.map((s) => [s, got[s] ?? { error: "No machine answered" }])) as Record<Service, Quota>;
}

/** A window as the sheet shows it: the share left (0–100) after any reset that has passed. */
export function percentLeft(w: Window | undefined, nowS = Date.now() / 1000): number | null {
  const c = current(w ?? null, nowS);
  return c ? Math.round(100 - c.used) : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HARNESS_PROGRAM: Record<string, Program> = {
  claude: "claude-code",
  codex: "codex",
  opencode: "opencode",
  pi: "pi",
  hermes: "hermes",
  antigravity: "antigravity",
};
const HARNESS_INFO = new Map(HARNESSES.map((h: { id: string; name: string }, index: number) => [h.id, { name: h.name, index }]));

/** Formats a `YYYY-MM-DD` day key as a short date like "Nov 25" or "Dec 6". */
export function formatDayDate(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  return m >= 1 && m <= 12 && Number.isFinite(d) ? `${MONTHS[m - 1]} ${d}` : key;
}

export type DayBar = { key: string; label: string; shortDate: string; total: number; share: number; today: boolean };

/**
 * The 14 solid day bars: each day's fresh tokens as a share of the busiest day (0–1), with its display label ("Today"
 * for the last day, otherwise e.g. "Dec 6").
 */
export function dayBars(days: any[]): DayBar[] {
  const top = Math.max(1, ...days.map((d) => d.fresh));
  return days.map((d) => {
    const shortDate = formatDayDate(d.key as string);
    const today = Boolean(d.today);
    return {
      key: d.key as string,
      label: today ? "Today" : shortDate,
      shortDate,
      total: d.fresh as number,
      share: (d.fresh as number) / top,
      today,
    };
  });
}

export type DayProgram = { id: string; program: Program; name: string; fresh: number; share: number };

/**
 * One row per program that used fresh tokens on `day`, sorted most first (ties broken by core's harness order), with
 * each program's share of that day's fresh tokens.
 */
export function dayPrograms(day: any): DayProgram[] {
  const harnesses = (day?.harnesses ?? {}) as Record<string, { fresh?: number }>;
  const entries = Object.entries(harnesses)
    .map(([id, v]) => ({ id, fresh: Number(v?.fresh ?? 0) }))
    .filter((e) => e.fresh > 0 && e.id in HARNESS_PROGRAM);
  const total = entries.reduce((sum, e) => sum + e.fresh, 0);
  if (!total) return [];
  entries.sort((a, b) => b.fresh - a.fresh || (HARNESS_INFO.get(a.id)?.index ?? 99) - (HARNESS_INFO.get(b.id)?.index ?? 99));
  return entries.map(({ id, fresh }) => ({
    id,
    program: HARNESS_PROGRAM[id],
    name: HARNESS_INFO.get(id)?.name ?? id,
    fresh,
    share: fresh / total,
  }));
}

export { dayKey };
