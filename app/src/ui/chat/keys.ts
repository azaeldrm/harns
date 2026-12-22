import type { Key } from "@/services/key-table";

/** What the chat screen does with a key; null leaves it to Back. */
export type ChatKey = "closeMenu" | "stop" | "leave" | "chat" | "terminal" | null;

/**
 * Esc closes the skills menu, else stops a working agent (as the desktop's chat), else goes back; the swipe is only ever
 * Back. In a tablet's pane, or with nothing behind this screen, back is leaving the chat itself (`leaves`).
 */
export function chatKey(key: Key, on: { mode: "chat" | "terminal"; readable: boolean; menu: boolean; working: boolean; leaves: boolean }): ChatKey {
  if (key === "chat" || key === "terminal") return on.readable && key !== on.mode ? key : null;
  if (key !== "escape" && key !== "swipe") return null;
  if (on.menu) return "closeMenu";
  if (key === "escape" && on.working) return "stop";
  return on.leaves ? "leave" : null;
}

/** What the composer does with a key; null leaves it to the screen. Ending a dictation here says what happens to it, whatever the settings do. */
export type BoxKey = "send" | "queue" | "paste" | "record" | "endAndSend" | "endAndKeep" | "cancel" | "nothing" | null;

export function boxKey(key: Key, on: { phase: "idle" | "recording" | "transcribing"; canSend: boolean }): BoxKey {
  const { phase } = on;
  switch (key) {
    case "enter": return phase !== "idle" ? "endAndSend" : on.canSend ? "send" : "nothing";
    case "queue": return phase === "idle" && on.canSend ? "queue" : "nothing";
    case "paste": return "paste";
    case "saidSend": return "endAndSend";
    case "saidKeep": return "endAndKeep";
    case "voice": return phase === "idle" ? "record" : phase === "recording" ? "endAndSend" : "nothing";
    case "escape": return phase !== "idle" ? "cancel" : null;
    default: return null;
  }
}
