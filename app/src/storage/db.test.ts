import { mkdtempSync, rmSync } from "fs";
import os from "os";
import path from "path";
import { configureDb, migrate, type Driver } from "./db";
import { MIGRATIONS, SCHEMA_VERSION } from "./schema";

/** node:sqlite behind the expo-sqlite shape, so migrations run for real in tests. */
function nodeDriver(file = ":memory:"): Driver & { close?: () => void } {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file);
  return {
    execSync: (sql) => db.exec(sql),
    getFirstSync: (sql, ...p) => (db.prepare(sql).get(...p) ?? null) as never,
    getAllSync: (sql, ...p) => db.prepare(sql).all(...p) as never,
    runSync: (sql, ...p) => db.prepare(sql).run(...p),
    close: () => db.close(),
  };
}

describe("harns.db migrations", () => {
  it("migrates an empty database to the current version with every table", () => {
    const db = nodeDriver();
    expect(migrate(db)).toBe(SCHEMA_VERSION);
    const names = db.getAllSync<{ name: string }>("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name").map((r) => r.name);
    for (const t of ["transcripts", "transcript_entries", "past_sessions", "past_sessions_fts", "usage_days", "usage_meta", "machine_snapshots"]) {
      expect(names).toContain(t);
    }
    expect(db.getFirstSync<{ user_version: number }>("PRAGMA user_version")?.user_version).toBe(SCHEMA_VERSION);
  });
  it("is a no-op the second time", () => {
    const db = nodeDriver();
    migrate(db);
    expect(() => migrate(db)).not.toThrow();
  });
  it("migrates from v3 to v4 preserving existing usage_days rows", () => {
    const db = nodeDriver();
    for (let i = 0; i < 3; i++) db.execSync(MIGRATIONS[i]);
    db.execSync("PRAGMA user_version = 3");
    db.runSync("INSERT INTO usage_days (machine_id, day, harness, fresh, cached) VALUES (?, ?, ?, ?, ?)", "m1", "2026-11-20", "claude", 1500, 300);
    expect(migrate(db)).toBe(SCHEMA_VERSION);
    const rows = db.getAllSync<{ machine_id: string; day: string; harness: string; fresh: number; cached: number; models_json: string | null }>(
      "SELECT machine_id, day, harness, fresh, cached, models_json FROM usage_days",
    );
    expect(rows).toEqual([{ machine_id: "m1", day: "2026-11-20", harness: "claude", fresh: 1500, cached: 300, models_json: null }]);
    db.runSync("INSERT INTO usage_meta (machine_id, full_day) VALUES (?, ?)", "m1", "2026-11-29");
    expect(db.getFirstSync<{ full_day: string }>("SELECT full_day FROM usage_meta WHERE machine_id = ?", "m1")).toEqual({ full_day: "2026-11-29" });
  });
  it("full-text search finds an inserted past session", () => {
    const db = nodeDriver();
    migrate(db);
    db.runSync("INSERT INTO past_sessions_fts (key, machine_id, title, cwd, machine, harness) VALUES (?, ?, ?, ?, ?, ?)",
      "m1|claude|abc", "m1", "Explore-effort 0.9.0", "/srv/code/murmur", "homelab-compute", "Claude Code");
    const hits = db.getAllSync<{ key: string; title: string }>("SELECT key, title FROM past_sessions_fts WHERE past_sessions_fts MATCH ?", "murmur");
    expect(hits).toEqual([{ key: "m1|claude|abc", title: "Explore-effort 0.9.0" }]);
  });
  it("enables WAL journal mode and NORMAL synchronous mode on file-backed databases", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "harns-db-wal-"));
    const db = nodeDriver(path.join(dir, "harns.db"));
    try {
      configureDb(db);
      expect(db.getFirstSync<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode.toLowerCase()).toBe("wal");
      expect(db.getFirstSync<{ synchronous: number }>("PRAGMA synchronous")?.synchronous).toBe(1);
    } finally {
      db.close?.();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
