import { migrate, type Driver } from "./db";
import { SCHEMA_VERSION } from "./schema";

/** node:sqlite behind the expo-sqlite shape, so migrations run for real in tests. */
function nodeDriver(): Driver {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  return {
    execSync: (sql) => db.exec(sql),
    getFirstSync: (sql, ...p) => (db.prepare(sql).get(...p) ?? null) as never,
    getAllSync: (sql, ...p) => db.prepare(sql).all(...p) as never,
    runSync: (sql, ...p) => db.prepare(sql).run(...p),
  };
}

describe("harns.db migrations", () => {
  it("migrates an empty database to the current version with every table", () => {
    const db = nodeDriver();
    expect(migrate(db)).toBe(SCHEMA_VERSION);
    const names = db.getAllSync<{ name: string }>("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name").map((r) => r.name);
    for (const t of ["transcripts", "transcript_entries", "past_sessions", "past_sessions_fts", "usage_days", "machine_snapshots"]) {
      expect(names).toContain(t);
    }
    expect(db.getFirstSync<{ user_version: number }>("PRAGMA user_version")?.user_version).toBe(SCHEMA_VERSION);
  });
  it("is a no-op the second time", () => {
    const db = nodeDriver();
    migrate(db);
    expect(() => migrate(db)).not.toThrow();
  });
  it("full-text search finds an inserted past session", () => {
    const db = nodeDriver();
    migrate(db);
    db.runSync("INSERT INTO past_sessions_fts (key, machine_id, title, cwd, machine, harness) VALUES (?, ?, ?, ?, ?, ?)",
      "m1|claude|abc", "m1", "Explore-effort 0.9.0", "/srv/code/murmur", "homelab-compute", "Claude Code");
    const hits = db.getAllSync<{ key: string; title: string }>("SELECT key, title FROM past_sessions_fts WHERE past_sessions_fts MATCH ?", "murmur");
    expect(hits).toEqual([{ key: "m1|claude|abc", title: "Explore-effort 0.9.0" }]);
  });
});
