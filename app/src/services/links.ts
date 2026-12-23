import { AppState, type AppStateStatus } from "react-native";
import { trace } from "@/dev/trace";
import { HarnsPhone } from "harns-phone";
import { HarnsSsh } from "harns-ssh";
import { endpointFor } from "@/dev/endpoints";
import type { Machine } from "@/stores/machines";
import { useMachines, useTerminals } from "@/stores";
import { MachineService, type TerminalsState } from "./machine-service";
import { phoneTransport, sshTransport } from "./transport";

/** While coalescing, the terminals store changes at most this often for each machine. */
export const COALESCE_MS = 1000;
let coalescing = false;
/** Machines whose store entry changed under a second ago: what hc reported since (null: nothing), and the second's end. */
const windows = new Map<string, { next: TerminalsState | null; timer: ReturnType<typeof setTimeout> }>();

/**
 * E Ink: put hc's terminals in the store at most once a second per machine, always ending on the latest, so the store's
 * subscribers (screens, notifier, queue, watcher) see every final state up to a second late.
 */
export function setCoalesceTerminals(on: boolean) {
  coalescing = on;
  if (!on) flushTerminals();
}

function deliver(machineId: string, state: TerminalsState) {
  const w = windows.get(machineId);
  if (w) { w.next = state; return; }
  useTerminals.getState().set(machineId, state);
  // in the background JS timers may not run, and nothing is drawn: nothing is held back there
  if (!coalescing || AppState.currentState === "background") return;
  windows.set(machineId, {
    next: null,
    timer: setTimeout(() => {
      const next = windows.get(machineId)?.next;
      windows.delete(machineId);
      if (next) deliver(machineId, next);
    }, COALESCE_MS),
  });
}

function forget(machineId: string) {
  clearTimeout(windows.get(machineId)?.timer);
  windows.delete(machineId);
}

/** Put whatever is held in the store now. */
function flushTerminals() {
  for (const [machineId, { next }] of [...windows]) {
    forget(machineId);
    if (next) useTerminals.getState().set(machineId, next);
  }
}

/** One MachineService per saved machine, kept in step with the machines store and the app's foreground state. */
class LinkManager {
  private services = new Map<string, { svc: MachineService; machine: Machine }>();
  private started = false;

  start() {
    if (this.started) return;
    this.started = true;
    this.sync(useMachines.getState().machines);
    useMachines.subscribe((s) => this.sync(s.machines));
    AppState.addEventListener("change", (s: AppStateStatus) => {
      if (s === "background") flushTerminals();
      for (const { svc } of this.services.values()) if (s === "active") svc.foreground(); else if (s === "background") svc.background();
    });
  }

  /**
   * Has every link up, or on its way, while the app may be in the background. `fresh` starts them all over: Android froze
   * the process meanwhile, so a link that looks up may be long dead.
   */
  wake(fresh = false) {
    if (!this.started) { this.start(); return; }
    for (const { svc } of this.services.values()) {
      if (fresh) { svc.stop(); svc.start(); } else svc.resume();
    }
  }

  /** Closes the links the watcher doesn't hold, until the next wake or the app is opened. */
  rest() { for (const { svc } of this.services.values()) svc.pause(); }

  service(machineId: string) { return this.services.get(machineId)?.svc; }

  private sync(machines: Machine[]) {
    const ids = new Set(machines.map((m) => m.id));
    for (const [id, { svc }] of this.services) if (!ids.has(id)) { svc.stop(); this.services.delete(id); forget(id); useTerminals.getState().drop(id); }
    for (const m of machines) {
      const had = this.services.get(m.id);
      if (had && had.machine.hostKey.key === m.hostKey.key && had.machine.user === m.user) continue;
      had?.svc.stop();
      const ep = endpointFor(m.name);
      const svc = new MachineService(
        m.local ? phoneTransport(HarnsPhone, m.id) : sshTransport(HarnsSsh, { id: m.id, host: ep.host, port: ep.port, user: m.user, alg: m.hostKey.alg, key: m.hostKey.key, hcPath: m.hcPath }),
        {
          onState: (state, detail) => {
            if (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") trace(`link ${m.name} ${state}${detail ? ` (${detail})` : ""}`);
            useMachines.getState().setState(m.id, state, detail);
          },
          onTerminals: (t) => deliver(m.id, t),
          onHello: (h) => { if (h.core?.id && h.core.id !== m.coreId) useMachines.getState().setCoreId(m.id, h.core.id); },
        },
      );
      this.services.set(m.id, { svc, machine: m });
      svc.start();
    }
  }
}

export const links = new LinkManager();
