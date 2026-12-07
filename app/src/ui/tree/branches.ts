import { useEffect } from "react";
import { create } from "zustand";
import { links } from "@/services/links";
import { useTerminals } from "@/stores";
import { background } from "@/services/background";

/** Each machine's git branch per folder, read with one machine.exec over its hc link every 30 s while shown. */
const useBranchStore = create<{ byMachine: Record<string, Record<string, string>>; set(m: string, b: Record<string, string>): void }>((set) => ({
  byMachine: {},
  set: (m, b) => set((s) => ({ byMachine: { ...s.byMachine, [m]: b } })),
}));

const decode = (b64: string) => { try { return decodeURIComponent(escape(atob(b64))); } catch { return ""; } };

/** One shell line that prints "<dir>\t<branch>" for each folder that is a git checkout. */
export function branchScript(dirs: string[]): string {
  const quoted = dirs.map((d) => `'${d.replace(/'/g, `'\\''`)}'`).join(" ");
  return `for d in ${quoted}; do b=$(git -C "$d" branch --show-current 2>/dev/null) && [ -n "$b" ] && printf '%s\\t%s\\n' "$d" "$b"; done; true`;
}

export function parseBranches(out: string): Record<string, string> {
  return Object.fromEntries(out.split("\n").map((l) => l.split("\t")).filter((p) => p.length === 2 && p[1]));
}

export async function readBranches(machineId: string, dirs: string[]) {
  const conn = links.service(machineId)?.conn;
  if (!conn || dirs.length === 0) return;
  const r = await conn.call("machine.exec", { argv: ["sh", "-c", branchScript(dirs)], timeout: 15 }).catch(() => null);
  if (r?.stdout) useBranchStore.getState().set(machineId, parseBranches(decode(r.stdout)));
}

export function useBranches() {
  const byMachine = useBranchStore((s) => s.byMachine);
  const terminals = useTerminals((s) => s.byMachine);
  useEffect(() => {
    const tick = () => {
      for (const [m, st] of Object.entries(useTerminals.getState().byMachine)) { // the current terminals, not the first render's
        const dirs = [...new Set(Object.values(st.terminals).map((t: any) => t?.foreground?.cwd ?? t?.cwd).filter(Boolean))] as string[];
        background(readBranches(m, dirs));
      }
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [Object.keys(terminals).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  return byMachine;
}
