import { useEffect, useState } from "react";
import { initialView } from "./view-choice";

type Kept = { get(key: string): "chat" | "terminal" | undefined; set(key: string, v: "chat" | "terminal" | null): void };

/**
 * An agent's Chat/Terminal view: the one kept for it, else the default. A terminal that just started (a new agent, a
 * resumed session) shows its login shell before the program, so "readable" can turn true after the first render; until
 * the person picks a view, the default follows it then.
 */
export function useViewMode(key: string, readable: boolean, settings: { openAsChat: boolean; defaultView: "chat" | "terminal" }, views: Kept) {
  const [mode, setMode] = useState<"chat" | "terminal">(() => initialView(views.get(key), readable, settings));
  useEffect(() => {
    if (!views.get(key)) setMode(initialView(undefined, readable, settings));
  }, [readable]); // eslint-disable-line react-hooks/exhaustive-deps
  const switchTo = (k: "chat" | "terminal") => { setMode(k); views.set(key, k); };
  return [mode, switchTo] as const;
}
