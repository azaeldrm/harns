import { useEffect } from "react";
import { create } from "zustand";
import { READER_ZLIB_B64 } from "@harns/core/bundles/reader.generated.js";
import { batchProgram, compressedReader, contextShares, splitBatch } from "@harns/core/model/chat/session.js";
import { programOf } from "@harns/core/model/agents.js";
import { links } from "@/services/links";
import { READ, readerArgsFor } from "@/services/reading";
import { execKept } from "@/services/remote-script";
import { HARNESSES } from "@/services/send";
import { useMachines, useTerminals } from "@/stores";

/**
 * Each agent's context use, from its own session log as the desktop reads it: one brief read of every agent on a
 * machine (the bundled reader in core's batch, kept on the machine), the tokens its newest reply read of the model's
 * window (core's contextShares). Nothing extra needs installing on the machines.
 */
type ContextStore = { byMachine: Record<string, Record<string, number>>; set(m: string, v: Record<string, number>): void };
const useContextStore = create<ContextStore>((set) => ({
  byMachine: {},
  set: (m, v) => set((s) => ({ byMachine: { ...s.byMachine, [m]: v } })),
}));

/** The reader run over a list of sessions (core's batchProgram), as a program kept on the machine. */
const BATCH_PROGRAM = batchProgram(compressedReader(READER_ZLIB_B64));

const decode = (b64: string) => { try { return decodeURIComponent(escape(atob(b64))); } catch { return ""; } };
const encode = (text: string) => btoa(unescape(encodeURIComponent(text)));

/** The agents on a machine the reader can read, each as its address, harness and brief-read arguments. */
export function contextTargets(machineId: string, terminals: Record<string, any>) {
  const live = Object.values(terminals ?? {}).filter((t: any) => (t.state ?? "live") === "live" && t.pid);
  const programs = live.map((t: any) => programOf(t));
  return live.flatMap((t: any, i) => {
    const program = programs[i];
    if (!program || !READ.has(program)) return [];
    const peers = programs.filter((p) => p === program).length - 1;
    const args = readerArgsFor({ machineId, address: t.address, program, pid: t.pid, createdMs: t.created_ms, cwd: t.foreground?.cwd ?? t.cwd, peers },
      { offset: 0, brief: true });
    return [{ address: t.address, harness: HARNESSES[program], args }];
  });
}

async function readContext(machineId: string) {
  const conn = links.service(machineId)?.conn;
  const targets = contextTargets(machineId, useTerminals.getState().byMachine[machineId]?.terminals ?? {});
  if (!conn || !targets.length) return;
  const r = await execKept(conn, "context", BATCH_PROGRAM, [encode(JSON.stringify(targets.map((t) => t.args)))], 30, 60_000).catch(() => null);
  if (r?.code === 0 && r.stdout != null) useContextStore.getState().set(machineId, contextShares(splitBatch(decode(r.stdout)), targets));
}

/** Context used per agent on `machineId`, by address (read every 30 s while the tree is shown). */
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
