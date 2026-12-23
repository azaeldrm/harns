import { HarnsPhone, type PhoneDeviceInfo } from "harns-phone";
import type { HcConn as Conn } from "@/services/hc";
import { COMMAND, STARTABLE, programName, type Startable } from "@/services/new-agent";
import { useMachines } from "@/stores";
import type { MachineState } from "@/stores/machines";

/** What harns has on This phone (tools unpacked, hc connected, installed harnesses), shared with the state dump. */
export type ThisPhoneStatus = {
  toolsUnpacked: boolean;
  hcConnected: boolean;
  harnesses: Startable[];
};

/** Everything the "This phone" card shows, read natively from Android and harns's own state. */
export type PhoneDetails = {
  device: string;
  os: string;
  uptime: number | null;
  cpu: { model: string; cores: number | null; load: number[] | null; percent: number | null };
  memory: { total: number | null; available: number | null };
  storage: { total: number | null; available: number | null };
  battery: { level: number | null; charging: boolean | null };
  hc: { version: string; connected: boolean; state: MachineState | null };
  tools: { unpacked: boolean; version: string | null };
  harnesses: { id: Startable; name: string; version: string | null }[];
};

/** What harns has on This phone, or null in a build without the tools (`-PharnsPhoneMachine=true`). */
export function thisPhoneStatus(): ThisPhoneStatus | null {
  if (!HarnsPhone.hasToolset()) return null;
  const { machines, states } = useMachines.getState();
  const local = machines.find((m) => m.local);
  const status = HarnsPhone.status(STARTABLE.map((p) => COMMAND[p]));
  return {
    toolsUnpacked: status.unpacked,
    hcConnected: local !== undefined && states[local.id]?.state === "connected",
    harnesses: STARTABLE.filter((p) => status.commands.includes(COMMAND[p])),
  };
}

/** Maker and model as one label ("Google Pixel 9"), without repeating the maker when the model already starts with it. */
export function deviceName(manufacturer: string, model: string): string {
  const m = manufacturer.trim();
  const d = model.trim();
  const maker = m && m === m.toLowerCase() ? `${m[0].toUpperCase()}${m.slice(1)}` : m;
  if (!d) return maker;
  if (!maker) return d;
  return d.toLowerCase().startsWith(maker.toLowerCase()) ? d : `${maker} ${d}`;
}

function osLabel(info: PhoneDeviceInfo): string {
  const rel = info.androidVersion.trim();
  if (!rel) return info.sdkInt > 0 ? `Android (API ${info.sdkInt})` : "";
  return info.sdkInt > 0 ? `Android ${rel} (API ${info.sdkInt})` : `Android ${rel}`;
}

/** Reads native Android hardware/OS/battery stats, harns toolset status, and (when linked) the local hc version. */
export async function readPhoneDetails(machineId: string, conn?: Conn | null): Promise<PhoneDetails> {
  const [info, server] = await Promise.all([
    HarnsPhone.deviceInfo(),
    conn ? conn.call("server.status", {}).catch(() => null) : Promise.resolve(null),
  ]);
  const status = thisPhoneStatus();
  const machineState = useMachines.getState().states[machineId]?.state ?? null;
  const hcVersion = server?.version ? String(server.version) : "";
  return {
    device: deviceName(info.manufacturer, info.model),
    os: osLabel(info),
    uptime: info.uptimeSec > 0 ? info.uptimeSec : null,
    cpu: {
      model: info.cpuModel.trim(),
      cores: info.cpuCores > 0 ? info.cpuCores : null,
      load: info.cpuLoad,
      percent: info.cpuPercent,
    },
    memory: { total: info.memoryTotal, available: info.memoryAvailable },
    storage: { total: info.storageTotal, available: info.storageAvailable },
    battery: { level: info.batteryLevel, charging: info.batteryCharging },
    hc: { version: hcVersion, connected: status?.hcConnected ?? machineState === "connected", state: machineState },
    tools: { unpacked: status?.toolsUnpacked ?? Boolean(info.toolsVersion), version: info.toolsVersion },
    harnesses: (status?.harnesses ?? []).map((id) => ({
      id,
      name: programName(id),
      version: id === "pi" ? info.piVersion : null,
    })),
  };
}
