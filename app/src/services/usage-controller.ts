import { AppState } from "react-native";
import { USAGE_EVERY } from "@harns/core/model/token-usage.js";
import { database } from "@/storage/db";
import { useMachines } from "@/stores";
import { useUsage } from "@/stores/usage";
import { links } from "./links";
import { readQuota, readUsage, UsageStore } from "./usage";
import { background } from "@/services/background";

let store: UsageStore | null = null;
const kept = () => (store ??= new UsageStore(database()));
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

const connected = () => { const st = useMachines.getState().states; return useMachines.getState().machines.filter((m) => st[m.id]?.state === "connected"); };

/** Reads every connected machine's usage (a failure keeps that machine's last reading) and the quota. */
export async function refreshUsage() {
  if (running) return;
  running = true;
  try {
    const errors: Record<string, string> = {};
    const byMachine = { ...useUsage.getState().byMachine };
    const machines = connected();
    await Promise.all(machines.map(async (m) => {
      const conn = links.service(m.id)?.conn;
      if (!conn) return;
      try {
        const slots = await readUsage(conn);
        byMachine[m.id] = slots;
        kept().save(m.id, slots);
      } catch (e) { errors[m.id] = (e as Error).message; }
    }));
    const conns = machines.map((m) => links.service(m.id)?.conn).filter(Boolean) as NonNullable<ReturnType<typeof links.service>>["conn"][];
    const quota = conns.length ? await readQuota(conns as never) : useUsage.getState().quota;
    useUsage.getState().set({ byMachine, errors, quota, at: Date.now() });
  } finally { running = false; }
}

let started = false;
/** Loads the kept days, then reads every 5 minutes while the app is open, and as soon as a machine without a reading connects. */
export function startUsage() {
  if (started) return;
  started = true;
  try { useUsage.getState().set({ byMachine: kept().load() }); } catch { /* first run */ }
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
