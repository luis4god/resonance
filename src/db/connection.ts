import { Database } from "bun:sqlite";
import { join } from "path";

const dbPath = join(import.meta.dir, "../../../resonance.db");

// Initialize Bun SQLite Database
const db = new Database(dbPath, { create: true });

// Enable WAL mode for better concurrency and write efficiency
db.run("PRAGMA journal_mode = WAL;");

// Enforce foreign key constraints
db.run("PRAGMA foreign_keys = ON;");

export default db;
export { dbPath };
