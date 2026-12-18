import db from "../db/connection.ts";

export interface Service {
  id: number;
  title: string;
  service_date: string;
  service_time: string;
  band_id: number | null;
  sound_team_id: number | null;
  band_override: number;
  sound_team_override: number;
  original_band_id: number | null;
  original_sound_team_id: number | null;
  recurring_schedule_id: number | null;
  status: "scheduled" | "live" | "completed" | "cancelled";
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ServiceWithDetails extends Service {
  band_name: string | null;
  sound_team_name: string | null;
  original_band_name: string | null;
  original_sound_team_name: string | null;
}

export function getAllServices(): ServiceWithDetails[] {
  return db.query(`
    SELECT s.*, 
           b.name as band_name, 
           st.name as sound_team_name,
           ob.name as original_band_name,
           ost.name as original_sound_team_name
    FROM services s
    LEFT JOIN bands b ON s.band_id = b.id
    LEFT JOIN sound_teams st ON s.sound_team_id = st.id
    LEFT JOIN bands ob ON s.original_band_id = ob.id
    LEFT JOIN sound_teams ost ON s.original_sound_team_id = ost.id
    ORDER BY s.service_date DESC, s.service_time DESC
  `).all() as ServiceWithDetails[];
}

export function getUpcomingServices(): ServiceWithDetails[] {
  const today = new Date().toISOString().split("T")[0];
  return db.query(`
    SELECT s.*, 
           b.name as band_name, 
           st.name as sound_team_name,
           ob.name as original_band_name,
           ost.name as original_sound_team_name
    FROM services s
    LEFT JOIN bands b ON s.band_id = b.id
    LEFT JOIN sound_teams st ON s.sound_team_id = st.id
    LEFT JOIN bands ob ON s.original_band_id = ob.id
    LEFT JOIN sound_teams ost ON s.original_sound_team_id = ost.id
    WHERE s.service_date >= ? OR s.status = 'live'
    ORDER BY s.service_date ASC, s.service_time ASC
  `).all(today) as ServiceWithDetails[];
}

export function getServiceById(id: number): Service | null {
  return db.query("SELECT * FROM services WHERE id = ?").get(id) as Service | null;
}

export function getServiceWithDetailsById(id: number): ServiceWithDetails | null {
  return db.query(`
    SELECT s.*, 
           b.name as band_name, 
           st.name as sound_team_name,
           ob.name as original_band_name,
           ost.name as original_sound_team_name
    FROM services s
    LEFT JOIN bands b ON s.band_id = b.id
    LEFT JOIN sound_teams st ON s.sound_team_id = st.id
    LEFT JOIN bands ob ON s.original_band_id = ob.id
    LEFT JOIN sound_teams ost ON s.original_sound_team_id = ost.id
    WHERE s.id = ?
  `).get(id) as ServiceWithDetails | null;
}

export function createService(data: {
  title?: string;
  serviceDate: string;
  serviceTime?: string;
  bandId?: number;
  soundTeamId?: number;
  recurringScheduleId?: number;
  notes?: string;
}): number {
  const result = db.prepare(`
    INSERT INTO services (title, service_date, service_time, band_id, sound_team_id, recurring_schedule_id, notes)
    VALUES ($title, $serviceDate, $serviceTime, $bandId, $soundTeamId, $recurringScheduleId, $notes)
  `).run({
    $title: data.title || "Sunday Service",
    $serviceDate: data.serviceDate,
    $serviceTime: data.serviceTime || "09:00",
    $bandId: data.bandId || null,
    $soundTeamId: data.soundTeamId || null,
    $recurringScheduleId: data.recurringScheduleId || null,
    $notes: data.notes || null
  });
  return result.lastInsertRowid as number;
}

export function updateServiceStatus(id: number, status: "scheduled" | "live" | "completed" | "cancelled"): void {
  db.prepare(`
    UPDATE services
    SET status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(status, id);
}

export function deleteService(id: number): void {
  db.prepare("DELETE FROM services WHERE id = ?").run(id);
}

// Manual Swaps & Overrides (also handles initial assignment when band_id is NULL)
export function overrideBand(serviceId: number, newBandId: number): void {
  const service = getServiceById(serviceId);
  if (!service) throw new Error("Service not found.");

  // If no band was assigned yet, treat this as initial assignment rather than a manual swap
  if (service.band_id === null && service.band_override === 0) {
    db.transaction(() => {
      db.prepare(`
        UPDATE services
        SET band_id = $newBandId,
            updated_at = datetime('now')
        WHERE id = $serviceId
      `).run({
        $newBandId: newBandId,
        $serviceId: serviceId
      });

      db.prepare(`
        INSERT INTO band_rotation_log (band_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(newBandId, serviceId);
    })();
    return;
  }

  // If not already overridden, store current band_id as original_band_id
  const originalBandId = service.band_override ? service.original_band_id : service.band_id;

  db.transaction(() => {
    db.prepare(`
      UPDATE services
      SET band_id = $newBandId,
          band_override = 1,
          original_band_id = $originalBandId,
          updated_at = datetime('now')
      WHERE id = $serviceId
    `).run({
      $newBandId: newBandId,
      $originalBandId: originalBandId,
      $serviceId: serviceId
    });

    db.prepare(`
      UPDATE band_rotation_log
      SET was_override = 1
      WHERE service_id = ?
    `).run(serviceId);

    db.prepare(`
      INSERT INTO band_rotation_log (band_id, service_id, was_override)
      VALUES (?, ?, 1)
    `).run(newBandId, serviceId);
  })();
}

export function revertBandOverride(serviceId: number): void {
  const service = getServiceById(serviceId);
  if (!service) throw new Error("Service not found.");
  if (!service.band_override) return; // No override to revert

  const originalBandId = service.original_band_id;

  db.transaction(() => {
    db.prepare(`
      UPDATE services
      SET band_id = original_band_id,
          band_override = 0,
          original_band_id = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(serviceId);

    db.prepare(`
      DELETE FROM band_rotation_log
      WHERE service_id = ? AND was_override = 1
    `).run(serviceId);

    if (originalBandId) {
      db.prepare(`
        INSERT INTO band_rotation_log (band_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(originalBandId, serviceId);
    }
  })();
}

export function overrideSoundTeam(serviceId: number, newSoundTeamId: number): void {
  const service = getServiceById(serviceId);
  if (!service) throw new Error("Service not found.");

  // For sound teams, manual override should also mark rotation_log as was_override = 1
  const originalSoundTeamId = service.sound_team_override ? service.original_sound_team_id : service.sound_team_id;

  db.transaction(() => {
    // 1. Update the service override state
    db.prepare(`
      UPDATE services
      SET sound_team_id = $newSoundTeamId,
          sound_team_override = 1,
          original_sound_team_id = $originalSoundTeamId,
          updated_at = datetime('now')
      WHERE id = $serviceId
    `).run({
      $newSoundTeamId: newSoundTeamId,
      $originalSoundTeamId: originalSoundTeamId,
      $serviceId: serviceId
    });

    // 2. Update rotation_log for this service to mark it as override
    db.prepare(`
      UPDATE rotation_log
      SET was_override = 1
      WHERE service_id = ?
    `).run(serviceId);

    // 3. Add a log entry for the new overridden team (marked as override as well)
    // Wait, let's see if we should have a rotation_log entry for the swap.
    // Yes! But it should be marked was_override = 1 so it doesn't affect future rotation fairness.
    db.prepare(`
      INSERT INTO rotation_log (sound_team_id, service_id, was_override)
      VALUES (?, ?, 1)
    `).run(newSoundTeamId, serviceId);
  })();
}

export function revertSoundTeamOverride(serviceId: number): void {
  const service = getServiceById(serviceId);
  if (!service) throw new Error("Service not found.");
  if (!service.sound_team_override) return; // No override to revert

  const originalTeamId = service.original_sound_team_id;

  db.transaction(() => {
    // 1. Revert service columns
    db.prepare(`
      UPDATE services
      SET sound_team_id = original_sound_team_id,
          sound_team_override = 0,
          original_sound_team_id = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(serviceId);

    // 2. Remove the override rotation_log records for this service
    db.prepare(`
      DELETE FROM rotation_log
      WHERE service_id = ? AND was_override = 1
    `).run(serviceId);

    // 3. Ensure the original assignment is in the rotation_log and marked as non-override (0)
    // (if it was originally a standard rotation assignment)
    if (originalTeamId) {
      db.prepare(`
        INSERT OR IGNORE INTO rotation_log (sound_team_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(originalTeamId, serviceId);
    }
  })();
}
