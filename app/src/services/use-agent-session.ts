import { useCallback, useEffect, useMemo, useRef } from "react";
import { programOf } from "@harns/core/model/agents.js";
import { recordedSessions } from "@harns/core/model/chat/session.js";
import { database } from "@/storage/db";
import { useSessions, useTerminals } from "@/stores";
import { links } from "./links";
import { HARNESSES } from "./send";
import { READ, SessionReader, sessionKey } from "./reading";

/** Opens (and keeps reading) the session of one agent while its chat is on screen. */
export function useAgentSession(machineId: string, address: string) {
  const term = useTerminals((s) => s.byMachine[machineId]?.terminals?.[address]);
  const program = term ? programOf(term) : null;
  const key = term ? sessionKey(machineId, address, term.created_ms) : "";
  const view = useSessions((s) => (key ? s.byKey[key] : undefined));
  const reader = useRef<SessionReader | null>(null);
  const pokedFor = useRef<SessionReader | null>(null);
  const activeRef = useRef(true);
  const peers = useTerminals((s) => Object.values(s.byMachine[machineId]?.terminals ?? {}).filter((t: any) => programOf(t) === program).length - 1);

  const recorded = program ? recordedSessions(term, HARNESSES[program]).join(",") : "";

  useEffect(() => {
    if (!term || !program || !READ.has(program)) return;
    let db = null;
    try { db = database(); } catch { db = null; }
    const r = new SessionReader({ machineId, address, program, pid: term.pid, createdMs: term.created_ms, cwd: term.foreground?.cwd ?? term.cwd, peers: Math.max(0, peers), recorded: recorded ? recorded.split(",") : [] },
      () => links.service(machineId)?.conn ?? undefined, db, (v) => useSessions.getState().set(r.key, v));
    reader.current = r;
    if (!activeRef.current) r.setPaused(true);
    r.open();
    return () => { r.close(); reader.current = null; };
  }, [machineId, address, program, term?.created_ms]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const cur = reader.current;
    if (!cur) return;
    cur.setRecorded(recorded ? recorded.split(",") : []);
    if (pokedFor.current !== cur) {
      pokedFor.current = cur;
      return;
    }
    cur.poke();
  }, [term?.status?.state, term?.turn, term?.title, recorded]);

  const setActive = useCallback((active: boolean) => {
    activeRef.current = active;
    reader.current?.setPaused(!active);
  }, []);

  return useMemo(() => ({ term, program, key, view, readable: Boolean(program && READ.has(program)), setActive }), [term, program, key, view, setActive]);
}
