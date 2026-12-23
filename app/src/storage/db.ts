import { HarnsPhone } from "harns-phone";
import { HarnsSsh } from "harns-ssh";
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

/** Enables WAL journaling and normal sync so cache writes don't block the UI thread on double flash fsyncs. */
export function configureDb(db: Driver): void {
  try {
    db.execSync("PRAGMA journal_mode = WAL");
    db.execSync("PRAGMA synchronous = NORMAL");
  } catch {
    /* in-memory or read-only drivers may ignore journal pragmas */
  }
}

/** Unlocks an encrypted database; throws when this build's SQLite can't encrypt, or the key isn't this file's. */
export function unlock(db: Driver, key: string): void {
  if (!db.getFirstSync("PRAGMA cipher_version")) throw new Error("this build's SQLite has no encryption");
  db.execSync(`PRAGMA key = '${key}'`);
  db.getFirstSync("SELECT count(*) FROM sqlite_master");
}

let opened: Driver | null = null;

type Sqlite = Pick<typeof import("expo-sqlite"), "openDatabaseSync" | "deleteDatabaseSync">;
const PLAIN = "harns.db", ENCRYPTED = "harns-sealed.db";

/**
 * Opens the database this build uses and deletes the other: everything in it can be read again from the machines, so
 * nothing is moved. With a `key` it's encrypted, and one that doesn't open (damaged, or another key's) is started over.
 */
export function openDatabase(sqlite: Sqlite, key: string | null): Driver {
  try { sqlite.deleteDatabaseSync(key ? PLAIN : ENCRYPTED); } catch { /* there is none */ }
  const open = () => {
    const db = sqlite.openDatabaseSync(key ? ENCRYPTED : PLAIN);
    try {
      if (key) unlock(db as unknown as Driver, key);
      configureDb(db as unknown as Driver);
      migrate(db as unknown as Driver);
    } catch (e) { db.closeSync(); throw e; }
    return db as unknown as Driver;
  };
  if (!key) return open();
  try { return open(); } catch { sqlite.deleteDatabaseSync(ENCRYPTED); return open(); }
}

/** The app's database, migrated and configured for WAL journaling: encrypted in builds that run agents on the phone. */
export function database(): Driver {
  return (opened ??= openDatabase(require("expo-sqlite"), HarnsPhone.hasToolset() ? HarnsSsh.dataKey() : null));
}
