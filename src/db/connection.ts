import { Database } from "bun:sqlite";
import { join } from "path";

const dbPath = join(import.meta.dir, "../../../resonance.db");

function openDatabase(): Database {
  const instance = new Database(dbPath, { create: true });
  instance.run("PRAGMA journal_mode = WAL;");
  instance.run("PRAGMA foreign_keys = ON;");
  return instance;
}

let activeDb: Database = openDatabase();

export function closeDatabase(): void {
  try {
    activeDb.run("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
    // Ignore if already closed
  }
  activeDb.close(false);
}

export function reloadDatabase(): Database {
  activeDb = openDatabase();
  return activeDb;
}

// Proxy delegates all operations to the currently active Database instance so DB imports can hot-swap safely.
const db = new Proxy({} as Database, {
  get(_target, prop) {
    const value = (activeDb as any)[prop];
    return typeof value === "function" ? value.bind(activeDb) : value;
  }
});

export default db;
export { dbPath };
