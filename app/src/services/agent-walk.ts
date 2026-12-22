import { machineRows } from "@harns/core/model/agents.js";
import { tree } from "@harns/core/model/terminals.js";
import type { TerminalsState } from "@/services/machine-service";
import type { Key } from "@/services/key-table";
import { useKeys, useTaking } from "@/services/keys";
import { placeOf, sessionKey } from "@/services/session-key";
import { useAgentOrder, useMachines, useTerminals, useUi } from "@/stores";

/** An agent and its sub-agents, as "<machine>/<address>", in the order the machine tree lists them. */
type Family = { machine: string; agent: string; subs: string[] };

/** Every machine's agents as the tree lists them, a folded machine's too; plain terminals aren't walked. */
export function families(machines: { id: string }[], byMachine: Record<string, TerminalsState | undefined>, order: string[]): Family[] {
  return machines.flatMap(({ id }) => {
    const terminals = byMachine[id];
    if (!terminals) return [];
    const out: Family[] = [];
    let last: Family | null = null;
    for (const r of machineRows(tree(terminals), order, (t: { address: string; created_ms: number }) => sessionKey(id, t.address, t.created_ms))) {
      const place = `${id}/${r.view.address}`;
      if (r.kind === "agent") out.push(last = { machine: id, agent: place, subs: [] });
      else if (r.kind === "sub") last?.subs.push(place);
      else last = null;
    }
    return out;
  });
}

const WALKS = { agentUp: ["agent", -1], agentDown: ["agent", 1], machineUp: ["machine", -1], machineDown: ["machine", 1], subUp: ["sub", -1], subDown: ["sub", 1] } as const;

/**
 * Where a key goes from the agent shown (`from`), or null when it isn't one of these or there's nowhere else: the next
 * agent, the next machine's first, or the next of the agent and its sub-agents. Each goes round, as on the desktop.
 */
export function walk(key: Key, list: Family[], from: string | undefined): string | null {
  const [what, dir] = WALKS[key as keyof typeof WALKS] ?? [];
  if (!what || !dir || !list.length) return null;
  const at = list.findIndex((f) => f.agent === from || f.subs.includes(from ?? ""));
  const step = (items: string[], i: number) => items[i < 0 ? (dir > 0 ? 0 : items.length - 1) : (i + dir + items.length) % items.length];
  let to: string;
  if (what === "agent") to = step(list.map((f) => f.agent), at);
  else if (what === "machine") {
    const tops = list.filter((f, i) => f.machine !== list[i - 1]?.machine);
    to = step(tops.map((f) => f.agent), at < 0 ? -1 : tops.findIndex((f) => f.machine === list[at].machine));
    if (at >= 0 && tops.length < 2) return null;
  } else {
    if (at < 0) return null;
    const members = [list[at].agent, ...list[at].subs];
    to = step(members, members.indexOf(from!));
  }
  return to === from ? null : to;
}

/** Takes the keys that walk the agents while this screen is in front and `on`; `open` shows the one they come to. */
export function useAgentWalk(open: (machine: string, address: string) => void, on = true): void {
  useTaking("agents", on);
  useKeys((key) => {
    if (!on || !(key in WALKS)) return false;
    const to = walk(key, families(useMachines.getState().machines, useTerminals.getState().byMachine, useAgentOrder.getState().order), useUi.getState().selected);
    if (to) open(...placeOf(to));
    return true;
  });
}
