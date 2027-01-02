import { SKILLS_ZLIB_B64 } from "@harns/core/bundles/reader.generated.js";
import { compressedReader, readerProgram } from "@harns/core/model/chat/session.js";
import { menuArgs, menuItems, parseSkills, parseWhere } from "@harns/core/model/chat/skills.js";
import { HARNESSES } from "./send";
import { execKept } from "./remote-script";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";

/** One thing the menu offers: a skill or a command, and the text it puts in the box (`/compact`, `$imagegen`). */
export type MenuItem = { name: string; description: string; source: string; kind: "skill" | "command"; text: string };

/** How long a session's list is used before it's read again (agent-chat's cadence). */
export const MENU_FRESH_MS = 30_000;

/** The skills-and-commands reader program kept on each machine (omits *_daemon.py). */
export const SKILLS_PROGRAM = readerProgram(compressedReader(SKILLS_ZLIB_B64));

/** What a harness offers before its machine has been asked: its own commands. */
export function builtinItems(program: string | null): MenuItem[] {
  return program && HARNESSES[program] ? menuItems(HARNESSES[program]) : [];
}

/**
 * Everything the agent's harness offers, read on its machine by the session reader: the skills its log lists and its
 * folders hold, the commands added to it (custom commands, prompts, extension commands), and its own commands. Null
 * when the machine couldn't be asked.
 */
export async function readMenu(conn: Conn, t: { program: string; pid: number; cwd?: string }, path?: string): Promise<MenuItem[] | null> {
  const h = HARNESSES[t.program];
  if (!h) return null;
  const args = ["--app", h.reader, "--pid", String(t.pid), ...menuArgs(h)];
  if (t.cwd) args.push("--cwd", t.cwd);
  if (path) args.push("--known", path);
  const r = await execKept(conn, "skills", SKILLS_PROGRAM, args, 20, 45_000).catch(() => null);
  if (r?.code !== 0) return null;
  const out = decode(r.stdout);
  return menuItems(h, parseSkills(out), parseWhere(out));
}
