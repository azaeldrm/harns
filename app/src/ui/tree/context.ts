import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { READER_ZLIB_B64 } from "@harns/core/bundles/reader.generated.js";
import { batchProgram, batchRuns, compressedReader, contextShares, parseReader, splitBatch } from "@harns/core/model/chat/session.js";
import { programOf } from "@harns/core/model/agents.js";
import { links } from "@/services/links";
import { READ, readerArgsFor } from "@/services/reading";
import { execKept } from "@/services/remote-script";
import { HARNESSES } from "@/services/send";
import { useMachines, useTerminals } from "@/stores";
import type { Logged } from "@/stores/terminals";
import { background } from "@/services/background";

/**
 * Each agent's context use, from its own session log as the desktop reads it: one brief read of every agent on a
 * machine (the bundled reader in core's batch, kept on the machine), the tokens its newest reply read of the model's
 * window (core's contextShares), and the title its harness keeps with the conversation (agy's, which sets no terminal
 * title; core's agentView names the agent by it). Nothing extra needs installing on the machines. Each reading keeps when its terminal
 * started: an address used again doesn't show the last agent's.
 */
export type Reading = { percent: number; createdMs: number };
type ContextStore = { byMachine: Record<string, Record<string, Reading>>; set(m: string, v: Record<string, Reading>): void };
const useContextStore = create<ContextStore>((set) => ({
  byMachine: {},
  set: (m, v) => set((s) => ({ byMachine: { ...s.byMachine, [m]: v } })),
}));

/** The reader run over a list of sessions (core's batchProgram), as a program kept on the machine. */
const BATCH_PROGRAM = batchProgram(compressedReader(READER_ZLIB_B64));

const decode = (b64: string) => { try { return decodeURIComponent(escape(atob(b64))); } catch { return ""; } };
const encode = (text: string) => btoa(unescape(encodeURIComponent(text)));

/** The longest single argument Linux takes (128 KB), less a margin. */
const ARGUMENT_ROOM = 120_000;

type Known = { path: string; hint: string };
type Target = { address: string; createdMs: number; harness: any; read: (more?: { screen: string }) => string[] };

/** Where each agent's log was found, by machine, address and start, so the next read needn't look for it. */
const known = new Map<string, Known>();
const keyOf = (machineId: string, t: { address: string; createdMs: number }) => `${machineId}/${t.address}@${t.createdMs}`;

/** The agents on a machine the reader can read, each with its harness and its brief read's arguments. */
export function contextTargets(machineId: string, terminals: Record<string, any>): Target[] {
  const live = Object.values(terminals ?? {}).filter((t: any) => (t.state ?? "live") === "live" && t.pid);
  const programs = live.map((t: any) => programOf(t));
  return live.flatMap((t: any, i) => {
    const program = programs[i];
    if (!program || !READ.has(program)) return [];
    const peers = programs.filter((p) => p === program).length - 1;
    const at = { machineId, address: t.address, program, pid: t.pid, createdMs: t.created_ms, cwd: t.foreground?.cwd ?? t.cwd, peers };
    return [{ address: t.address, createdMs: t.created_ms, harness: HARNESSES[program],
      read: (more) => readerArgsFor(at, { ...known.get(keyOf(machineId, at)), ...more, offset: 0, brief: true }) }];
  });
}

/** The readings whose terminal is still the one at its address; all of them until the terminals are known. */
export function currentReadings(readings: Record<string, Reading>, terminals?: Record<string, any>): Record<string, number> {
  const all = !terminals || !Object.keys(terminals).length;
  return Object.fromEntries(Object.entries(readings).filter(([a, r]) => all || terminals[a]?.created_ms === r.createdMs).map(([a, r]) => [a, r.percent]));
}

const reading = new Set<string>();

/**
 * Reads a machine's agents once (not while the last read is under way): those whose session only the screen tells apart
 * are read again with it. An agent whose run failed keeps its last reading.
 */
async function readContext(machineId: string) {
  const conn = links.service(machineId)?.conn;
  if (!conn || reading.has(machineId)) return;
  reading.add(machineId);
  try {
    const targets = contextTargets(machineId, useTerminals.getState().byMachine[machineId]?.terminals ?? {});
    const run = async (lists: string[][]) => {
      const outs: (string | null)[] = [];
      for (const part of batchRuns(lists, ARGUMENT_ROOM, encode) as string[][][]) {
        const r = await execKept(conn, "context", BATCH_PROGRAM, [encode(JSON.stringify(part))], 30, 60_000).catch(() => null);
        const got = r?.code === 0 ? splitBatch(decode(r.stdout ?? "")) : [];
        outs.push(...part.map((_, i) => got[i] ?? null));
      }
      return outs;
    };
    const outs = await run(targets.map((t) => t.read()));
    const unsure = targets.map((_, i) => i).filter((i) => { const o = outs[i]; if (o == null) return false; const r = parseReader(o); return !r.path && r.need; });
    if (unsure.length) {
      const screens = await Promise.all(unsure.map(async (i) => String((await conn.call("terminal.read", { terminal: targets[i].address, lines: 40 }).catch(() => null))?.text ?? "").slice(-3000)));
      (await run(unsure.map((i, n) => targets[i].read({ screen: screens[n] })))).forEach((out, n) => { if (out != null) outs[unsure[n]] = out; });
    }
    const shares = contextShares(outs, targets), before = useContextStore.getState().byMachine[machineId] ?? {};
    const next: Record<string, Reading> = {}, titlesBefore = useTerminals.getState().logged[machineId] ?? {}, titles: Record<string, Logged> = {};
    targets.forEach((t, i) => {
      const out = outs[i], held = before[t.address], heldTitle = titlesBefore[t.address];
      if (out == null) {
        if (held?.createdMs === t.createdMs) next[t.address] = held;
        if (heldTitle?.createdMs === t.createdMs) titles[t.address] = heldTitle;
        return;
      }
      const r = parseReader(out);
      if (r.path) known.set(keyOf(machineId, t), { path: r.path, hint: r.hint ?? "" });
      if (shares[t.address] != null) next[t.address] = { percent: shares[t.address], createdMs: t.createdMs };
      const logged = (r.meta as { title?: unknown } | null)?.title, title = typeof logged === "string" ? logged.trim() : "";
      if (title) titles[t.address] = { title, createdMs: t.createdMs };
    });
    useContextStore.getState().set(machineId, next);
    useTerminals.getState().setLogged(machineId, titles);
  } finally { reading.delete(machineId); }
}

/** Context used per agent on `machineId`, by address (read every 30 s while the tree is shown). */
export function useContextUse(machineId: string): Record<string, number> | undefined {
  const readings = useContextStore((s) => s.byMachine[machineId]);
  const terminals = useTerminals((s) => s.byMachine[machineId]?.terminals);
  return useMemo(() => (readings ? currentReadings(readings, terminals) : undefined), [readings, terminals]);
}

export function useContextReader() {
  const ids = useMachines((s) => s.machines.map((m) => m.id).join(","));
  useEffect(() => {
    const tick = () => { for (const id of ids.split(",").filter(Boolean)) background(readContext(id)); };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [ids]);
}
