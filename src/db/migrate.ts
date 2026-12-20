import db from "./connection.ts";
import { readFileSync } from "fs";
import { join } from "path";

export async function migrate() {
  console.log("Starting database migrations...");
  try {
    const schemaPath = join(import.meta.dir, "schema.sql");
    const sql = readFileSync(schemaPath, "utf-8");

    // Execute full multi-statement schema script
    db.exec(sql);

    // Ensure incremental columns exist on pre-existing databases
    const serviceColumns = db.query("PRAGMA table_info(services)").all() as { name: string }[];
    if (!serviceColumns.some((col) => col.name === "recurring_schedule_id")) {
      db.run("ALTER TABLE services ADD COLUMN recurring_schedule_id INTEGER REFERENCES recurring_schedules(id) ON DELETE SET NULL");
      console.log("Added recurring_schedule_id column to services table.");
    }
    if (!serviceColumns.some((col) => col.name === "end_time")) {
      db.run("ALTER TABLE services ADD COLUMN end_time TEXT");
      console.log("Added end_time column to services table.");
    }

    const recurringColumns = db.query("PRAGMA table_info(recurring_schedules)").all() as { name: string }[];
    if (!recurringColumns.some((col) => col.name === "start_date")) {
      db.run("ALTER TABLE recurring_schedules ADD COLUMN start_date TEXT");
      console.log("Added start_date column to recurring_schedules table.");
    }
    if (!recurringColumns.some((col) => col.name === "end_date")) {
      db.run("ALTER TABLE recurring_schedules ADD COLUMN end_date TEXT");
      console.log("Added end_date column to recurring_schedules table.");
    }

    const bandColumns = db.query("PRAGMA table_info(bands)").all() as { name: string }[];
    if (!bandColumns.some((col) => col.name === "in_rotation")) {
      db.run("ALTER TABLE bands ADD COLUMN in_rotation INTEGER DEFAULT 1 CHECK(in_rotation IN (0, 1))");
      console.log("Added in_rotation column to bands table.");
    }

    const suggestionColumns = db.query("PRAGMA table_info(setlist_suggestions)").all() as { name: string }[];
    if (!suggestionColumns.some((col) => col.name === "suggested_key")) {
      db.run("ALTER TABLE setlist_suggestions ADD COLUMN suggested_key TEXT");
      console.log("Added suggested_key column to setlist_suggestions table.");
    }

    const prefColumns = db.query("PRAGMA table_info(user_preferences)").all() as { name: string }[];
    if (!prefColumns.some((col) => col.name === "primary_role_id")) {
      db.run("ALTER TABLE user_preferences ADD COLUMN primary_role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL");
      console.log("Added primary_role_id column to user_preferences table.");
    }
    if (!prefColumns.some((col) => col.name === "secondary_role_id")) {
      db.run("ALTER TABLE user_preferences ADD COLUMN secondary_role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL");
      console.log("Added secondary_role_id column to user_preferences table.");
    }

    const setlistItemColumns = db.query("PRAGMA table_info(setlist_items)").all() as { name: string }[];
    if (!setlistItemColumns.some((col) => col.name === "arrangement_flow")) {
      db.run("ALTER TABLE setlist_items ADD COLUMN arrangement_flow TEXT");
      console.log("Added arrangement_flow column to setlist_items table.");
    }
    if (!setlistItemColumns.some((col) => col.name === "transition_engine")) {
      db.run("ALTER TABLE setlist_items ADD COLUMN transition_engine TEXT");
      console.log("Added transition_engine column to setlist_items table.");
    }
    if (!setlistItemColumns.some((col) => col.name === "transition_chords")) {
      db.run("ALTER TABLE setlist_items ADD COLUMN transition_chords TEXT");
      console.log("Added transition_chords column to setlist_items table.");
    }

    console.log("Migrations applied successfully!");
  } catch (error) {
    console.error("Migration failed:", error);
    process.exit(1);
  }
}

// Run if called directly
if (import.meta.main) {
  migrate();
}
