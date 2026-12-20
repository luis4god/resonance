-- Core database schema for Resonance worship service management system

-- Enable foreign keys support inside transactions or per-session (will be set in connection)
PRAGMA foreign_keys = ON;

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  email TEXT,
  system_role TEXT DEFAULT 'musician' CHECK(system_role IN ('admin', 'musician')),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Roles table for bands and sound teams
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL
);

-- User's global roles (many-to-many relationship)
CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

-- Bands table
CREATE TABLE IF NOT EXISTS bands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  in_rotation INTEGER DEFAULT 1 CHECK(in_rotation IN (0, 1)),
  created_at TEXT DEFAULT (datetime('now'))
);

-- Band members (many-to-many relationship mapping users and roles to bands)
CREATE TABLE IF NOT EXISTS band_members (
  band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (band_id, user_id, role_id)
);

-- Sound Teams table
CREATE TABLE IF NOT EXISTS sound_teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Sound team members
CREATE TABLE IF NOT EXISTS sound_team_members (
  sound_team_id INTEGER NOT NULL REFERENCES sound_teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (sound_team_id, user_id, role_id)
);

-- Songs table (storing ChordPro content)
CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  artist TEXT,
  song_key TEXT,               -- original key, e.g. G, C, Am
  tempo INTEGER,               -- BPM
  chordpro_content TEXT NOT NULL,
  tags TEXT,                   -- comma-separated tags
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Recurring service schedules (templates for weekly or monthly Nth-weekday services)
CREATE TABLE IF NOT EXISTS recurring_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK(frequency IN ('weekly', 'monthly_nth_weekday')),
  day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 0 AND 6), -- 0=Sunday .. 6=Saturday
  week_of_month INTEGER CHECK(week_of_month IN (1, 2, 3, 4, -1)),   -- NULL for weekly; 1..4 or -1 (last) for monthly
  service_time TEXT NOT NULL DEFAULT '18:00',                       -- Start hour, Format: HH:MM
  start_date TEXT,                                                  -- Recurrence start date, Format: YYYY-MM-DD
  end_date TEXT,                                                    -- Recurrence end date, Format: YYYY-MM-DD
  band_id INTEGER REFERENCES bands(id) ON DELETE SET NULL,
  notes TEXT,
  is_active INTEGER DEFAULT 1 CHECK(is_active IN (0, 1)),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Services table
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT DEFAULT 'Sunday Service',
  service_date TEXT NOT NULL,           -- Format: YYYY-MM-DD
  service_time TEXT DEFAULT '09:00',     -- Start hour, Format: HH:MM
  band_id INTEGER REFERENCES bands(id) ON DELETE SET NULL,
  sound_team_id INTEGER REFERENCES sound_teams(id) ON DELETE SET NULL,
  -- Override flags
  band_override INTEGER DEFAULT 0 CHECK(band_override IN (0, 1)),
  sound_team_override INTEGER DEFAULT 0 CHECK(sound_team_override IN (0, 1)),
  original_band_id INTEGER REFERENCES bands(id) ON DELETE SET NULL,
  original_sound_team_id INTEGER REFERENCES sound_teams(id) ON DELETE SET NULL,
  recurring_schedule_id INTEGER REFERENCES recurring_schedules(id) ON DELETE SET NULL,
  status TEXT DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'live', 'completed', 'cancelled')),
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Setlists table (one setlist per service)
CREATE TABLE IF NOT EXISTS setlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER UNIQUE NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  finalized INTEGER DEFAULT 0 CHECK(finalized IN (0, 1)),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Setlist items (ordered songs inside a setlist)
CREATE TABLE IF NOT EXISTS setlist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  setlist_id INTEGER NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  notes TEXT,
  song_key_override TEXT,
  arrangement_flow TEXT,
  transition_engine TEXT,
  transition_chords TEXT,
  UNIQUE(setlist_id, position)
);

-- Setlist suggestions (musicians proposing songs or tone changes to Voice Leader)
CREATE TABLE IF NOT EXISTS setlist_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  setlist_id INTEGER NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  suggested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  suggested_key TEXT,
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'rejected')),
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Saved band-specific voice tones per song (reused automatically in future services)
CREATE TABLE IF NOT EXISTS band_song_keys (
  band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  voice_key TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (band_id, song_id)
);

-- Rotation log for Sound Teams to maintain scheduling history
CREATE TABLE IF NOT EXISTS rotation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sound_team_id INTEGER NOT NULL REFERENCES sound_teams(id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  was_override INTEGER DEFAULT 0 CHECK(was_override IN (0, 1)),
  assigned_at TEXT DEFAULT (datetime('now'))
);

-- Optional slot-matching schedule rules for Bands (pinned slots or subset rotation pools)
CREATE TABLE IF NOT EXISTS band_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK(rule_type IN ('pinned', 'rotation_pool')),
  day_of_week INTEGER CHECK(day_of_week BETWEEN 0 AND 6),          -- 0=Sunday .. 6=Saturday
  week_of_month INTEGER CHECK(week_of_month IN (1, 2, 3, 4, -1)),  -- NULL=every week; 1..4 or -1 (last)
  recurring_schedule_id INTEGER REFERENCES recurring_schedules(id) ON DELETE CASCADE,
  is_active INTEGER DEFAULT 1 CHECK(is_active IN (0, 1)),
  created_at TEXT DEFAULT (datetime('now'))
);

-- Rotation log for Bands to maintain fair workload history across service slots
CREATE TABLE IF NOT EXISTS band_rotation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  band_id INTEGER NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  was_override INTEGER DEFAULT 0 CHECK(was_override IN (0, 1)),
  assigned_at TEXT DEFAULT (datetime('now'))
);

-- Live session states
CREATE TABLE IF NOT EXISTS live_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER UNIQUE NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  current_setlist_item_id INTEGER REFERENCES setlist_items(id) ON DELETE SET NULL,
  is_active INTEGER DEFAULT 1 CHECK(is_active IN (0, 1)),
  started_at TEXT DEFAULT (datetime('now')),
  ended_at TEXT
);

-- Per-user view, theme, instrument, and live stage preferences (persists across devices)
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  primary_role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  secondary_role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  theme TEXT NOT NULL DEFAULT 'dark' CHECK(theme IN ('dark', 'oled', 'light')),
  sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK(sidebar_collapsed IN (0, 1)),
  live_font_scale REAL NOT NULL DEFAULT 1.0,
  live_chord_scale REAL NOT NULL DEFAULT 1.0,
  live_two_cols INTEGER NOT NULL DEFAULT 0 CHECK(live_two_cols IN (0, 1)),
  live_hide_chords INTEGER NOT NULL DEFAULT 0 CHECK(live_hide_chords IN (0, 1)),
  live_nashville INTEGER NOT NULL DEFAULT 0 CHECK(live_nashville IN (0, 1)),
  live_capo INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Level 3: Optional per-instrument / multi-function song parts (riffs, voicings, LH/RH, bass lines)
CREATE TABLE IF NOT EXISTS song_instrument_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  part_label TEXT NOT NULL,
  section_label TEXT,
  part_type TEXT NOT NULL DEFAULT 'voicings' CHECK(part_type IN ('tab', 'voicings', 'arrangement')),
  content TEXT NOT NULL,
  reference_key TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
