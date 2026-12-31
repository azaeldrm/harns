import { PAST_B64 } from "@harns/core/bundles/past.generated.js";
import { execKept } from "./remote-script";
import { PAST_HARNESSES, PAST_PER_MACHINE, keepListing, listProgram, matchLinks, noteLinks, openKey, parseListing, pastRows, pastSessions, resumeArgv, sinceFor, termKey } from "@harns/core/model/sidebar/past-sessions.js";
import { agentView, programOf, type PROGRAMS } from "@harns/core/model/agents.js";
import type { Backing } from "@/storage/backing";
import { startIn } from "./launch";
import { parseSessionKey } from "./session-key";
import type { Driver } from "@/storage/db";
import type { HcConn as Conn } from "@/services/hc";
import { base64ToText as decode } from "@/services/base64";

export type PastSession = { a: string; id: string; title: string; prompt?: string; cwd: string; start?: number; at: number; path: string };
export type KeptEntry = { at: number; fullAt?: number; limit: number; v: number; items: PastSession[] };
export type KeptPast = Record<string, KeptEntry>;

/** A session's key across machines, as the search index holds it. */
export const sessionKey = (machineId: string, s: { a: string; id: string }) => `${machineId}|${s.a}|${s.id}`;

/** Reads one machine's sessions (past_sessions.py through machine.exec, from what's already kept); null when it fails. */
export async function readMachine(conn: Conn, machineId: string, kept: KeptPast, now = Date.now()): Promise<KeptPast | null> {
  const since = sinceFor(kept, machineId, now);
  const r = await execKept(conn, "past", listProgram(PAST_B64), [String(PAST_PER_MACHINE), String(since)], 30, 60_000);
  const items = parseListing(decode(r?.stdout));
  return items ? keepListing(kept, machineId, items, now, since === 0) : null;
}

/** Puts one machine's fresh read into what's kept now, leaving every other machine's entry as it is (reads run concurrently). */
export function mergeMachine(current: KeptPast, read: KeptPast, machineId: string): KeptPast {
  return read[machineId] ? { ...current, [machineId]: read[machineId] } : current;
}

/** The name each kept session is shown by (pastTitle), by sessionKey, for searching by it. */
export function pastNames(kept: KeptPast, links: any): Map<string, string> {
  return new Map(pastSessions(kept, new Set(), new Set(), "", links).map((s: any) => [sessionKey(s.machine, s), s.title]));
}

/**
 * Past sessions kept on the phone (SPEC §4.2): rows in `past_sessions` and the full-text index (title, first prompt, folder, machine,
 * harness) for searching offline; each machine's read time and list shape beside them in MMKV.
 */
export class PastStore {
  constructor(private readonly db: Driver, private readonly meta: Backing, private readonly names: () => Record<string, string>) {}

  load(): KeptPast {
    let meta: Record<string, Omit<KeptEntry, "items"> & { name?: string }> = {};
    try { meta = JSON.parse(this.meta.getString("past.meta") ?? "{}"); } catch { meta = {}; }
    const entryOf = (m: Omit<KeptEntry, "items">): KeptEntry => ({ at: m.at, ...(m.fullAt != null ? { fullAt: m.fullAt } : {}), limit: m.limit, v: m.v, items: [] });
    const rows = this.db.getAllSync<any>("SELECT machine_id, harness, id, title, prompt, cwd, path, start_ms, at_ms FROM past_sessions ORDER BY at_ms DESC");
    const kept: KeptPast = {};
    for (const r of rows) {
      const m = meta[r.machine_id];
      if (!m) continue;
      (kept[r.machine_id] ??= entryOf(m)).items.push({ a: r.harness, id: r.id, title: r.title ?? "", ...(r.prompt ? { prompt: r.prompt } : {}), cwd: r.cwd ?? "", path: r.path, at: r.at_ms, ...(r.start_ms != null ? { start: r.start_ms } : {}) });
    }
    for (const [id, m] of Object.entries(meta)) kept[id] ??= entryOf(m);
    return kept;
  }

  /** Syncs one machine's kept list (rows and index) with `kept`'s, upserting only changed rows when the machine name is unchanged. */
  save(kept: KeptPast, machineId: string) {
    const e = kept[machineId];
    if (!e) return;
    const name = this.names()[machineId] ?? machineId;
    let meta: Record<string, Record<string, unknown>> = {};
    try { meta = JSON.parse(this.meta.getString("past.meta") ?? "{}"); } catch { meta = {}; }
    const sameName = meta[machineId]?.name === name;
    const existing = sameName
      ? this.db.getAllSync<any>("SELECT harness, id, title, prompt, cwd, path, start_ms, at_ms FROM past_sessions WHERE machine_id = ?", machineId)
      : null;
    const sameRow = (r: any, s: PastSession) =>
      (r.title ?? "") === s.title && (r.prompt ?? null) === (s.prompt ?? null) && (r.cwd ?? "") === s.cwd &&
      r.path === s.path && (r.start_ms ?? null) === (s.start ?? null) && r.at_ms === s.at;
    if (existing) {
      const oldByKey = new Map(existing.map((r) => [sessionKey(machineId, { a: r.harness, id: r.id }), r]));
      const nextKeys = new Set(e.items.map((s) => sessionKey(machineId, s)));
      const removed = existing.filter((r) => !nextKeys.has(sessionKey(machineId, { a: r.harness, id: r.id })));
      const changed = e.items.filter((s) => { const r = oldByKey.get(sessionKey(machineId, s)); return !r || !sameRow(r, s); });
      if (removed.length || changed.length) {
        this.db.execSync("BEGIN");
        try {
          for (const r of removed) {
            this.db.runSync("DELETE FROM past_sessions WHERE machine_id = ? AND harness = ? AND id = ?", machineId, r.harness, r.id);
            this.db.runSync("DELETE FROM past_sessions_fts WHERE key = ?", sessionKey(machineId, { a: r.harness, id: r.id }));
          }
          for (const s of changed) {
            const key = sessionKey(machineId, s);
            this.db.runSync("INSERT OR REPLACE INTO past_sessions (machine_id, harness, id, title, prompt, cwd, path, start_ms, at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
              machineId, s.a, s.id, s.title, s.prompt ?? null, s.cwd, s.path, s.start ?? null, s.at);
            this.db.runSync("DELETE FROM past_sessions_fts WHERE key = ?", key);
            this.db.runSync("INSERT INTO past_sessions_fts (key, machine_id, title, cwd, machine, harness) VALUES (?, ?, ?, ?, ?, ?)",
              key, machineId, `${s.title} ${s.prompt ?? ""}`, s.cwd, name, (PAST_HARNESSES as Record<string, string>)[s.a] ?? s.a);
          }
          this.db.execSync("COMMIT");
        } catch (err) {
          this.db.execSync("ROLLBACK");
          throw err;
        }
      }
    } else {
      this.db.execSync("BEGIN");
      try {
        this.db.runSync("DELETE FROM past_sessions WHERE machine_id = ?", machineId);
        this.db.runSync("DELETE FROM past_sessions_fts WHERE machine_id = ?", machineId);
        for (const s of e.items) {
          this.db.runSync("INSERT OR REPLACE INTO past_sessions (machine_id, harness, id, title, prompt, cwd, path, start_ms, at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            machineId, s.a, s.id, s.title, s.prompt ?? null, s.cwd, s.path, s.start ?? null, s.at);
          this.db.runSync("INSERT INTO past_sessions_fts (key, machine_id, title, cwd, machine, harness) VALUES (?, ?, ?, ?, ?, ?)",
            sessionKey(machineId, s), machineId, `${s.title} ${s.prompt ?? ""}`, s.cwd, name, (PAST_HARNESSES as Record<string, string>)[s.a] ?? s.a);
        }
        this.db.execSync("COMMIT");
      } catch (err) {
        this.db.execSync("ROLLBACK");
        throw err;
      }
    }
    meta[machineId] = { at: e.at, ...(e.fullAt != null ? { fullAt: e.fullAt } : {}), limit: e.limit, v: e.v, name };
    this.meta.set("past.meta", JSON.stringify(meta));
  }

  forget(machineId: string) {
    this.db.runSync("DELETE FROM past_sessions WHERE machine_id = ?", machineId);
    this.db.runSync("DELETE FROM past_sessions_fts WHERE machine_id = ?", machineId);
  }

  /**
   * The keys of sessions matching every word of `query` (each a prefix), or null for an empty query. A word may also be
   * part of the name a session is shown by (`names`, from pastNames), which the index doesn't hold.
   */
  search(query: string, names: Map<string, string> = new Map()): Set<string> | null {
    const words = query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
    if (!words.length) return null;
    const named = [...names].map(([key, name]) => [key, name.toLowerCase()]);
    const hits = words.map((w) => new Set([
      ...this.db.getAllSync<{ key: string }>("SELECT key FROM past_sessions_fts WHERE past_sessions_fts MATCH ?", `"${w}"*`).map((r) => r.key),
      ...named.filter(([, name]) => name.includes(w)).map(([key]) => key),
    ]));
    return new Set([...hits[0]].filter((key) => hits.every((h) => h.has(key))));
  }
}

/** Live terminals as the sidebar model takes them: addresses made unique across machines (`<machine>/<address>`). */
export function sidebarTerms(byMachine: Record<string, { terminals?: Record<string, any> }>) {
  return Object.entries(byMachine).flatMap(([mid, m]) => Object.values(m?.terminals ?? {}).map((t: any) => ({
    address: `${mid}/${t.address}`, parent: t.parent ? `${mid}/${t.parent}` : null, created_ms: t.created_ms, cwd: t?.foreground?.cwd ?? t.cwd,
    state: t.state ?? (t.finished_ms ? "finished" : "live"), title: t.title, name: t.name, labels: t.labels,
    program: { key: HARNESS_OF[programOf(t) ?? ""] },
  })));
}

/**
 * The Past tab's rows (core's pastRows: newest first, sub-agents folded under the session that started them, live
 * sessions left out), filtered by the full-text matches when searching: a group stays whole when its head matches, or
 * opened with just the sub-agents that do.
 */
export function pastView(kept: KeptPast, online: Set<string>, open: Set<string>, links: any, terms: any[], matches: Set<string> | null) {
  const rows = pastRows(kept, online, open, links, terms, "");
  if (!matches) return rows;
  const hit = (s: any) => s && matches.has(sessionKey(s.machine, s));
  return rows.flatMap((r: any) => {
    if (r.kind === "session") return hit(r.s) ? [r] : [];
    if (hit(r.head)) return [r];
    const kids = r.kids.filter(hit);
    return kids.length ? [{ ...r, kids, opened: true }] : [];
  });
}

/** Sessions open as agents now (left out of the list): each live terminal's session log, as the chat read it. Keys are reading's `sessionKey`s. */
export function openKeys(paths: Record<string, string | undefined>): Set<string> {
  return new Set(Object.entries(paths).flatMap(([k, p]) => { const at = parseSessionKey(k); return at && p ? [openKey(at.machineId, p)] : []; }));
}

const HARNESS_OF: Record<string, string> = { "claude-code": "claude", codex: "codex", pi: "pi", opencode: "opencode", hermes: "hermes", antigravity: "agy", perplexity: "perplexity" } satisfies Record<keyof typeof PROGRAMS, keyof typeof PAST_HARNESSES>;
const sameDir = (a?: string, b?: string) => Boolean(a && b) && a!.replace(/\/+$/, "") === b!.replace(/\/+$/, "");

/**
 * The past logs of sessions still running as agents (left out of Past). The desktop knows each agent's log because it
 * reads them all; the phone reads only the chats it opens, so for the rest a running agent claims a kept session the
 * way core links sub-agents (same folder, started within moments of the terminal), else one with its title in that
 * folder that ran since the terminal started. Exact paths from opened chats come first.
 */
export function runningLogs(kept: KeptPast, byMachine: Record<string, { terminals?: Record<string, any> }>, views: Record<string, { path?: string }>): Set<string> {
  const known = knownPaths(views, byMachine);
  const records: Record<string, any> = {};
  const agents: Array<{ key: string; m: string; t: any; cwd: string; harness: string }> = [];
  for (const [m, entry] of Object.entries(byMachine)) {
    for (const t of Object.values(entry?.terminals ?? {})) {
      const program = programOf(t);
      const harness = program ? HARNESS_OF[program] : undefined;
      if (!harness || t.state === "finished" || t.finished_ms) continue;
      const key = termKey({ address: `${m}/${t.address}`, created_ms: t.created_ms });
      const cwd = t?.foreground?.cwd ?? t.cwd;
      records[key] = { m, cwd, created: t.created_ms, parent: null };
      agents.push({ key, m, t, cwd, harness });
    }
  }
  const matched: Record<string, any> = matchLinks(records, kept, known) ?? records;
  const out = new Set<string>();
  for (const r of Object.values(matched)) if (r.path) out.add(openKey(r.m, r.path));
  for (const a of agents) {
    if (matched[a.key]?.path) continue;
    const title = agentView(a.t).title;
    const hit = (kept[a.m]?.items ?? [])
      .filter((s) => s.a === a.harness && (s.title || s.prompt) === title && sameDir(s.cwd, a.cwd) && s.at >= a.t.created_ms && !out.has(openKey(a.m, s.path)))
      .sort((x, y) => y.at - x.at)[0];
    if (hit) out.add(openKey(a.m, hit.path));
  }
  return out;
}

/** Each live terminal's session log, as the chat read it, keyed the way the sidebar model keys terminals (`machine/address@created`). */
export function knownPaths(views: Record<string, { path?: string }>, byMachine: Record<string, { terminals?: Record<string, any> }>) {
  const out: Record<string, { path?: string }> = {};
  for (const [key, v] of Object.entries(views)) {
    const at = parseSessionKey(key);
    const t = at && byMachine[at.machineId]?.terminals?.[at.address];
    if (at && t && t.created_ms === at.createdMs && v.path) out[termKey({ address: `${at.machineId}/${at.address}`, created_ms: t.created_ms })] = { path: v.path };
  }
  return out;
}

/** Notes which terminal started which (for folding sub-agents), and matches them to their session logs. */
export function updateLinks(links: any, terms: any[], kept: KeptPast, known: Record<string, { path?: string }>, now = Date.now()) {
  const noted = noteLinks(links, terms, now) ?? links ?? {};
  return matchLinks(noted, kept, known) ?? noted;
}

/** Reopens a past session where it ran (SPEC §5.7): `claude --resume <id>`, `codex resume <id>`, `pi --session <path>`, `opencode --session <id>`, `hermes --resume <id>`, `agy --conversation <id>`. */
export async function resume(conn: Conn, s: PastSession, space: string): Promise<string> {
  const run = await conn.call("terminal.run", { ...startIn(s.cwd, resumeArgv(s, [])), labels: { "herdr.space": space }, no_parent: true });
  return run.address;
}

export { resumeArgv };
