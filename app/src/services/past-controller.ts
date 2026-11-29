import { database } from "@/storage/db";
import { mmkvBacking } from "@/storage/mmkv";
import { useMachines, useSessions, useTerminals } from "@/stores";
import { usePast } from "@/stores/past";
import { links } from "./links";
import { PastStore, readMachine, sidebarTerms, updateLinks } from "./past-sessions";

/** How often the list refreshes while the Past tab is open, and how soon after an agent closes. */
export const PAST_REFRESH_MS = 30_000;
export const AFTER_CLOSE_MS = 3_000;

const backing = mmkvBacking();
let store: PastStore | null = null;
const past = () => (store ??= new PastStore(database(), backing, () => Object.fromEntries(useMachines.getState().machines.map((m) => [m.id, m.name]))));

/** Each live terminal's session log, as the chat read it, keyed the way the sidebar model keys terminals. */
function knownPaths() {
  const out: Record<string, { path?: string }> = {};
  const byMachine = useTerminals.getState().byMachine;
  for (const [key, v] of Object.entries(useSessions.getState().byKey)) {
    const [mid, address] = key.split("/");
    const t = byMachine[mid]?.terminals?.[address];
    if (t && v.path) out[`${mid}/${address}:${t.created_ms}`] = { path: v.path };
  }
  return out;
}

let started = false;
/** Loads what's kept and follows the terminals: links for folding sub-agents, and a refresh when an agent closes. */
export function startPast() {
  if (started) return;
  started = true;
  try { usePast.getState().set({ kept: past().load(), links: JSON.parse(backing.getString("past.links") ?? "{}") }); } catch { /* first run */ }
  const seen = new Map<string, Set<string>>();
  useTerminals.subscribe((s) => {
    const { kept, links: before } = usePast.getState();
    const next = updateLinks(before, sidebarTerms(s.byMachine), kept, knownPaths());
    if (next !== before) { usePast.getState().set({ links: next }); backing.set("past.links", JSON.stringify(next)); }
    for (const [mid, m] of Object.entries(s.byMachine)) {
      const now = new Set(Object.values(m?.terminals ?? {}).filter((t: any) => t.state !== "finished").map((t: any) => t.address));
      const had = seen.get(mid);
      seen.set(mid, now);
      if (had && [...had].some((a) => !now.has(a))) setTimeout(() => void refreshPast(mid), AFTER_CLOSE_MS);
    }
  });
}

/** Reads the sessions of one machine, or of every connected one; a failed read keeps what was there. */
export async function refreshPast(machineId?: string) {
  const states = useMachines.getState().states;
  const ids = machineId ? [machineId] : useMachines.getState().machines.map((m) => m.id).filter((id) => states[id]?.state === "connected");
  await Promise.all(ids.map(async (id) => {
    const conn = links.service(id)?.conn;
    if (!conn || usePast.getState().reading[id]) return;
    usePast.getState().set({ reading: { ...usePast.getState().reading, [id]: true } });
    try {
      const next = await readMachine(conn, id, usePast.getState().kept);
      if (next) { past().save(next, id); usePast.getState().set({ kept: next }); }
    } catch { /* offline or slow: keep the last list */ } finally {
      usePast.getState().set({ reading: { ...usePast.getState().reading, [id]: false } });
    }
  }));
}

export const searchPast = (q: string) => { try { return past().search(q); } catch { return null; } };
