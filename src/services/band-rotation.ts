import db from "../db/connection.ts";
import { getBandsInRotation } from "../models/band.ts";
import { getActiveBandSchedules, type BandSchedule } from "../models/band-schedule.ts";

export interface ServiceSlot {
  id: number;
  service_date: string;
  service_time: string;
  recurring_schedule_id: number | null;
}

export interface BandSelectionResult {
  bandId: number;
  source: "pinned" | "rotation_pool" | "global_rotation";
  conflictingMembers: string[];
}

export function getSlotDateMeta(serviceDate: string): {
  dayOfWeek: number;
  weekOfMonth: number;
  isLastWeekdayOfMonth: boolean;
} {
  const [y, m, d] = serviceDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = date.getUTCDay();
  const weekOfMonth = Math.floor((d - 1) / 7) + 1;

  const nextWeek = new Date(Date.UTC(y, m - 1, d + 7));
  const isLastWeekdayOfMonth = nextWeek.getUTCMonth() !== date.getUTCMonth();

  return { dayOfWeek, weekOfMonth, isLastWeekdayOfMonth };
}

export function doesBandScheduleMatchSlot(
  rule: Pick<BandSchedule, "day_of_week" | "week_of_month" | "recurring_schedule_id">,
  slot: Pick<ServiceSlot, "service_date" | "recurring_schedule_id">
): boolean {
  if (rule.recurring_schedule_id === null && rule.day_of_week === null) {
    return false;
  }

  if (rule.recurring_schedule_id !== null) {
    if (slot.recurring_schedule_id !== rule.recurring_schedule_id) {
      return false;
    }
  }

  if (rule.day_of_week !== null) {
    const meta = getSlotDateMeta(slot.service_date);
    if (meta.dayOfWeek !== rule.day_of_week) {
      return false;
    }

    if (rule.week_of_month !== null) {
      if (rule.week_of_month === -1) {
        if (!meta.isLastWeekdayOfMonth) return false;
      } else if (meta.weekOfMonth !== rule.week_of_month) {
        return false;
      }
    }
  }

  return true;
}

function getScheduledUserMapForDate(serviceDate: string, excludeServiceId: number): Map<number, string> {
  const rows = db.query(`
    SELECT DISTINCT u.id as user_id, u.display_name
    FROM services s
    JOIN band_members bm ON s.band_id = bm.band_id
    JOIN users u ON bm.user_id = u.id
    WHERE s.service_date = ?
      AND s.id != ?
      AND s.status != 'cancelled'
      AND s.band_id IS NOT NULL
  `).all(serviceDate, excludeServiceId) as { user_id: number; display_name: string }[];

  const map = new Map<number, string>();
  for (const r of rows) {
    map.set(r.user_id, r.display_name);
  }
  return map;
}

function getBandMemberIds(bandId: number): number[] {
  const rows = db.query(`
    SELECT DISTINCT user_id FROM band_members WHERE band_id = ?
  `).all(bandId) as { user_id: number }[];
  return rows.map((r) => r.user_id);
}

function getPreviousAssignedBandId(slot: ServiceSlot): number | null {
  const row = db.query(`
    SELECT band_id
    FROM services
    WHERE band_id IS NOT NULL
      AND status != 'cancelled'
      AND (
        service_date < ?
        OR (service_date = ? AND service_time < ?)
        OR (service_date = ? AND service_time = ? AND id < ?)
      )
    ORDER BY service_date DESC, service_time DESC, id DESC
    LIMIT 1
  `).get(
    slot.service_date,
    slot.service_date,
    slot.service_time,
    slot.service_date,
    slot.service_time,
    slot.id
  ) as { band_id: number } | null;

  return row ? row.band_id : null;
}

/**
 * Selects the best band for a service slot using the Hybrid model:
 *  1. Matching active 'pinned' band_schedules rules
 *  2. Matching active 'rotation_pool' band_schedules rules
 *  3. Global fallback: all bands with in_rotation = 1
 *
 * Within the candidate pool, prefers bands with zero same-day shared-musician
 * conflicts, avoids back-to-back repeats when multiple candidates exist, then
 * sorts by fair rotation (fewest non-override assignments, oldest last
 * assignment, lowest band ID).
 */
export function selectBandForServiceSlot(slot: ServiceSlot): BandSelectionResult | null {
  const activeRules = getActiveBandSchedules();
  const matchingRules = activeRules.filter((r) => doesBandScheduleMatchSlot(r, slot));

  const pinnedBandIds = Array.from(
    new Set(matchingRules.filter((r) => r.rule_type === "pinned").map((r) => r.band_id))
  );
  const poolBandIds = Array.from(
    new Set(matchingRules.filter((r) => r.rule_type === "rotation_pool").map((r) => r.band_id))
  );

  let candidateIds: number[] = [];
  let source: BandSelectionResult["source"] = "global_rotation";

  if (pinnedBandIds.length > 0) {
    candidateIds = pinnedBandIds;
    source = "pinned";
  } else if (poolBandIds.length > 0) {
    candidateIds = poolBandIds;
    source = "rotation_pool";
  } else {
    candidateIds = getBandsInRotation().map((b) => b.id);
    source = "global_rotation";
  }

  if (candidateIds.length === 0) {
    return null;
  }

  const busyUsers = getScheduledUserMapForDate(slot.service_date, slot.id);
  const previousBandId = candidateIds.length > 1 ? getPreviousAssignedBandId(slot) : null;

  const scored = candidateIds.map((bandId) => {
    const memberIds = getBandMemberIds(bandId);
    const conflictingMembers: string[] = [];
    for (const uid of memberIds) {
      const name = busyUsers.get(uid);
      if (name) conflictingMembers.push(name);
    }

    const stats = db.query(`
      SELECT COUNT(*) as cnt, COALESCE(MAX(id), 0) as last_log_id
      FROM band_rotation_log
      WHERE band_id = ? AND was_override = 0
    `).get(bandId) as { cnt: number; last_log_id: number };

    return {
      bandId,
      conflictingMembers,
      conflictCount: conflictingMembers.length,
      isBackToBack: previousBandId !== null && bandId === previousBandId ? 1 : 0,
      count: stats.cnt,
      lastLogId: stats.last_log_id
    };
  });

  scored.sort((a, b) => {
    // 1. Prefer conflict-free bands (0 conflicts vs >0), then fewer conflicts
    if (a.conflictCount !== b.conflictCount) {
      return a.conflictCount - b.conflictCount;
    }
    // 2. Avoid scheduling the exact same band back-to-back when other candidates exist
    if (a.isBackToBack !== b.isBackToBack) {
      return a.isBackToBack - b.isBackToBack;
    }
    // 3. Fewer non-override assignments first
    if (a.count !== b.count) {
      return a.count - b.count;
    }
    // 4. Least recently assigned first
    if (a.lastLogId !== b.lastLogId) {
      return a.lastLogId - b.lastLogId;
    }
    // 5. Deterministic fallback
    return a.bandId - b.bandId;
  });

  const winner = scored[0];
  return {
    bandId: winner.bandId,
    source,
    conflictingMembers: winner.conflictingMembers
  };
}

/**
 * Chronologically fills all open (unassigned, scheduled) service slots using
 * the Hybrid band scheduling engine.
 */
export function autoAssignBandsToUnassignedServices(): {
  assignedCount: number;
  conflictCount: number;
} {
  return db.transaction(() => {
    const openSlots = db.query(`
      SELECT id, service_date, service_time, recurring_schedule_id
      FROM services
      WHERE band_id IS NULL AND status = 'scheduled'
      ORDER BY service_date ASC, service_time ASC, id ASC
    `).all() as ServiceSlot[];

    let assignedCount = 0;
    let conflictCount = 0;

    for (const slot of openSlots) {
      const selection = selectBandForServiceSlot(slot);
      if (!selection) continue;

      db.prepare(`
        UPDATE services
        SET band_id = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(selection.bandId, slot.id);

      db.prepare(`
        INSERT INTO band_rotation_log (band_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(selection.bandId, slot.id);

      assignedCount += 1;
      if (selection.conflictingMembers.length > 0) {
        conflictCount += 1;
      }
    }

    return { assignedCount, conflictCount };
  })();
}

/**
 * Reassigns a service's band as the new rotation anchor (not a one-time exception)
 * and re-rotates all following scheduled, non-overridden services chronologically.
 * Explicit future one-time exceptions (band_override = 1) are preserved untouched.
 */
export function reassignBandAndRescheduleFollowing(
  serviceId: number,
  newBandId: number
): {
  rescheduledCount: number;
  conflictCount: number;
} {
  return db.transaction(() => {
    const anchor = db.query(`
      SELECT id, service_date, service_time, recurring_schedule_id
      FROM services
      WHERE id = ?
    `).get(serviceId) as ServiceSlot | null;

    if (!anchor) {
      throw new Error("Service not found.");
    }

    // 1. Find all following scheduled services that are NOT explicit one-time exceptions
    const followingSlots = db.query(`
      SELECT id, service_date, service_time, recurring_schedule_id
      FROM services
      WHERE status = 'scheduled'
        AND band_override = 0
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
    ) as ServiceSlot[];

    // 2. Clear following non-overridden slots and their non-override rotation logs
    for (const slot of followingSlots) {
      db.prepare(`
        UPDATE services
        SET band_id = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(slot.id);

      db.prepare(`
        DELETE FROM band_rotation_log
        WHERE service_id = ? AND was_override = 0
      `).run(slot.id);
    }

    // 3. Set anchor service to newBandId as the new rotation baseline
    db.prepare(`
      UPDATE services
      SET band_id = ?,
          band_override = 0,
          original_band_id = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(newBandId, anchor.id);

    db.prepare(`
      DELETE FROM band_rotation_log
      WHERE service_id = ?
    `).run(anchor.id);

    db.prepare(`
      INSERT INTO band_rotation_log (band_id, service_id, was_override)
      VALUES (?, ?, 0)
    `).run(newBandId, anchor.id);

    // 4. Re-assign all following slots chronologically using the Hybrid engine
    let rescheduledCount = 0;
    let conflictCount = 0;

    for (const slot of followingSlots) {
      const selection = selectBandForServiceSlot(slot);
      if (!selection) continue;

      db.prepare(`
        UPDATE services
        SET band_id = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(selection.bandId, slot.id);

      db.prepare(`
        INSERT INTO band_rotation_log (band_id, service_id, was_override)
        VALUES (?, ?, 0)
      `).run(selection.bandId, slot.id);

      rescheduledCount += 1;
      if (selection.conflictingMembers.length > 0) {
        conflictCount += 1;
      }
    }

    return { rescheduledCount, conflictCount };
  })();
}

/**
 * Returns display names of any musicians in this service's band who are also
 * scheduled in another non-cancelled service on the exact same date.
 */
export function getSameDayMusicianConflicts(serviceId: number): string[] {
  const service = db.query(`
    SELECT id, service_date, band_id, status FROM services WHERE id = ?
  `).get(serviceId) as { id: number; service_date: string; band_id: number | null; status: string } | null;

  if (!service || !service.band_id || service.status === "cancelled") {
    return [];
  }

  const rows = db.query(`
    SELECT DISTINCT u.display_name
    FROM band_members bm_self
    JOIN band_members bm_other ON bm_self.user_id = bm_other.user_id
    JOIN services s_other ON s_other.band_id = bm_other.band_id
    JOIN users u ON bm_self.user_id = u.id
    WHERE bm_self.band_id = ?
      AND s_other.service_date = ?
      AND s_other.id != ?
      AND s_other.status != 'cancelled'
    ORDER BY u.display_name ASC
  `).all(service.band_id, service.service_date, service.id) as { display_name: string }[];

  return rows.map((r) => r.display_name);
}

/**
 * Batch lookup of same-day shared-musician conflicts keyed by service_id.
 */
export function getSameDayConflictsByServiceId(): Map<number, string[]> {
  const rows = db.query(`
    SELECT DISTINCT s1.id as service_id, u.display_name
    FROM services s1
    JOIN band_members bm1 ON s1.band_id = bm1.band_id
    JOIN band_members bm2 ON bm1.user_id = bm2.user_id
    JOIN services s2 ON s2.band_id = bm2.band_id
    JOIN users u ON bm1.user_id = u.id
    WHERE s1.id != s2.id
      AND s1.service_date = s2.service_date
      AND s1.status != 'cancelled'
      AND s2.status != 'cancelled'
    ORDER BY u.display_name ASC
  `).all() as { service_id: number; display_name: string }[];

  const map = new Map<number, string[]>();
  for (const row of rows) {
    const list = map.get(row.service_id) ?? [];
    list.push(row.display_name);
    map.set(row.service_id, list);
  }
  return map;
}
