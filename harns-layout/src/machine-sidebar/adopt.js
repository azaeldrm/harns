import { programOf } from "./agents.js";
import { readable } from "./sub-agents.js";

/** Two paths name the same folder when they match apart from a trailing separator. */
const same = (a, b) => Boolean(a) && Boolean(b) && String(a).replace(/[\\/]+$/, "") === String(b).replace(/[\\/]+$/, "");

/** Whether pane `p` (an entry of panes()) belongs to space `s` (an entry of spaces()). */
const inSpace = (p, s) => (s.tabs ?? []).some(t => t.id === p.tab);

/** The machine name an address lives on, or null for this computer. */
const machineOf = address => (address.includes("/") ? address.split("/")[0] : null);

/** The bare `herdr.space` label value for a space on `machine` (remote space ids carry a `machine/` prefix). */
const bareSpaceId = (id, machine) => (machine && id.startsWith(`${machine}/`) ? id.slice(machine.length + 1) : id);

/** Whether terminal `t` is running a coding agent harns reads, from its report, program table or command line. */
const isAgentTerminal = t => readable(t) || Boolean(programOf(t));

/**
 * Picks the bare `herdr.space` id an unspaced top-level terminal on `machine` should join: a space on that machine
 * already in `cwd` (active first), else the active or first space there, else the newest `herdr.space` label on that
 * machine's terminals, else a new id.
 */
export function spaceForTerminal(machine, cwd, places, open, all, random = () => Math.random().toString(16).slice(2, 14)) {
  const here = places.filter(s => (s.machine ?? null) === machine);
  if (here.length) {
    const holds = s => same(s.folder, cwd) || open.some(p => inSpace(p, s) && same(p.cwd, cwd));
    const chosen = (cwd ? (here.find(s => s.active && holds(s)) ?? here.find(holds)) : null)
      ?? here.find(s => s.active)
      ?? here[0];
    return bareSpaceId(chosen.id, machine);
  }
  const latest = all
    .filter(t => machineOf(t.address) === machine && t?.labels?.["herdr.space"])
    .sort((a, b) => (b.created_ms ?? 0) - (a.created_ms ?? 0))[0];
  return latest?.labels["herdr.space"] ?? `sp${random()}`;
}

/**
 * Live top-level coding agent terminals on ready machines that have no Herdr pane and no `herdr.space` label yet,
 * paired with the space id to label them with so Herdr adopts them into the sidebar and tabs.
 */
export function unspacedAgents(all, listed, places, open, machineList, random = () => Math.random().toString(16).slice(2, 14)) {
  const ready = new Set(machineList.filter(m => m.layout === "ready").map(m => m.name ?? null));
  const inAgents = listed instanceof Set ? listed : new Set(listed.map(a => a.address));
  const generated = new Map();
  const plan = [];
  for (const t of all) {
    if (!t?.address || (t.state ?? "live") !== "live") continue;
    if (t.parent || inAgents.has(t.address) || t.labels?.["herdr.space"]) continue;
    if (!isAgentTerminal(t)) continue;
    const machine = machineOf(t.address);
    if (!ready.has(machine)) continue;
    const space = generated.get(machine) ?? spaceForTerminal(machine, t.cwd ?? "", places, open, all, random);
    if (!places.some(s => (s.machine ?? null) === machine)) generated.set(machine, space);
    plan.push({ address: t.address, key: `${t.address}@${t.created_ms ?? 0}`, space });
  }
  return plan;
}
