import { gpuLines, gpuQueries } from "@harns/core/probes/gpus.js";
import { linuxProbe } from "@harns/core/probes/probes.js";

export type Stats = { cpu: number | null; memory: number | null; gpus: { id: string; load: number }[]; disks: { mount: string; used: number; size: number }[]; system: string };
type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };
const decode = (b64?: string) => { try { return b64 ? decodeURIComponent(escape(atob(b64))) : ""; } catch { return ""; } };

/** harns's own Linux probe (CPU, memory, per-GPU load) as the machine card runs it. */
export const PROBE_ARGV = ["python3", "-c", linuxProbe(gpuQueries("linux"))];
/** Disks and the system's name. */
export const EXTRA_SCRIPT = `df -P -k / /home /mnt/* 2>/dev/null | tail -n +2; echo ---; . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"`;

export function parseProbe(out: string): Pick<Stats, "cpu" | "memory" | "gpus"> {
  try {
    const d = JSON.parse(out.trim().split("\n").at(-1) ?? "{}");
    return {
      cpu: typeof d.cpu === "number" ? d.cpu : null,
      memory: typeof d.memory === "number" ? d.memory : null,
      gpus: gpuLines(d.gpus).map((l: string) => { const [id, load] = l.split(",").map((s) => s.trim()); return { id, load: Number(load) }; }),
    };
  } catch {
    return { cpu: null, memory: null, gpus: [] };
  }
}

export function parseExtra(out: string): Pick<Stats, "disks" | "system"> {
  const [df, system = ""] = out.split("---\n");
  const seen = new Set<string>();
  const disks = df.split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 6)
    .map((p) => ({ mount: p[5], used: Number(p[2]) * 1024, size: Number(p[1]) * 1024, dev: p[0] }))
    .filter((d) => d.size > 0 && !seen.has(d.dev) && seen.add(d.dev))
    .map(({ mount, used, size }) => ({ mount, used, size }));
  return { disks, system: system.trim() };
}

export async function readStats(conn: Conn): Promise<Stats> {
  const [probe, extra] = await Promise.all([
    conn.call("machine.exec", { argv: PROBE_ARGV, timeout: 15 }),
    conn.call("machine.exec", { argv: ["sh", "-c", EXTRA_SCRIPT], timeout: 15 }),
  ]);
  return { ...parseProbe(decode(probe?.stdout)), ...parseExtra(decode(extra?.stdout)) };
}
