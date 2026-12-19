import { AppState } from "react-native";
import { ACTIVITY_DAYS, keepActivity } from "@harns/core/model/activity.js";
import { USAGE_EVERY, dayKey } from "@harns/core/model/token-usage.js";
import { database } from "@/storage/db";
import { useMachines } from "@/stores";
import { useUsage } from "@/stores/usage";
import { links } from "./links";
import { RECENT_DAYS, readQuota, readUsage, UsageStore, type Slots } from "./usage";
import { background } from "@/services/background";

let store: UsageStore | null = null;
const kept = () => (store ??= new UsageStore(database()));
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

const connected = () => { const st = useMachines.getState().states; return useMachines.getState().machines.filter((m) => st[m.id]?.state === "connected"); };

/** How long after a failed full-year read a machine waits before the next one, in ms: a year of logs can outlast the read's time limit. */
const YEAR_RETRY = 60 * 60 * 1000;
const yearFailed = new Map<string, number>();

/**
 * Reads the last `days` days of each of `machines`, keeps them (UsageStore.save) and shows what is then kept, with the
 * activity chart's days; returns why each machine that failed did.
 */
async function readMachines(machines: { id: string }[], days: number, now: number) {
  const errors: Record<string, string> = {}, changed: Record<string, Slots> = {};
  await Promise.all(machines.map(async (m) => {
    const conn = links.service(m.id)?.conn;
    if (!conn) return;
    try {
      kept().save(m.id, await readUsage(conn, days), now, days);
      changed[m.id] = kept().loadMachine(m.id);
    } catch (e) { errors[m.id] = (e as Error).message; }
  }));
  const { byMachine, activity } = useUsage.getState();
  if (Object.keys(changed).length) useUsage.getState().set({ byMachine: { ...byMachine, ...changed }, activity: keepActivity(activity, changed, now) });
  return errors;
}

/**
 * Reads every connected machine's last 14 days (a failure keeps that machine's last reading) and the quota, then, once
 * a day for each machine, its whole year: after, so a long read never holds back today's figures.
 */
export async function refreshUsage(now = Date.now()) {
  if (running) return;
  running = true;
  try {
    const machines = connected();
    const errors = await readMachines(machines, RECENT_DAYS, now);
    const conns = machines.map((m) => links.service(m.id)?.conn).filter(Boolean) as NonNullable<ReturnType<typeof links.service>>["conn"][];
    const quota = conns.length ? await readQuota(conns as never) : useUsage.getState().quota;
    useUsage.getState().set({ errors, quota, at: now });
    const due = machines.filter((m) => !errors[m.id] && kept().lastFullDay(m.id) !== dayKey(now) && now - (yearFailed.get(m.id) ?? -Infinity) >= YEAR_RETRY);
    const failed = await readMachines(due, ACTIVITY_DAYS, now);
    for (const m of due) if (failed[m.id]) yearFailed.set(m.id, now); else yearFailed.delete(m.id);
  } finally { running = false; }
}

let started = false;
/** Loads the kept days and activity, then reads every 5 minutes while the app is open, and when a new machine connects. */
export function startUsage() {
  if (started) return;
  started = true;
  try {
    const byMachine = kept().load();
    useUsage.getState().set({ byMachine, activity: keepActivity(useUsage.getState().activity, byMachine) });
  } catch { /* first run */ }
  const foreground = () => {
    if (timer) clearInterval(timer);
    timer = null;
    if (AppState.currentState !== "active") return;
    const { at } = useUsage.getState();
    if (!at || Date.now() - at >= USAGE_EVERY) background(refreshUsage());
    timer = setInterval(() => background(refreshUsage()), USAGE_EVERY);
  };
  AppState.addEventListener("change", foreground);
  foreground();
  const seen = new Set<string>();
  useMachines.subscribe((s) => {
    for (const [id, st] of Object.entries(s.states)) {
      if (st?.state !== "connected" || seen.has(id)) continue;
      seen.add(id);
      if (!useUsage.getState().errors[id] && AppState.currentState === "active") background(refreshUsage());
    }
  });
}
