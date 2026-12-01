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
  /** Close: the session and every terminal it started end and leave the tree (closeSession). */
  close: (terminals: Record<string, any> = {}) => closeSession(conn, terminal, terminals),
  message: (text: string) => conn.call("terminal.send", { terminal, text }),
});

/** The terminals `terminal` started, and theirs, deepest first (so a child ends before its parent). */
export function descendants(terminal: string, terminals: Record<string, any>): string[] {
  const kids = Object.values(terminals).filter((t: any) => t?.parent === terminal || String(t?.parent ?? "").split("/").pop() === terminal).map((t: any) => t.address as string);
  return kids.flatMap((k) => [...descendants(k, terminals), k]);
}

/** How long a closed session's terminals get to exit before they're removed anyway. */
export const CLOSE_WAIT_MS = 8000;

/**
 * Closing a session ends it everywhere: the agent's program and every terminal it started are stopped, and once they
 * have exited they're removed from hc, so nothing is left in the tree (a stopped terminal hc kept showed as a dead
 * row); the session's log stays, so it lists under Past.
 */
export async function closeSession(conn: Conn, terminal: string, terminals: Record<string, any>, wait = CLOSE_WAIT_MS): Promise<void> {
  const all = [...descendants(terminal, terminals), terminal];
  await Promise.all(all.map((t) => conn.call("terminal.kill", { terminal: t }).catch(() => {})));
  const until = Date.now() + wait;
  for (const t of all) {
    while (Date.now() < until) {
      const got = await conn.call("terminal.get", { terminal: t }).catch(() => null);
      if (!got || got.state !== "live") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    await conn.call("terminal.rm", { terminal: t }).catch(() => {});
  }
}
