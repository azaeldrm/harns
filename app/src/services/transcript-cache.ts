import type { Driver } from "@/storage/db";

/** The reader's update for one read (core/model/chat/session.js parseReader's shape). */
export type ReaderUpdate = { path: string | null; hint: string | null; offset: number | null; leaf: string | null; reset: boolean; meta: object | null; note: string; added: object[] };
export type Cached = { path: string; hint: string; offset: number; leaf: string; meta: object; entries: object[] };

/** Entries kept per session (the reader sends up to 400 messages on a first read; calls and outputs ride along). */
export const KEEP_ENTRIES = 1200;

/**
 * Keeps a session's reader entries in SQLite, append-only: each read's new entries continue the sequence (nothing is
 * stored twice), a RESET (or a new log path) replaces them, and only the newest KEEP_ENTRIES are kept. Reopening a
 * session replays them through applyRead, so the chat shows at once and offline.
 */
export function saveRead(db: Driver, machineId: string, key: string, r: ReaderUpdate, now = Date.now()) {
  const prev = db.getFirstSync<{ path: string; meta_json: string }>("SELECT path, meta_json FROM transcripts WHERE machine_id = ? AND session_key = ?", machineId, key);
  const path = r.path ?? prev?.path ?? "";
  const replace = r.reset || (prev != null && r.path != null && r.path !== prev.path);
  db.execSync("BEGIN");
  try {
    if (replace) db.runSync("DELETE FROM transcript_entries WHERE machine_id = ? AND session_key = ?", machineId, key);
    const meta = { ...(replace ? {} : JSON.parse(prev?.meta_json ?? "{}")), ...(r.meta ?? {}) };
    db.runSync(
      `INSERT INTO transcripts (machine_id, session_key, path, offset, leaf, meta_json, opened_ms, updated_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (machine_id, session_key) DO UPDATE SET path = excluded.path, offset = COALESCE(?, transcripts.offset),
       leaf = COALESCE(?, transcripts.leaf), meta_json = excluded.meta_json, updated_ms = excluded.updated_ms`,
      machineId, key, path, r.offset ?? 0, r.leaf ?? "", JSON.stringify(meta), now, now, r.offset, r.leaf);
    if (r.hint != null) db.runSync("UPDATE transcripts SET meta_json = json_set(meta_json, '$.__hint', ?) WHERE machine_id = ? AND session_key = ?", r.hint, machineId, key);
    const top = db.getFirstSync<{ n: number | null }>("SELECT MAX(seq) AS n FROM transcript_entries WHERE machine_id = ? AND session_key = ?", machineId, key)?.n ?? -1;
    r.added.forEach((e, i) => db.runSync("INSERT INTO transcript_entries (machine_id, session_key, seq, kind, body) VALUES (?, ?, ?, ?, ?)",
      machineId, key, top + 1 + i, (e as { kind: string }).kind, JSON.stringify(e)));
    db.runSync("DELETE FROM transcript_entries WHERE machine_id = ? AND session_key = ? AND seq <= ?", machineId, key, top + r.added.length - KEEP_ENTRIES);
    db.execSync("COMMIT");
  } catch (e) {
    db.execSync("ROLLBACK");
    throw e;
  }
}

/** What's cached for a session, oldest entry first; null when nothing is. */
export function loadCached(db: Driver, machineId: string, key: string, now = Date.now()): Cached | null {
  const t = db.getFirstSync<{ path: string; offset: number; leaf: string; meta_json: string }>("SELECT path, offset, leaf, meta_json FROM transcripts WHERE machine_id = ? AND session_key = ?", machineId, key);
  if (!t) return null;
  db.runSync("UPDATE transcripts SET opened_ms = ? WHERE machine_id = ? AND session_key = ?", now, machineId, key);
  const rows = db.getAllSync<{ body: string }>("SELECT body FROM transcript_entries WHERE machine_id = ? AND session_key = ? ORDER BY seq", machineId, key);
  const { __hint: hint = "", ...meta } = JSON.parse(t.meta_json || "{}");
  return { path: t.path, hint, offset: t.offset, leaf: t.leaf ?? "", meta, entries: rows.map((r) => JSON.parse(r.body)) };
}

/** Drops sessions not opened for `days` (14 by default). */
export function evictStale(db: Driver, days = 14, now = Date.now()) {
  const cutoff = now - days * 86_400_000;
  db.runSync("DELETE FROM transcript_entries WHERE (machine_id, session_key) IN (SELECT machine_id, session_key FROM transcripts WHERE opened_ms < ? AND updated_ms < ?)", cutoff, cutoff);
  db.runSync("DELETE FROM transcripts WHERE opened_ms < ? AND updated_ms < ?", cutoff, cutoff);
}
