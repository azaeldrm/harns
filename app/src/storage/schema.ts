/** harns.db: caches for instant and offline display (SPEC §4.2). Migrations are forward-only, by PRAGMA user_version. */
export const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE transcripts (
    machine_id TEXT NOT NULL, session_key TEXT NOT NULL, path TEXT NOT NULL, offset INTEGER NOT NULL,
    leaf TEXT, meta_json TEXT, opened_ms INTEGER NOT NULL DEFAULT 0, updated_ms INTEGER NOT NULL,
    PRIMARY KEY (machine_id, session_key)
  );
  CREATE TABLE transcript_entries (
    machine_id TEXT NOT NULL, session_key TEXT NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL,
    role TEXT, phase TEXT, call_id TEXT, body TEXT NOT NULL, images_json TEXT,
    PRIMARY KEY (machine_id, session_key, seq)
  );
  CREATE INDEX transcript_entries_tail ON transcript_entries(machine_id, session_key, seq DESC);
  CREATE TABLE past_sessions (
    machine_id TEXT NOT NULL, harness TEXT NOT NULL, id TEXT NOT NULL, title TEXT, cwd TEXT, path TEXT NOT NULL,
    start_ms INTEGER, at_ms INTEGER NOT NULL, parent_key TEXT,
    PRIMARY KEY (machine_id, harness, id)
  );
  CREATE VIRTUAL TABLE past_sessions_fts USING fts5(machine_id UNINDEXED, harness_key UNINDEXED, title, cwd, machine, harness);
  CREATE TABLE usage_days (
    machine_id TEXT NOT NULL, day TEXT NOT NULL, harness TEXT NOT NULL, fresh INTEGER NOT NULL, cached INTEGER NOT NULL,
    PRIMARY KEY (machine_id, day, harness)
  );
  CREATE TABLE machine_snapshots (
    machine_id TEXT PRIMARY KEY, terminals_json TEXT NOT NULL, stats_json TEXT, updated_ms INTEGER NOT NULL
  );
  `,
  // v2: the search index carries each session's own key, so a match maps back to its row
  `
  DROP TABLE past_sessions_fts;
  CREATE VIRTUAL TABLE past_sessions_fts USING fts5(key UNINDEXED, machine_id UNINDEXED, title, cwd, machine, harness, tokenize = 'unicode61');
  `,
  // v3: a session's first prompt, kept apart from the harness's title for it
  `
  ALTER TABLE past_sessions ADD COLUMN prompt TEXT;
  `,
  // v4: per-model fresh tokens per day, and the local day of each machine's last full-year usage read
  `
  ALTER TABLE usage_days ADD COLUMN models_json TEXT;
  CREATE TABLE usage_meta (
    machine_id TEXT PRIMARY KEY, full_day TEXT NOT NULL
  );
  `,
];
export const SCHEMA_VERSION = MIGRATIONS.length;
