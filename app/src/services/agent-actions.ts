type Conn = { call(method: string, params: object, timeoutMs?: number): Promise<any> };

/** hc presses the stop key, then watches what the program does before it answers: allow it time. */
export const INTERRUPT_TIMEOUT_MS = 30_000;

/** What the long-press sheet does, through the agent's machine's hc link (SPEC §6.1). */
export const agentActions = (conn: Conn, terminal: string) => ({
  interrupt: () => conn.call("terminal.interrupt", { terminal }, INTERRUPT_TIMEOUT_MS),
  /** Pin: herdr's own label, so the desktop sees it too. */
  pin: (on: boolean) => conn.call("terminal.label", { terminal, labels: { "herdr.pinned": on ? "1" : "" } }),
  /** Rename: the name shown on its card (harns.title), without touching the agent's own title. */
  rename: (title: string) => conn.call("terminal.label", { terminal, labels: { "harns.title": title.trim() } }),
  close: () => conn.call("terminal.kill", { terminal }),
  message: (text: string) => conn.call("terminal.send", { terminal, text }),
});
