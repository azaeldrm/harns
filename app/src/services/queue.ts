import { MessageQueue } from "@harns/core/model/chat/queue.js";
import { create } from "zustand";
import { links } from "@/services/links";
import { send } from "@/services/send";
import { mmkvBacking } from "@/storage/mmkv";
import { Kept } from "@/storage/kept";
import { useTerminals } from "@/stores/terminals";
import { parseSessionKey } from "@/services/session-key";
import { background } from "@/services/background";

/** A message held until its agent's turn ends: what was typed, the files already beside the agent, how to send it. */
export type Queued = { text: string; imagePaths: string[]; program: string | null; sessionPath?: string };

/** The desktop's queue (Alt+Enter), kept in MMKV per session (`machine/address@created`) for a day, so a restart keeps it. */
export const queue = new MessageQueue(new Kept<Queued[]>("queue", 200, mmkvBacking(), 24 * 3600_000));

/** Re-renders what shows the queue (the strip above the composer) when it changes. */
export const useQueue = create<{ rev: number; bump(): void }>((set) => ({ rev: 0, bump: () => set((s) => ({ rev: s.rev + 1 })) }));
export const queuedFor = (owner: string): Queued[] => queue.list(owner);

/** Holds a message for `owner`; it goes when the agent is next idle (at once if it already is). */
export function queueMessage(owner: string, m: Queued): void {
  queue.add(owner, m);
  useQueue.getState().bump();
  background(drain());
}

export function removeQueued(owner: string, index: number): void {
  queue.remove(owner, index);
  useQueue.getState().bump();
}

let draining = false;
/** Sends each session's next message once its agent is idle or done, one per turn, oldest first (MessageQueue.take). */
export async function drain(now = Date.now()): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    const byMachine = useTerminals.getState().byMachine;
    for (const owner of queue.owners()) {
      const session = parseSessionKey(owner);
      const listed = session ? byMachine[session.machineId]?.terminals : undefined;
      const term = session ? listed?.[session.address] : undefined;
      // its session ended (another program may have its address now) or it's from before sessions were keyed: drop it
      if (!session || (listed && (!term || term.created_ms !== session.createdMs || term.state === "finished"))) {
        queue.put(owner, []);
        useQueue.getState().bump();
        continue;
      }
      const machine = session.machineId, terminal = session.address;
      const conn = links.service(machine)?.conn;
      if (!term || !conn) continue; // not linked yet: try again later
      const status = term.status?.state ?? "idle";
      const next = queue.take(owner, status, now) as Queued | null;
      if (!next) continue;
      useQueue.getState().bump();
      try {
        await send(conn, { program: next.program, terminal, status, text: next.text, imagePaths: next.imagePaths, sessionPath: next.sessionPath });
      } catch (e) {
        // unconfirmed over a slow link: it was most likely typed, so it isn't queued again (that would send it twice)
        if ((e as { code?: string }).code === "unconfirmed") continue;
        queue.put(owner, [next, ...queue.list(owner)]); // not sent: back at the front, tried after the next change
        useQueue.getState().bump();
      }
    }
  } finally {
    draining = false;
  }
}

/** Sends queued messages as agents finish: on every change hc reports, and every few seconds (a turn's start window). */
export function startQueue(): () => void {
  const unsub = useTerminals.subscribe(() => background(drain()));
  const timer = setInterval(() => background(drain()), 5000);
  background(drain());
  return () => { unsub(); clearInterval(timer); };
}
