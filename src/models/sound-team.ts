import db from "../db/connection.ts";

export interface SoundTeam {
  id: number;
  name: string;
  created_at: string;
}

export interface SoundTeamMember {
  user_id: number;
  username: string;
  display_name: string;
  role_id: number;
  role_name: string;
}

export function getAllSoundTeams(): SoundTeam[] {
  return db.query("SELECT id, name, created_at FROM sound_teams ORDER BY name ASC").all() as SoundTeam[];
}

export function getSoundTeamById(id: number): SoundTeam | null {
  return db.query("SELECT id, name, created_at FROM sound_teams WHERE id = ?").get(id) as SoundTeam | null;
}

export function createSoundTeam(name: string): number {
  const result = db.prepare("INSERT INTO sound_teams (name) VALUES (?)").run(name);
  return result.lastInsertRowid as number;
}

export function deleteSoundTeam(id: number): void {
  db.prepare("DELETE FROM sound_teams WHERE id = ?").run(id);
}

export function getSoundTeamMembers(soundTeamId: number): SoundTeamMember[] {
  return db.query(`
    SELECT stm.user_id, u.username, u.display_name, stm.role_id, r.name as role_name
    FROM sound_team_members stm
    JOIN users u ON stm.user_id = u.id
    JOIN roles r ON stm.role_id = r.id
    WHERE stm.sound_team_id = ?
    ORDER BY r.name, u.display_name
  `).all(soundTeamId) as SoundTeamMember[];
}

export function addMemberToSoundTeam(soundTeamId: number, userId: number, roleName: string): void {
  const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
  if (!role) throw new Error(`Role ${roleName} does not exist.`);

  db.prepare(`
    INSERT OR REPLACE INTO sound_team_members (sound_team_id, user_id, role_id)
    VALUES (?, ?, ?)
  `).run(soundTeamId, userId, role.id);
}

export function removeMemberFromSoundTeam(soundTeamId: number, userId: number, roleName?: string): void {
  if (roleName) {
    const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
    if (!role) return;
    db.prepare(`
      DELETE FROM sound_team_members
      WHERE sound_team_id = ? AND user_id = ? AND role_id = ?
    `).run(soundTeamId, userId, role.id);
  } else {
    db.prepare(`
      DELETE FROM sound_team_members
      WHERE sound_team_id = ? AND user_id = ?
    `).run(soundTeamId, userId);
  }
}
