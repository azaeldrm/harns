import { useMachines } from "@/stores";
import { links } from "./links";

/**
 * A machine's hc connection that re-renders when its link comes up or drops (links.service(...).conn alone isn't
 * reactive: a screen opened before the link was up kept a missing connection).
 */
export function useLink(machine: string | undefined) {
  const linked = useMachines((s) => (machine ? s.states[machine]?.state === "connected" : false));
  return linked && machine ? links.service(machine)?.conn ?? undefined : undefined;
}
