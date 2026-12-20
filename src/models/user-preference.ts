import db from "../db/connection.ts";

export type ThemePreference = "dark" | "oled" | "light";

export interface RoleOption {
  id: number;
  name: string;
}

export interface UserPreferences {
  user_id: number;
  primary_role_id: number | null;
  secondary_role_id: number | null;
  primary_role_name?: string | null;
  secondary_role_name?: string | null;
  theme: ThemePreference;
  sidebar_collapsed: number;
  live_font_scale: number;
  live_chord_scale: number;
  live_two_cols: number;
  live_hide_chords: number;
  live_nashville: number;
  live_capo: number;
  updated_at?: string;
}

export function getAllMusicalRoles(): RoleOption[] {
  return db.query("SELECT id, name FROM roles ORDER BY id ASC").all() as RoleOption[];
}

export function getDefaultUserPreferences(userId: number): UserPreferences {
  return {
    user_id: userId,
    primary_role_id: null,
    secondary_role_id: null,
    primary_role_name: null,
    secondary_role_name: null,
    theme: "dark",
    sidebar_collapsed: 0,
    live_font_scale: 1.0,
    live_chord_scale: 1.0,
    live_two_cols: 0,
    live_hide_chords: 0,
    live_nashville: 0,
    live_capo: 0
  };
}

export function getUserPreferences(userId: number): UserPreferences {
  const row = db
    .query(`
      SELECT up.*,
             r1.name AS primary_role_name,
             r2.name AS secondary_role_name
      FROM user_preferences up
      LEFT JOIN roles r1 ON r1.id = up.primary_role_id
      LEFT JOIN roles r2 ON r2.id = up.secondary_role_id
      WHERE up.user_id = ?
    `)
    .get(userId) as UserPreferences | null;
  if (!row) return getDefaultUserPreferences(userId);
  return {
    ...getDefaultUserPreferences(userId),
    ...row
  };
}

export function getAllUserInstrumentsMap(): Map<
  number,
  { primary: string | null; secondary: string | null }
> {
  const rows = db
    .query(`
      SELECT up.user_id,
             r1.name AS primary_role_name,
             r2.name AS secondary_role_name
      FROM user_preferences up
      LEFT JOIN roles r1 ON r1.id = up.primary_role_id
      LEFT JOIN roles r2 ON r2.id = up.secondary_role_id
    `)
    .all() as {
      user_id: number;
      primary_role_name: string | null;
      secondary_role_name: string | null;
    }[];

  const map = new Map<number, { primary: string | null; secondary: string | null }>();
  for (const r of rows) {
    map.set(r.user_id, {
      primary: r.primary_role_name,
      secondary: r.secondary_role_name
    });
  }
  return map;
}

function clamp(val: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, val)) * 10) / 10;
}

function toBit(val: unknown, fallback: number): number {
  if (val === undefined || val === null) return fallback;
  if (typeof val === "boolean") return val ? 1 : 0;
  return Number(val) ? 1 : 0;
}

function parseNullableRoleId(val: unknown, fallback: number | null): number | null {
  if (val === undefined) return fallback;
  if (val === null || val === "" || val === "0" || val === 0) return null;
  const num = Number(val);
  if (Number.isNaN(num) || num <= 0) return null;
  return num;
}

export function updateUserPreferences(
  userId: number,
  patch: Partial<{
    primary_role_id: number | string | null;
    secondary_role_id: number | string | null;
    theme: string;
    sidebar_collapsed: boolean | number;
    live_font_scale: number;
    live_chord_scale: number;
    live_two_cols: boolean | number;
    live_hide_chords: boolean | number;
    live_nashville: boolean | number;
    live_capo: number;
  }>
): UserPreferences {
  const current = getUserPreferences(userId);

  const primary_role_id = parseNullableRoleId(patch.primary_role_id, current.primary_role_id);
  let secondary_role_id = parseNullableRoleId(patch.secondary_role_id, current.secondary_role_id);
  if (primary_role_id !== null && secondary_role_id === primary_role_id) {
    secondary_role_id = null;
  }

  const theme: ThemePreference =
    patch.theme === "dark" || patch.theme === "oled" || patch.theme === "light"
      ? patch.theme
      : current.theme;

  const sidebar_collapsed = toBit(patch.sidebar_collapsed, current.sidebar_collapsed);
  const live_font_scale =
    patch.live_font_scale !== undefined && !Number.isNaN(Number(patch.live_font_scale))
      ? clamp(Number(patch.live_font_scale), 0.8, 1.7)
      : current.live_font_scale;
  const live_chord_scale =
    patch.live_chord_scale !== undefined && !Number.isNaN(Number(patch.live_chord_scale))
      ? clamp(Number(patch.live_chord_scale), 0.7, 2.0)
      : current.live_chord_scale;
  const live_two_cols = toBit(patch.live_two_cols, current.live_two_cols);
  const live_hide_chords = toBit(patch.live_hide_chords, current.live_hide_chords);
  const live_nashville = toBit(patch.live_nashville, current.live_nashville);
  const live_capo =
    patch.live_capo !== undefined && !Number.isNaN(Number(patch.live_capo))
      ? Math.max(0, Math.min(9, Math.round(Number(patch.live_capo))))
      : current.live_capo;

  db.transaction(() => {
    db.prepare(`
      INSERT INTO user_preferences (
        user_id, primary_role_id, secondary_role_id, theme, sidebar_collapsed,
        live_font_scale, live_chord_scale, live_two_cols, live_hide_chords,
        live_nashville, live_capo, updated_at
      ) VALUES (
        $userId, $primaryRoleId, $secondaryRoleId, $theme, $sidebarCollapsed,
        $fontScale, $chordScale, $twoCols, $hideChords,
        $nashville, $capo, datetime('now')
      )
      ON CONFLICT(user_id) DO UPDATE SET
        primary_role_id = excluded.primary_role_id,
        secondary_role_id = excluded.secondary_role_id,
        theme = excluded.theme,
        sidebar_collapsed = excluded.sidebar_collapsed,
        live_font_scale = excluded.live_font_scale,
        live_chord_scale = excluded.live_chord_scale,
        live_two_cols = excluded.live_two_cols,
        live_hide_chords = excluded.live_hide_chords,
        live_nashville = excluded.live_nashville,
        live_capo = excluded.live_capo,
        updated_at = datetime('now')
    `).run({
      $userId: userId,
      $primaryRoleId: primary_role_id,
      $secondaryRoleId: secondary_role_id,
      $theme: theme,
      $sidebarCollapsed: sidebar_collapsed,
      $fontScale: live_font_scale,
      $chordScale: live_chord_scale,
      $twoCols: live_two_cols,
      $hideChords: live_hide_chords,
      $nashville: live_nashville,
      $capo: live_capo
    });

    // Keep global user_roles in sync with chosen primary & secondary instruments:
    // Remove replaced instrumental roles if they are no longer primary or secondary
    const INSTRUMENT_ROLE_NAMES = new Set(["Guitar", "Lead Guitar", "Bassist", "Keyboardist", "Drummer"]);
    const staleRoleIds: number[] = [];
    if (
      patch.primary_role_id !== undefined &&
      current.primary_role_id !== null &&
      current.primary_role_id !== primary_role_id &&
      current.primary_role_id !== secondary_role_id
    ) {
      staleRoleIds.push(current.primary_role_id);
    }
    if (
      patch.secondary_role_id !== undefined &&
      current.secondary_role_id !== null &&
      current.secondary_role_id !== primary_role_id &&
      current.secondary_role_id !== secondary_role_id
    ) {
      staleRoleIds.push(current.secondary_role_id);
    }
    for (const oldId of staleRoleIds) {
      const oldRole = db.query("SELECT name FROM roles WHERE id = ?").get(oldId) as { name: string } | null;
      if (oldRole && INSTRUMENT_ROLE_NAMES.has(oldRole.name)) {
        db.prepare("DELETE FROM user_roles WHERE user_id = ? AND role_id = ?").run(userId, oldId);
      }
    }

    if (primary_role_id !== null) {
      db.prepare("INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)").run(
        userId,
        primary_role_id
      );
    }
    if (secondary_role_id !== null) {
      db.prepare("INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)").run(
        userId,
        secondary_role_id
      );
    }

    // Sync primary instrument to band_members for non-Voice-Leader band roles
    // (preserves Voice Leader permissions while updating the musician's band instrument)
    if (patch.primary_role_id !== undefined && primary_role_id !== null) {
      const targetRole = db
        .query("SELECT id, name FROM roles WHERE id = ?")
        .get(primary_role_id) as { id: number; name: string } | null;

      const NON_BAND_ROLES = new Set(["Sound Leader", "Multimedia Support"]);
      if (targetRole && !NON_BAND_ROLES.has(targetRole.name) && targetRole.name !== "Voice Leader") {
        const existingBandRows = db
          .query(`
            SELECT bm.band_id, bm.role_id, r.name AS role_name
            FROM band_members bm
            JOIN roles r ON r.id = bm.role_id
            WHERE bm.user_id = ? AND r.name != 'Voice Leader'
          `)
          .all(userId) as { band_id: number; role_id: number; role_name: string }[];

        for (const row of existingBandRows) {
          if (row.role_id !== primary_role_id) {
            db.prepare("DELETE FROM band_members WHERE band_id = ? AND user_id = ? AND role_id = ?").run(
              row.band_id,
              userId,
              row.role_id
            );
            db.prepare("INSERT OR IGNORE INTO band_members (band_id, user_id, role_id) VALUES (?, ?, ?)").run(
              row.band_id,
              userId,
              primary_role_id
            );
          }
        }
      }
    }
  })();

  return getUserPreferences(userId);
}
