import { liveSessionKey, parseSessionKey as parseKey, sessionKey as keyOf } from "@harns/core/model/session-key.js";
import { useTerminals } from "@/stores/terminals";

/** One key per live session across harns (chat views, the queue, drafts, attachments, Past): `machine/address@created` (core/model/session-key.js, as the desktop). */
export const sessionKey = (machineId: string, address: string, createdMs: number): string => keyOf(machineId, address, createdMs);

export function parseSessionKey(key: string): { machineId: string; address: string; createdMs: number } | null {
  const p = parseKey(key);
  return p?.machine ? { machineId: p.machine, address: p.address, createdMs: p.createdMs } : null;
}

/** The session at `machine/address` now (what hc lists there), or null while none is listed. */
export const currentSessionKey = (machineId: string, address: string): string | null =>
  liveSessionKey(machineId, address, useTerminals.getState().byMachine[machineId]?.terminals);

/** "<machine>/<address>" taken apart: an address has no slash, a machine's id may. */
export function placeOf(place: string): [machine: string, address: string] {
  const at = place.lastIndexOf("/");
  return [place.slice(0, at), place.slice(at + 1)];
}
