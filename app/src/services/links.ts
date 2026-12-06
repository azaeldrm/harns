import { AppState, type AppStateStatus } from "react-native";
import { trace } from "@/dev/trace";
import { HarnsSsh } from "harns-ssh";
import { endpointFor } from "@/dev/endpoints";
import type { Machine } from "@/stores/machines";
import { useMachines, useTerminals } from "@/stores";
import { MachineService } from "./machine-service";
import { sshTransport } from "./transport";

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
      for (const { svc } of this.services.values()) if (s === "active") svc.foreground(); else if (s === "background") svc.background();
    });
  }

  service(machineId: string) { return this.services.get(machineId)?.svc; }

  private sync(machines: Machine[]) {
    const ids = new Set(machines.map((m) => m.id));
    for (const [id, { svc }] of this.services) if (!ids.has(id)) { svc.stop(); this.services.delete(id); useTerminals.getState().drop(id); }
    for (const m of machines) {
      const had = this.services.get(m.id);
      if (had && had.machine.hostKey.key === m.hostKey.key && had.machine.user === m.user) continue;
      had?.svc.stop();
      const ep = endpointFor(m.name);
      const svc = new MachineService(
        sshTransport(HarnsSsh, { id: m.id, host: ep.host, port: ep.port, user: m.user, alg: m.hostKey.alg, key: m.hostKey.key, hcPath: m.hcPath }),
        {
          onState: (state, detail) => {
            if (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") trace(`link ${m.name} ${state}${detail ? ` (${detail})` : ""}`);
            useMachines.getState().setState(m.id, state, detail);
          },
          onTerminals: (t) => useTerminals.getState().set(m.id, t),
          onHello: (h) => { if (h.core?.id && h.core.id !== m.coreId) useMachines.getState().setCoreId(m.id, h.core.id); },
        },
      );
      this.services.set(m.id, { svc, machine: m });
      svc.start();
    }
  }
}

export const links = new LinkManager();
