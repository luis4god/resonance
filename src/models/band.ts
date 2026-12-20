import db from "../db/connection.ts";
import type { User } from "./user.ts";

export interface Band {
  id: number;
  name: string;
  in_rotation: number;
  created_at: string;
}

export interface BandMember {
  user_id: number;
  username: string;
  display_name: string;
  role_id: number;
  role_name: string;
}

export function getAllBands(): Band[] {
  return db.query("SELECT id, name, in_rotation, created_at FROM bands ORDER BY name ASC").all() as Band[];
}

export function getBandsInRotation(): Band[] {
  return db.query("SELECT id, name, in_rotation, created_at FROM bands WHERE in_rotation = 1 ORDER BY id ASC").all() as Band[];
}

export function getBandById(id: number): Band | null {
  return db.query("SELECT id, name, in_rotation, created_at FROM bands WHERE id = ?").get(id) as Band | null;
}

export function createBand(name: string, inRotation: boolean = true): number {
  const result = db.prepare("INSERT INTO bands (name, in_rotation) VALUES (?, ?)").run(name, inRotation ? 1 : 0);
  return result.lastInsertRowid as number;
}

export function setBandInRotation(id: number, inRotation: boolean): void {
  db.prepare("UPDATE bands SET in_rotation = ? WHERE id = ?").run(inRotation ? 1 : 0, id);
}

export function deleteBand(id: number): void {
  db.prepare("DELETE FROM bands WHERE id = ?").run(id);
}

export function getBandMembers(bandId: number): BandMember[] {
  return db.query(`
    SELECT bm.user_id, u.username, u.display_name, bm.role_id, r.name as role_name
    FROM band_members bm
    JOIN users u ON bm.user_id = u.id
    JOIN roles r ON bm.role_id = r.id
    WHERE bm.band_id = ?
    ORDER BY r.name, u.display_name
  `).all(bandId) as BandMember[];
}

export function addMemberToBand(bandId: number, userId: number, roleName: string): void {
  const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
  if (!role) throw new Error(`Role ${roleName} does not exist.`);

  db.prepare(`
    INSERT OR REPLACE INTO band_members (band_id, user_id, role_id)
    VALUES (?, ?, ?)
  `).run(bandId, userId, role.id);
}

export function updateMemberRoleInBand(
  bandId: number,
  userId: number,
  oldRoleName: string,
  newRoleName: string
): void {
  const oldRole = db.query("SELECT id FROM roles WHERE name = ?").get(oldRoleName) as { id: number } | null;
  const newRole = db.query("SELECT id FROM roles WHERE name = ?").get(newRoleName) as { id: number } | null;
  if (!newRole) throw new Error(`El rol ${newRoleName} no existe.`);

  db.transaction(() => {
    if (oldRole) {
      db.prepare(`
        DELETE FROM band_members
        WHERE band_id = ? AND user_id = ? AND role_id = ?
      `).run(bandId, userId, oldRole.id);
    }
    db.prepare(`
      INSERT OR IGNORE INTO band_members (band_id, user_id, role_id)
      VALUES (?, ?, ?)
    `).run(bandId, userId, newRole.id);
  })();
}

export function removeMemberFromBand(bandId: number, userId: number, roleName?: string): void {
  if (roleName) {
    const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
    if (!role) return;
    db.prepare(`
      DELETE FROM band_members
      WHERE band_id = ? AND user_id = ? AND role_id = ?
    `).run(bandId, userId, role.id);
  } else {
    db.prepare(`
      DELETE FROM band_members
      WHERE band_id = ? AND user_id = ?
    `).run(bandId, userId);
  }
}

export function getVoiceLeaderOfBand(bandId: number): User | null {
  // Find a band member with role "Voice Leader"
  return db.query(`
    SELECT u.id, u.username, u.display_name, u.email, u.system_role, u.created_at, u.updated_at
    FROM band_members bm
    JOIN users u ON bm.user_id = u.id
    JOIN roles r ON bm.role_id = r.id
    WHERE bm.band_id = ? AND r.name = 'Voice Leader'
    LIMIT 1
  `).get(bandId) as User | null;
}
