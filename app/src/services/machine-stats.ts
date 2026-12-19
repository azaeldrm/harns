import { gpuLoad } from "@harns/core/model/gpu-load.js";
import { gpuLines, gpuQueries } from "@harns/core/probes/gpus.js";
import { linuxProbe } from "@harns/core/probes/probes.js";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";

export type Stats = { cpu: number | null; memory: number | null; gpus: { id: string; load: number }[]; disks: { mount: string; used: number; size: number }[]; system: string };
/** One live CPU, memory and GPU reading in the shape core's machineRows expects under `stats[key]`. */
export type ProbeSample = { cpu: number | null; memory: number | null; gpu: string[]; at: number };

/** harns's own Linux probe (CPU, memory, per-GPU load) as the machine card runs it. */
export const PROBE_ARGV = ["python3", "-c", linuxProbe(gpuQueries("linux"))];
/** Disks and the system's name. */
export const EXTRA_SCRIPT = `df -P -k / /home /mnt/* 2>/dev/null | tail -n +2; echo ---; . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"`;

/** Parses the probe's JSON into CPU, memory and `"id, load"` GPU lines, or null when the output isn't a valid reading. */
export function parseProbeSample(out: string, at = Date.now()): ProbeSample | null {
  try {
    const d = JSON.parse(out.trim().split("\n").at(-1) ?? "");
    if (!d || typeof d !== "object" || (typeof d.cpu !== "number" && typeof d.memory !== "number")) return null;
    return {
      cpu: typeof d.cpu === "number" ? d.cpu : null,
      memory: typeof d.memory === "number" ? d.memory : null,
      gpu: gpuLines(d.gpus),
      at,
    };
  } catch {
    return null;
  }
}

/** Parses df and /etc/os-release output into mounted disks (deduplicated by device) and the system name. */
export function parseExtra(out: string): Pick<Stats, "disks" | "system"> {
  const [df, system = ""] = out.split("---\n");
  const seen = new Set<string>();
  const disks = df.split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 6)
    .map((p) => ({ mount: p[5], used: Number(p[2]) * 1024, size: Number(p[1]) * 1024, dev: p[0] }))
    .filter((d) => d.size > 0 && !seen.has(d.dev) && seen.add(d.dev))
    .map(({ mount, used, size }) => ({ mount, used, size }));
  return { disks, system: system.trim() };
}

/** Runs only the CPU, memory and GPU probe (without the disks command); returns null if the probe fails or prints nothing usable. */
export async function readProbe(conn: Conn): Promise<ProbeSample | null> {
  const probe = await conn.call("machine.exec", { argv: PROBE_ARGV, timeout: 15 });
  if (typeof probe?.code === "number" && probe.code !== 0) return null;
  return parseProbeSample(decode(probe?.stdout));
}

/** Runs both the live CPU/memory/GPU probe and the disks/OS probe for the machine card. */
export async function readStats(conn: Conn): Promise<Stats> {
  const [probe, extra] = await Promise.all([
    readProbe(conn),
    conn.call("machine.exec", { argv: ["sh", "-c", EXTRA_SCRIPT], timeout: 15 }),
  ]);
  const gpus = (probe?.gpu ?? []).map((l) => { const g = gpuLoad(l); return { id: g.id, load: g.load ?? 0 }; });
  return { cpu: probe?.cpu ?? null, memory: probe?.memory ?? null, gpus, ...parseExtra(decode(extra?.stdout)) };
}
