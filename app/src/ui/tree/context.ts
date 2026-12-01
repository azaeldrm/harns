import { useEffect } from "react";
import { create } from "zustand";
import { newestSnapshots } from "@harns/core/model/sidebar/snapshots.js";
import { freshContext } from "@harns/core/model/context-use.js";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";

/**
 * Each agent's context use, from the snapshots harns's statusline relay keeps on its machine
 * (~/.config/harness/context/<terminal>.<tool>.json, one JSON object each), as the desktop's context bar reads them.
 */
type ContextStore = { byMachine: Record<string, Record<string, number>>; set(m: string, v: Record<string, number>): void };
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
  const snaps = newestSnapshots(out.split("\n").filter((l) => l.trim()));
  const kept = terminals ? freshContext(snaps, terminals) : snaps;
  return Object.fromEntries(Object.entries(kept).map(([address, s]: [string, any]) => [address, Math.max(0, Math.min(100, Number(s.percent)))]));
}

async function readContext(machineId: string) {
  const conn = links.service(machineId)?.conn;
  if (!conn) return;
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", CONTEXT_SCRIPT], timeout: 15 }).catch(() => null);
  const terminals = Object.values(useTerminals.getState().byMachine[machineId]?.terminals ?? {});
  if (r?.stdout != null) useContextStore.getState().set(machineId, parseContext(decode(r.stdout), terminals));
}

/** Context used per agent on `machineId`, read every 30 s while the tree is shown. */
export function useContextUse(machineId: string): Record<string, number> | undefined {
  return useContextStore((s) => s.byMachine[machineId]);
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
