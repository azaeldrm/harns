import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { useShallow } from "zustand/react/shallow";
import { machineRows as treeRows } from "@harns/core/model/agents.js";
import { CONTAINERS_EVERY } from "@harns/core/model/stats-parts.js";
import { agentCounts, machineRows as coreMachineRows, readContainers } from "@harns/core/model/stats.js";
import { tree } from "@harns/core/model/terminals.js";
import { background } from "@/services/background";
import { base64ToText as decode } from "@/services/base64";
import type { HcConn as Conn } from "@/services/hc";
import { loginLine } from "@/services/launch";
import { links } from "@/services/links";
import type { TerminalsState } from "@/services/machine-service";
import { readProbe, type ProbeSample } from "@/services/machine-stats";
import { useMachines, useTerminals } from "@/stores";

/** How often live CPU, memory and GPU readings refresh while the Stats tab is visible, in ms. */
export const MACHINES_EVERY = 5000;

/** Live agent counts across all machines, shaped for core's todayView. */
export type AgentCounts = { working: number; blocked: number };

/** One machine row from core's machineRows, keyed by the phone's machine id with its display name in `name`. */
export type MachineRow = {
  key: string;
  name: string;
  online: boolean;
  agents: number;
  working: number;
  blocked: number;
  cpu: number | null;
  memory: number | null;
  gpu: string[];
};

/** One running Docker container parsed by core's parseContainers. */
export type ContainerItem = { name: string; image: string; up: string; health: string | null };

/** One machine's Docker reading, keyed by machine id with its display name in `name`, for core's containersView. */
export type ContainerRead = {
  key: string;
  name: string;
  list?: ContainerItem[];
  missing?: boolean;
  error?: string;
};

type ContainerResult = { list?: ContainerItem[]; missing?: boolean; error?: string };
type ExecOpts = { on?: string; timeout?: number };
type ExecResult = { code: number; stdout: string; stderr: string };

const COMMON_PATH = "/usr/local/bin:/opt/homebrew/bin:/snap/bin:$HOME/.local/bin";

/**
 * Builds an `exec(program, args, opts)` adapter over an hc connection for core's `readContainers`. Runs through the
 * remote login shell with common binary directories on PATH so tools like `docker` are found even though hc omits the
 * login PATH; exit 127 stays 127 so core reports a missing program as `{ missing: true }`.
 */
export function hcExec(conn: Conn) {
  return async (program: string, args: string[], opts?: ExecOpts): Promise<ExecResult> => {
    const timeoutS = Math.max(1, Math.ceil((opts?.timeout ?? 15_000) / 1000));
    const script = `PATH="$PATH:${COMMON_PATH}"; export PATH; ${loginLine([program, ...args])}`;
    try {
      const r = await conn.call("machine.exec", { argv: ["sh", "-c", script], timeout: timeoutS }, (timeoutS + 10) * 1000);
      return { code: typeof r?.code === "number" ? r.code : 1, stdout: decode(r?.stdout), stderr: decode(r?.stderr) };
    } catch (e) {
      return { code: 1, stdout: "", stderr: (e as Error)?.message ?? String(e) };
    }
  };
}

/** Collects every live agent and sub-agent across machines using the same tree rules as MachineTree. */
function liveAgents(byMachine: Record<string, TerminalsState>): { address: string; status: string }[] {
  const out: { address: string; status: string }[] = [];
  for (const [machineId, state] of Object.entries(byMachine)) {
    if (!state?.terminals) continue;
    for (const row of treeRows(tree(state))) {
      if (row.kind === "terminal") continue;
      out.push({ address: `${machineId}/${row.view.address}`, status: row.view.state });
    }
  }
  return out;
}

/** Tracks whether the app is currently in the foreground (`AppState.currentState === "active"`). */
function useForeground(): boolean {
  const [foreground, setForeground] = useState(() => AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    setForeground(AppState.currentState === "active");
    return () => sub?.remove();
  }, []);
  return foreground;
}

/** Counts working and blocked live agents and sub-agents across all machines, returning a stable object while counts match. */
export function useAgentCounts(): AgentCounts {
  return useTerminals(useShallow((s) => agentCounts(liveAgents(s.byMachine))));
}

/**
 * Live machine rows for core's machinesView: polls CPU, memory and GPU every 5 s for each connected machine while
 * `active` and in the foreground, without overlapping reads for a machine. Keeps the last sample on a single failure
 * and re-evaluates on every tick so core drops stale readings after 15 s.
 */
export function useMachineRows(active: boolean): MachineRow[] {
  const foreground = useForeground();
  const live = active && foreground;
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const terminalsByMachine = useTerminals((s) => s.byMachine);
  const [samples, setSamples] = useState<Record<string, ProbeSample>>({});
  const [now, setNow] = useState(() => Date.now());
  const inFlight = useRef(new Set<string>());
  const liveRef = useRef(live);
  liveRef.current = live;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!live) return;
    const probeOne = (machineId: string) => {
      if (inFlight.current.has(machineId)) return;
      const conn = links.service(machineId)?.conn;
      if (!conn) return;
      inFlight.current.add(machineId);
      background(
        readProbe(conn)
          .then((sample) => {
            if (!mounted.current || !liveRef.current || !sample) return;
            setSamples((prev) => ({ ...prev, [machineId]: sample }));
            setNow(Date.now());
          })
          .catch(() => {
            // Keep the last sample; core drops it after 15 s on a later tick.
          })
          .finally(() => {
            inFlight.current.delete(machineId);
          }),
      );
    };
    const poll = () => {
      setNow(Date.now());
      const { machines: list, states: st } = useMachines.getState();
      for (const m of list) {
        if (st[m.id]?.state === "connected") probeOne(m.id);
      }
    };
    poll();
    const timer = setInterval(poll, MACHINES_EVERY);
    const seen = new Set(
      useMachines.getState().machines.filter((m) => useMachines.getState().states[m.id]?.state === "connected").map((m) => m.id),
    );
    const unsub = useMachines.subscribe((s) => {
      for (const m of s.machines) {
        const up = s.states[m.id]?.state === "connected";
        if (up && !seen.has(m.id)) {
          seen.add(m.id);
          probeOne(m.id);
        } else if (!up) {
          seen.delete(m.id);
        }
      }
    });
    return () => {
      clearInterval(timer);
      unsub();
    };
  }, [live]);

  return useMemo(() => {
    const list = machines.map((m) => ({
      name: m.id,
      layout: states[m.id]?.state === "connected" ? "ready" : (states[m.id]?.state ?? "connecting"),
    }));
    const names = new Map(machines.map((m) => [m.id, m.name || m.id]));
    return coreMachineRows(list, liveAgents(terminalsByMachine), [], samples, now).map((r: MachineRow) => ({
      ...r,
      name: names.get(r.key) ?? r.key,
    }));
  }, [machines, states, terminalsByMachine, samples, now]);
}

/**
 * Live Docker container readings across connected machines, read immediately and then every `CONTAINERS_EVERY` ms
 * while `active` and in the foreground, without overlapping reads for a machine. Returns null before the first reading.
 */
export function useContainerReads(active: boolean): ContainerRead[] | null {
  const foreground = useForeground();
  const live = active && foreground;
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const [byMachine, setByMachine] = useState<Record<string, ContainerResult>>({});
  const [loaded, setLoaded] = useState(false);
  const inFlight = useRef(new Set<string>());
  const liveRef = useRef(live);
  liveRef.current = live;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!live) return;
    const readTargets = (targets: { id: string }[]) => {
      const started: Promise<[string, ContainerResult]>[] = [];
      for (const m of targets) {
        if (inFlight.current.has(m.id)) continue;
        const conn = links.service(m.id)?.conn;
        if (!conn) continue;
        inFlight.current.add(m.id);
        started.push(
          readContainers(hcExec(conn), m.id)
            .then((res: ContainerResult): [string, ContainerResult] => [m.id, res])
            .finally(() => { inFlight.current.delete(m.id); }),
        );
      }
      if (!started.length) {
        if (inFlight.current.size === 0 && mounted.current && liveRef.current) setLoaded(true);
        return;
      }
      background(
        Promise.all(started).then((entries) => {
          if (!mounted.current || !liveRef.current) return;
          setByMachine((prev) => {
            const next = { ...prev };
            for (const [id, res] of entries) next[id] = res;
            return next;
          });
          setLoaded(true);
        }),
      );
    };
    const poll = () => {
      const { machines: list, states: st } = useMachines.getState();
      readTargets(list.filter((m) => st[m.id]?.state === "connected"));
    };
    poll();
    const timer = setInterval(poll, CONTAINERS_EVERY);
    const seen = new Set(
      useMachines.getState().machines.filter((m) => useMachines.getState().states[m.id]?.state === "connected").map((m) => m.id),
    );
    const unsub = useMachines.subscribe((s) => {
      const newlyUp: { id: string }[] = [];
      for (const m of s.machines) {
        const up = s.states[m.id]?.state === "connected";
        if (up && !seen.has(m.id)) {
          seen.add(m.id);
          newlyUp.push(m);
        } else if (!up) {
          seen.delete(m.id);
        }
      }
      if (newlyUp.length) readTargets(newlyUp);
    });
    return () => {
      clearInterval(timer);
      unsub();
    };
  }, [live]);

  return useMemo(() => {
    if (!loaded) return null;
    return machines
      .filter((m) => states[m.id]?.state === "connected" && m.id in byMachine)
      .map((m) => ({ key: m.id, name: m.name || m.id, ...byMachine[m.id] }));
  }, [loaded, machines, states, byMachine]);
}
