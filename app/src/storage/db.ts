import { MIGRATIONS } from "./schema";

/** The slice of expo-sqlite's synchronous API harns uses; tests pass node:sqlite through the same shape. */
export interface Driver {
  execSync(sql: string): void;
  getFirstSync<T>(sql: string, ...params: unknown[]): T | null;
  getAllSync<T>(sql: string, ...params: unknown[]): T[];
  runSync(sql: string, ...params: unknown[]): unknown;
}

/** Brings the database up to the newest schema, one migration per transaction; returns the version reached. */
export function migrate(db: Driver): number {
  const current = db.getFirstSync<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.execSync("BEGIN");
    try {
      db.execSync(MIGRATIONS[v]);
      db.execSync(`PRAGMA user_version = ${v + 1}`);
      db.execSync("COMMIT");
    } catch (e) {
      db.execSync("ROLLBACK");
      throw e;
    }
  }
  return MIGRATIONS.length;
}

let opened: Driver | null = null;

/** The app's harns.db, migrated. */
export function database(): Driver {
  if (opened) return opened;
  // Loaded lazily so tests (and code that never needs the cache) don't touch the native module.
  const { openDatabaseSync } = require("expo-sqlite") as typeof import("expo-sqlite");
  const db = openDatabaseSync("harns.db") as unknown as Driver;
  migrate(db);
  opened = db;
  return db;
}
