import { PROGRAMS } from "@harns/core/model/agents.js";
import { shellQuote, startIn } from "./launch";
import { HARNESSES } from "./send";
import type { HcConn as Conn } from "@/services/hc";

/** Every program harns knows (core/model/agents.js) can be started: a new one there needs its command here. */
export type Startable = keyof typeof PROGRAMS;
export const STARTABLE = Object.keys(PROGRAMS) as Startable[];
export const COMMAND: Record<Startable, string> = { "claude-code": "claude", codex: "codex", pi: "pi", opencode: "opencode", hermes: "hermes", antigravity: "agy", perplexity: "perplexity" };
/** Whether a program works where it's started, so New agent asks for a folder: not Hermes, which works in its own (a container's). */
export const choosesFolder = (program: Startable) => HARNESSES[program]?.folder !== false;
/** Programs that take the first message on their command line, with the flags that go before it (agy reads a starting
 * prompt only from `-i`; a bare one is an error); the others get it typed once they're up. */
const MESSAGE_AS_ARGUMENT: Partial<Record<Startable, string[]>> = { "claude-code": [], codex: [], antigravity: ["-i"] };

/** The folders an agent can start in on a machine: where its terminals and past sessions worked, newest first, then ~. */
export function folderOptions(terminals: any[], pastCwds: { cwd: string; at: number }[] = []): string[] {
  const seen = new Map<string, number>();
  for (const t of terminals) { const cwd = t?.foreground?.cwd ?? t?.cwd; if (cwd) seen.set(cwd, Math.max(seen.get(cwd) ?? 0, t.status_ms ?? t.created_ms ?? 0)); }
  for (const p of pastCwds) if (p.cwd) seen.set(p.cwd, Math.max(seen.get(p.cwd) ?? 0, p.at));
  const sorted = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([cwd]) => cwd).filter((c) => c !== "~");
  return [...sorted, "~"];
}

/** One line run on the machine that names the agent programs installed there. */
export const PROGRAMS_PROBE = `for p in ${STARTABLE.map((p) => COMMAND[p]).join(" ")}; do command -v "$p" >/dev/null 2>&1 && echo "$p"; done; true`;

export function installedPrograms(out: string): Set<Startable> {
  const found = new Set(out.split(/\s+/).filter(Boolean));
  return new Set(STARTABLE.filter((p) => found.has(COMMAND[p])));
}

/**
 * One line for This phone, where a person adds agents to ~/.local/bin: names every program there, after the ones harns
 * knows. An agent harns doesn't know is still one to start, in a plain terminal.
 */
export const PHONE_PROBE = `${PROGRAMS_PROBE.replace(/; true$/, "")}; for f in "$HOME"/.local/bin/*; do [ -f "$f" ] && [ -x "$f" ] && echo "own:\${f##*/}"; done; true`;

/** What the person's own folder on This phone holds besides the agents harns knows and what comes with installing them. */
export function otherPrograms(out: string): string[] {
  const known = new Set([...Object.values(COMMAND), ...TOOLS]);
  return out.split("\n").filter((l) => l.startsWith("own:")).map((l) => l.slice(4).trim()).filter((name) => name && !known.has(name)).sort();
}
const TOOLS = ["node", "npm", "npx", "corepack", "pnpm", "pnpx", "yarn", "bun", "bunx", "uv", "uvx"];

/** The command that starts a program, with the first message when it takes one on its command line. */
export function startArgv(program: Startable, message: string): string[] {
  const m = message.trim();
  const flags = MESSAGE_AS_ARGUMENT[program];
  return m && flags ? [COMMAND[program], ...flags, m] : [COMMAND[program]];
}

/** The herdr space a new agent joins: the machine's most recent one (so the desktop groups it with them), else a new one. */
export function spaceFor(terminals: any[], random = () => Math.random().toString(16).slice(2, 14)): string {
  const latest = [...terminals].filter((t) => t?.labels?.["herdr.space"]).sort((a, b) => (b.created_ms ?? 0) - (a.created_ms ?? 0))[0];
  return latest?.labels["herdr.space"] ?? `sp${random()}`;
}

/** Starts the agent and delivers its first message (SPEC §5.8); returns the new terminal's address. */
export async function startAgent(conn: Conn, o: { program: Startable; cwd: string; message: string; space: string }): Promise<string> {
  const run = await conn.call("terminal.run", { ...startIn(o.cwd, startArgv(o.program, o.message)), labels: { "herdr.space": o.space }, no_parent: true });
  const address = run.address as string;
  if (o.message.trim() && !MESSAGE_AS_ARGUMENT[o.program]) {
    for (let i = 0; i < 40; i++) {
      const t = await conn.call("terminal.get", { terminal: address });
      if (t?.status) break; // it reported in: ready for typing
      await new Promise((r) => setTimeout(r, 250));
    }
    await conn.call("terminal.send", { terminal: address, text: o.message.trim() });
  }
  return address;
}

/** terminal.run params for a login shell in `cwd`; hc doesn't expand `~`, so a home-relative folder is a `cd` in the line. */
function shellIn(cwd: string): { line: string; cwd?: string } {
  const shell = 'exec "${SHELL:-/bin/sh}" -l';
  if (cwd === "~") return { line: `cd && ${shell}` };
  return cwd.startsWith("~/") ? { line: `cd ~/${shellQuote(cwd.slice(2))} && ${shell}` } : { line: shell, cwd };
}

/**
 * Starts a program harns doesn't know in a terminal named after it (its process may show as anything: Node's as
 * "MainThread"). A shell follows it, so what it said as it failed or ended stays on screen.
 */
export async function startOther(conn: Conn, o: { command: string; cwd: string; space: string }): Promise<string> {
  const run = await conn.call("terminal.run", { ...startIn(o.cwd, ["sh", "-c", '"$0"; exec "${SHELL:-/bin/sh}" -l', o.command]), labels: { "herdr.space": o.space, "harns.title": o.command }, no_parent: true });
  return run.address as string;
}

/** Opens a plain terminal in `cwd` (the person's home folder), in their login shell, with `name` as its hc name; returns its address. */
export async function startTerminal(conn: Conn, space: string, cwd = "~", name?: string): Promise<string> {
  const run = await conn.call("terminal.run", { ...shellIn(cwd), ...(name ? { name } : {}), labels: { "herdr.space": space }, no_parent: true });
  return run.address as string;
}

export const programName = (p: Startable) => PROGRAMS[p].name;
