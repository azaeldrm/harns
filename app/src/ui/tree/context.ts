import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { newestSnapshots } from "@harns/core/model/sidebar/snapshots.js";
import { freshContext } from "@harns/core/model/context-use.js";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";

/**
 * Each agent's context use, from the snapshots harns's statusline relay keeps on its machine
 * (~/.config/harness/context/<terminal>.<tool>.json, one JSON object each), as the desktop's context bar reads them.
 */
type Snap = { percent: number; updatedAt: number };
type ContextStore = { byMachine: Record<string, Record<string, Snap>>; set(m: string, v: Record<string, Snap>): void };
const useContextStore = create<ContextStore>((set) => ({
  byMachine: {},
  set: (m, v) => set((s) => ({ byMachine: { ...s.byMachine, [m]: v } })),
}));

/** Prints every snapshot, one per line (each file is one JSON object). */
export const CONTEXT_SCRIPT = `for f in "$HOME"/.config/harness/context/*.json; do [ -f "$f" ] && cat "$f" && echo; done; true`;

const decode = (b64: string) => { try { return decodeURIComponent(escape(atob(b64))); } catch { return ""; } };

/**
 * Percent of context used by terminal address, newest snapshot per terminal, kept only for live terminals that
 * started before it was written (core's freshContext, as the desktop): a reused address doesn't show the last
 * program's context. Without `terminals`, every snapshot counts.
 */
export function parseContext(out: string, terminals?: any[]): Record<string, number> {
  return percents(newestSnapshots(out.split("\n").filter((l) => l.trim())) as Record<string, Snap>, terminals);
}

async function readContext(machineId: string) {
  const conn = links.service(machineId)?.conn;
  if (!conn) return;
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", CONTEXT_SCRIPT], timeout: 15 }).catch(() => null);
  // the raw readings: which count is decided when drawn, against the terminals known then (a read on launch can come
  // before the terminal list, and filtering it then left every bar empty until the next read)
  if (r?.stdout != null) useContextStore.getState().set(machineId, newestSnapshots(decode(r.stdout).split("\n").filter((l) => l.trim())) as Record<string, Snap>);
}

/** Context used per agent on `machineId` (read every 30 s while the tree is shown), counting only fresh readings. */
export function useContextUse(machineId: string): Record<string, number> | undefined {
  const snaps = useContextStore((s) => s.byMachine[machineId]);
  const terminals = useTerminals((s) => s.byMachine[machineId]?.terminals);
  return useMemo(() => (snaps ? percents(snaps, terminals ? Object.values(terminals) : undefined) : undefined), [snaps, terminals]);
}

/** Percent used by address: fresh readings only once the terminals are known (core's freshContext), all before. */
function percents(snaps: Record<string, Snap>, terminals?: any[]): Record<string, number> {
  const kept = terminals?.length ? freshContext(snaps, terminals) : snaps;
  return Object.fromEntries(Object.entries(kept).map(([address, s]: [string, any]) => [address, Math.max(0, Math.min(100, Number(s.percent)))]));
}

export function useContextReader() {
  const ids = useMachines((s) => s.machines.map((m) => m.id).join(","));
  useEffect(() => {
    const tick = () => { for (const id of ids.split(",").filter(Boolean)) void readContext(id); };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [ids]);
}
