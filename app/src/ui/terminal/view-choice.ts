/** Which view an agent opens in: the one kept for it, else Chat when harns reads its sessions and settings say so. */
export function initialView(kept: "chat" | "terminal" | undefined, readable: boolean, settings: { openAsChat: boolean; defaultView: "chat" | "terminal" }): "chat" | "terminal" {
  if (!readable) return "terminal"; // shells, Hermes and other programs without a reader
  if (kept) return kept;
  return settings.openAsChat ? settings.defaultView : "terminal";
}
