import type { Driver } from "@/storage/db";

/** node:sqlite behind expo-sqlite's synchronous shape, so database code runs for real in tests. */
export function nodeDriver(): Driver {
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
