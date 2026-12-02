import { COMMANDS, normalized } from "@harns/core/probes/details-probe.js";
import { uptime } from "@harns/core/model/time.js";

/** A machine's details, as the desktop's machine card reads them (core/probes/details-probe.js), plus its tailnet address and hc version. */
export type Details = {
  os: string; kernel: string; uptime: number | null; board: string;
  cpu: { model: string; cores: number | null; threads: number | null; temp: number | null };
  memory: { total: number | null; available: number | null };
  load: (number | null)[] | null;
  disks: { mount: string; total: number; free: number | null }[];
  gpus: { name: string; load: number | null; memUsed: number | null; memTotal: number | null; temp: number | null; power: number | null; powerLimit: number | null }[];
  ip: string; hc: string;
};
type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };
const decode = (b64?: string) => { try { return b64 ? decodeURIComponent(escape(atob(b64))) : ""; } catch { return ""; } };

/** The desktop's Linux details probe, run with the machine's python3. */
export const DETAILS_ARGV = (() => { const [cmd, args] = COMMANDS.linux(); return [cmd, ...args]; })();
export const IP_ARGV = ["sh", "-c", "tailscale ip -4 2>/dev/null | head -n 1"];

export function parseDetails(out: string): Omit<Details, "ip" | "hc"> | null {
  try { return normalized(JSON.parse(out.trim().split("\n").at(-1) ?? "")); } catch { return null; }
}

export async function readDetails(conn: Conn): Promise<Details | null> {
  const [probe, ip, status] = await Promise.all([
    conn.call("machine.exec", { argv: DETAILS_ARGV, timeout: 15 }),
    conn.call("machine.exec", { argv: IP_ARGV, timeout: 5 }).catch(() => null),
    conn.call("server.status", {}).catch(() => null),
  ]);
  const d = parseDetails(decode(probe?.stdout));
  return d && { ...d, ip: decode(ip?.stdout).trim(), hc: status?.version ? String(status.version) : "" };
}

/** "up 3d 4h", "up 5h 12m", "up 9m" (core's uptime, as the desktop's card). */
export const upFor = (sec: number | null): string => uptime(sec);

/** "NVIDIA GeForce RTX 4090" as "RTX 4090", for a ring's label. */
export function gpuShort(name: string): string {
  return name.replace(/^(NVIDIA\s+)?(GeForce\s+)?/i, "").replace(/\s+Laptop GPU$/i, "").trim() || name;
}
