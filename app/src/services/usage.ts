import { TOKEN_PROBE, dailyUsage, dayKey } from "@harns/core/model/token-usage.js";
import { current, fromProbe, tellingError } from "@harns/core/model/usage.js";
import { pythonAccountProbe } from "@harns/core/probes/probes.js";
import type { Driver } from "@/storage/db";

type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };
/** One machine's reading: `{harness: {slot (epoch s): [fresh, cached]}}`. */
export type Slots = Record<string, Record<string, [number, number]>>;
export type Window = { used: number; resetsAt: number | null } | null;
/** A service's limits; Antigravity's also lists the model groups it counts apart (`also`: Claude and GPT models). */
export type Quota = { fiveHour?: Window; sevenDay?: Window; error?: string; also?: { name: string; fiveHour?: Window; sevenDay?: Window }[] };

/** The services whose limits the usage sheet shows. */
export const SERVICES = ["Claude", "Codex", "Antigravity"] as const;
export type Service = (typeof SERVICES)[number];

const decode = (b64?: string) => { if (!b64) return ""; return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); };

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
      for (const s of want) { const q: Quota = fromProbe(out[s]); got[s] = q.error ? tellingError(got[s], q) : q; }
    } catch {
      for (const s of want) got[s] = tellingError(got[s], { error: "No answer" });
    }
  }
  return Object.fromEntries(SERVICES.map((s) => [s, got[s] ?? { error: "No machine answered" }])) as Record<Service, Quota>;
}

/** A window as the cards show it: the share left (0–100) after any reset that has passed. */
export function percentLeft(w: Window | undefined, nowS = Date.now() / 1000): number | null {
  const c = current(w ?? null, nowS);
  return c ? Math.round(100 - c.used) : null;
}

/**
 * The 14 bars: each day's fresh tokens by harness as a share of the busiest day (so the tallest is full height), the
 * harnesses stacked in core's order, and today marked.
 */
export function bars(days: any[], order: string[]) {
  const top = Math.max(1, ...days.map((d) => d.fresh));
  return days.map((d) => ({
    key: d.key as string, today: Boolean(d.today), total: d.fresh as number,
    parts: order.map((h) => ({ harness: h, share: (d.harnesses[h]?.fresh ?? 0) / top })).filter((p) => p.share > 0),
  }));
}

export { dayKey };
