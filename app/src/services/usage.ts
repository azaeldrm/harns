import { ACTIVITY_DAYS } from "@harns/core/model/activity.js";
import { SERVICES } from "@harns/core/model/stats-parts.js";
import { TOKEN_PROBE, dayKey } from "@harns/core/model/token-usage.js";
import { fromProbe, tellingError } from "@harns/core/model/usage.js";
import { pythonAccountProbe } from "@harns/core/probes/probes.js";
import type { Driver } from "@/storage/db";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";

/** One quarter-hour or day slot: `[fresh, cached, per-model fresh]`. */
export type Slot = [number, number, Record<string, number>?];
/** A stored day slot loaded from SQLite, always carrying its per-model fresh map. */
export type DaySlot = [number, number, Record<string, number>];
/** One machine's reading: `{harness: {slot (epoch s): [fresh, cached, {model: fresh}?]}}`. */
export type Slots = Record<string, Record<string, Slot>>;
export type Window = { used: number; resetsAt: number | null } | null;
/** A service's 5-hour and weekly limits, or the reason they couldn't be read. */
export type Quota = { fiveHour?: Window; sevenDay?: Window; error?: string };
export type Service = string;

/** Days covered by the regular 5-minute refresh; days older than this never lose tokens to log deletion. */
export const RECENT_DAYS = 14;
const SERVICE_IDS: readonly string[] = SERVICES.map((s: { id: string }) => s.id);

/** Runs core's token-usage probe on a machine (python3, then python); throws when neither answers with its JSON. */
export async function readUsage(conn: Conn, days = RECENT_DAYS): Promise<Slots> {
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

/** Local `YYYY-MM-DD` key `daysAgo` calendar days before `now`. */
function dayOffset(now: number, daysAgo: number): string {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return dayKey(d.getTime());
}

/** Parses a stored `models_json` column into a `{ model: fresh }` map, falling back to an empty object. */
function parseModels(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

type DayEntry = { fresh: number; cached: number; models: Record<string, number> };

/** Folds a machine's quarter-hour slots into local calendar days between `fromDay` and `toDay` (inclusive), summing per-model splits. */
function foldDays(slots: Slots, fromDay: string, toDay: string): Map<string, Map<string, DayEntry>> {
  const out = new Map<string, Map<string, DayEntry>>();
  const fromSec = dayStartS(fromDay);
  const [ty, tm, td] = toDay.split("-").map(Number);
  const toEndSec = new Date(ty, tm - 1, td + 1).getTime() / 1000;
  for (const [harness, hours] of Object.entries(slots ?? {})) {
    for (const [hour, value] of Object.entries(hours ?? {})) {
      const sec = Number(hour);
      if (!Number.isFinite(sec) || sec < fromSec || sec >= toEndSec || !Array.isArray(value)) continue;
      const day = dayKey(sec * 1000);
      if (day < fromDay || day > toDay) continue;
      const fresh = Number(value[0]) || 0;
      const cached = Number(value[1]) || 0;
      const models = value[2] && typeof value[2] === "object" ? value[2] : null;
      let hasModel = false;
      if (models) for (const n of Object.values(models)) if (Number(n) > 0) { hasModel = true; break; }
      if (fresh === 0 && cached === 0 && !hasModel) continue;
      let byHarness = out.get(day);
      if (!byHarness) { byHarness = new Map(); out.set(day, byHarness); }
      let entry = byHarness.get(harness);
      if (!entry) { entry = { fresh: 0, cached: 0, models: {} }; byHarness.set(harness, entry); }
      entry.fresh += fresh;
      entry.cached += cached;
      if (models) {
        for (const [model, n] of Object.entries(models)) {
          const count = Number(n) || 0;
          if (count > 0) entry.models[model] = (entry.models[model] ?? 0) + count;
        }
      }
    }
  }
  return out;
}

type StoredDayRow = { day: string; harness: string; fresh: number; cached: number; models_json: string | null };

/** Shapes `usage_days` rows for one machine back into day slots keyed by local midnight epoch seconds. */
function rowsToSlots(rows: StoredDayRow[]): Record<string, Record<string, DaySlot>> {
  const out: Record<string, Record<string, DaySlot>> = {};
  for (const r of rows) {
    (out[r.harness] ??= {})[String(dayStartS(r.day))] = [r.fresh, r.cached, parseModels(r.models_json)];
  }
  return out;
}

/**
 * Usage kept on the phone (`usage_days` and `usage_meta`): up to `ACTIVITY_DAYS` of local-day totals and per-model
 * splits per machine and harness. Recent days (the last 14) are replaced on each read; older days inside a wider read
 * keep whichever of the stored and read rows has more fresh tokens so deleted harness logs never erase history.
 */
export class UsageStore {
  constructor(private readonly db: Driver) {}

  /** Saves a reading covering `span` days up to `now` in one transaction, and records `full_day` when `span` covers the full year. */
  save(machineId: string, slots: Slots, now = Date.now(), span = RECENT_DAYS) {
    const today = dayOffset(now, 0);
    const keepFrom = dayOffset(now, ACTIVITY_DAYS - 1);
    const recentFrom = dayOffset(now, RECENT_DAYS - 1);
    const spanFrom = dayOffset(now, Math.max(1, span) - 1);
    const readFrom = spanFrom < keepFrom ? keepFrom : spanFrom;
    const replaceFrom = readFrom > recentFrom ? readFrom : recentFrom;
    const folded = foldDays(slots, readFrom, today);

    this.db.execSync("BEGIN");
    try {
      this.db.runSync("DELETE FROM usage_days WHERE machine_id = ? AND day < ?", machineId, keepFrom);
      this.db.runSync("DELETE FROM usage_days WHERE machine_id = ? AND day >= ?", machineId, replaceFrom);
      const olderKept = new Map<string, { fresh: number; hasModels: boolean }>();
      if (readFrom < replaceFrom) {
        for (const r of this.db.getAllSync<{ day: string; harness: string; fresh: number; models_json: string | null }>(
          "SELECT day, harness, fresh, models_json FROM usage_days WHERE machine_id = ? AND day >= ? AND day < ?",
          machineId, readFrom, replaceFrom,
        )) {
          olderKept.set(`${r.day}\0${r.harness}`, { fresh: r.fresh, hasModels: Boolean(r.models_json) });
        }
      }
      for (const [day, byHarness] of folded) {
        for (const [harness, entry] of byHarness) {
          const modelsJson = Object.keys(entry.models).length ? JSON.stringify(entry.models) : null;
          if (day >= replaceFrom) {
            this.db.runSync(
              "INSERT INTO usage_days (machine_id, day, harness, fresh, cached, models_json) VALUES (?, ?, ?, ?, ?, ?)",
              machineId, day, harness, entry.fresh, entry.cached, modelsJson,
            );
          } else {
            const prev = olderKept.get(`${day}\0${harness}`);
            if (!prev || entry.fresh > prev.fresh || (entry.fresh === prev.fresh && !prev.hasModels && modelsJson !== null)) {
              this.db.runSync(
                "INSERT INTO usage_days (machine_id, day, harness, fresh, cached, models_json) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(machine_id, day, harness) DO UPDATE SET fresh = excluded.fresh, cached = excluded.cached, models_json = excluded.models_json",
                machineId, day, harness, entry.fresh, entry.cached, modelsJson,
              );
            }
          }
        }
      }
      if (span >= ACTIVITY_DAYS) {
        this.db.runSync(
          "INSERT INTO usage_meta (machine_id, full_day) VALUES (?, ?) ON CONFLICT(machine_id) DO UPDATE SET full_day = excluded.full_day",
          machineId, today,
        );
      }
      this.db.execSync("COMMIT");
    } catch (e) { this.db.execSync("ROLLBACK"); throw e; }
  }

  /** Returns the local `YYYY-MM-DD` day of the machine's last completed full-year read, or null if it has never had one. */
  lastFullDay(machineId: string): string | null {
    return this.db.getFirstSync<{ full_day: string }>("SELECT full_day FROM usage_meta WHERE machine_id = ?", machineId)?.full_day ?? null;
  }

  /** Returns one machine's kept days as `[fresh, cached, models]` day slots keyed by local midnight epoch seconds. */
  loadMachine(machineId: string): Record<string, Record<string, DaySlot>> {
    const rows = this.db.getAllSync<StoredDayRow>(
      "SELECT day, harness, fresh, cached, models_json FROM usage_days WHERE machine_id = ?",
      machineId,
    );
    return rowsToSlots(rows);
  }

  /** Returns every machine's kept days as `[fresh, cached, models]` day slots, for core's dailyUsage, modelMix and keepActivity. */
  load(): Record<string, Record<string, Record<string, DaySlot>>> {
    const out: Record<string, Record<string, Record<string, DaySlot>>> = {};
    for (const r of this.db.getAllSync<StoredDayRow & { machine_id: string }>(
      "SELECT machine_id, day, harness, fresh, cached, models_json FROM usage_days",
    )) {
      ((out[r.machine_id] ??= {})[r.harness] ??= {})[String(dayStartS(r.day))] = [r.fresh, r.cached, parseModels(r.models_json)];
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
    const want = SERVICE_IDS.filter((s) => !got[s] || got[s].error);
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
  return Object.fromEntries(SERVICE_IDS.map((s) => [s, got[s] ?? { error: "No machine answered" }])) as Record<Service, Quota>;
}

