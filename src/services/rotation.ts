import db from "../db/connection.ts";
import { getAllSoundTeams, type SoundTeam } from "../models/sound-team.ts";
import { createService } from "../models/service.ts";

export function getNextSoundTeam(previousSoundTeamId?: number | null): SoundTeam {
  const teams = getAllSoundTeams();
  if (teams.length === 0) {
    throw new Error("No sound teams available in the system.");
  }

  // Calculate the total non-override assignment counts and the last assignment log ID for each team.
  // We want:
  // 1. Avoid back-to-back repeats when multiple sound teams exist.
  // 2. Teams with the fewest non-override assignments.
  // 3. Tiebreaker: Team whose last non-override assignment is furthest in the past (lowest log ID).
  // 4. Final tiebreaker: Team with the lowest ID.
  const teamStats = teams.map((team) => {
    const stats = db.query(`
      SELECT COUNT(*) as cnt, COALESCE(MAX(id), 0) as last_log_id
      FROM rotation_log
      WHERE sound_team_id = ? AND was_override = 0
    `).get(team.id) as { cnt: number; last_log_id: number };

    return {
      team,
      isBackToBack:
        teams.length > 1 && previousSoundTeamId != null && team.id === previousSoundTeamId ? 1 : 0,
      count: stats.cnt,
      lastLogId: stats.last_log_id
    };
  });

  teamStats.sort((a, b) => {
    if (a.isBackToBack !== b.isBackToBack) {
      return a.isBackToBack - b.isBackToBack;
    }
    if (a.count !== b.count) {
      return a.count - b.count;
    }
    if (a.lastLogId !== b.lastLogId) {
      return a.lastLogId - b.lastLogId;
    }
    return a.team.id - b.team.id;
  });

  return teamStats[0].team;
}

export function scheduleServiceWithRotation(data: {
  title?: string;
  serviceDate: string;
  serviceTime?: string;
  bandId?: number | null;
  recurringScheduleId?: number;
  notes?: string;
}): number {
  return db.transaction(() => {
    // 1. Get next sound team in rotation
    const soundTeam = getNextSoundTeam();

    // 2. Create the service
    const serviceId = createService({
      title: data.title,
      serviceDate: data.serviceDate,
      serviceTime: data.serviceTime,
      bandId: data.bandId ?? undefined,
      soundTeamId: soundTeam.id,
      recurringScheduleId: data.recurringScheduleId,
      notes: data.notes
    });

    // 3. Log the Sound Team assignment in the rotation log (was_override = 0)
    db.prepare(`
      INSERT INTO rotation_log (sound_team_id, service_id, was_override)
      VALUES (?, ?, 0)
    `).run(soundTeam.id, serviceId);

    // 4. If a band was explicitly assigned on creation, log it in band_rotation_log
    if (data.bandId) {
      db.prepare(`
        INSERT INTO band_rotation_log (band_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(data.bandId, serviceId);
    }

    return serviceId;
  })();
}

/**
 * Reassigns a service's Sound Team as the new rotation baseline (not a one-time exception)
 * and re-rotates all following scheduled, non-overridden services chronologically.
 * Explicit future one-time exceptions (sound_team_override = 1) are preserved untouched.
 */
export function reassignSoundTeamAndRescheduleFollowing(
  serviceId: number,
  newSoundTeamId: number
): { rescheduledCount: number } {
  return db.transaction(() => {
    const anchor = db.query(`
      SELECT id, service_date, service_time
      FROM services
      WHERE id = ?
    `).get(serviceId) as { id: number; service_date: string; service_time: string } | null;

    if (!anchor) {
      throw new Error("Service not found.");
    }

    // 1. Find all following scheduled services that are NOT explicit one-time exceptions
    const followingSlots = db.query(`
      SELECT id, service_date, service_time
      FROM services
      WHERE status = 'scheduled'
        AND sound_team_override = 0
        AND (
          service_date > ?
          OR (service_date = ? AND service_time > ?)
          OR (service_date = ? AND service_time = ? AND id > ?)
        )
      ORDER BY service_date ASC, service_time ASC, id ASC
    `).all(
      anchor.service_date,
      anchor.service_date,
      anchor.service_time,
      anchor.service_date,
      anchor.service_time,
      anchor.id
    ) as { id: number; service_date: string; service_time: string }[];

    // 2. Clear following non-overridden slots and their non-override rotation logs
    for (const slot of followingSlots) {
      db.prepare(`
        UPDATE services
        SET sound_team_id = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(slot.id);

      db.prepare(`
        DELETE FROM rotation_log
        WHERE service_id = ? AND was_override = 0
      `).run(slot.id);
    }

    // 3. Set anchor service to newSoundTeamId as the new rotation baseline
    db.prepare(`
      UPDATE services
      SET sound_team_id = ?,
          sound_team_override = 0,
          original_sound_team_id = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(newSoundTeamId, anchor.id);

    db.prepare(`
      DELETE FROM rotation_log
      WHERE service_id = ?
    `).run(anchor.id);

    db.prepare(`
      INSERT INTO rotation_log (sound_team_id, service_id, was_override)
      VALUES (?, ?, 0)
    `).run(newSoundTeamId, anchor.id);

    // 4. Re-assign all following slots chronologically using fair rotation
    let previousSoundTeamId = newSoundTeamId;
    let rescheduledCount = 0;

    for (const slot of followingSlots) {
      const nextTeam = getNextSoundTeam(previousSoundTeamId);

      db.prepare(`
        UPDATE services
        SET sound_team_id = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(nextTeam.id, slot.id);

      db.prepare(`
        INSERT INTO rotation_log (sound_team_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(nextTeam.id, slot.id);

      previousSoundTeamId = nextTeam.id;
      rescheduledCount += 1;
    }

    return { rescheduledCount };
  })();
}
