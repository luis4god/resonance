import db from "../db/connection.ts";
import { DAY_NAMES, WEEK_LABELS } from "../services/recurrence.ts";

export type BandScheduleRuleType = "pinned" | "rotation_pool";

export interface BandSchedule {
  id: number;
  band_id: number;
  rule_type: BandScheduleRuleType;
  day_of_week: number | null; // 0=Sunday .. 6=Saturday
  week_of_month: number | null; // NULL=every week; 1..4 or -1 (last)
  recurring_schedule_id: number | null;
  is_active: number;
  created_at: string;
}

export interface BandScheduleWithDetails extends BandSchedule {
  band_name: string;
  recurring_title: string | null;
  recurring_time: string | null;
}

export function getAllBandSchedules(): BandScheduleWithDetails[] {
  return db.query(`
    SELECT bs.*,
           b.name as band_name,
           rs.title as recurring_title,
           rs.service_time as recurring_time
    FROM band_schedules bs
    JOIN bands b ON bs.band_id = b.id
    LEFT JOIN recurring_schedules rs ON bs.recurring_schedule_id = rs.id
    ORDER BY bs.is_active DESC, bs.rule_type ASC, b.name ASC
  `).all() as BandScheduleWithDetails[];
}

export function getActiveBandSchedules(): BandSchedule[] {
  return db.query(`
    SELECT *
    FROM band_schedules
    WHERE is_active = 1
    ORDER BY id ASC
  `).all() as BandSchedule[];
}

export function createBandSchedule(data: {
  bandId: number;
  ruleType: BandScheduleRuleType;
  dayOfWeek?: number | null;
  weekOfMonth?: number | null;
  recurringScheduleId?: number | null;
}): number {
  if (data.recurringScheduleId == null && data.dayOfWeek == null) {
    throw new Error("A band schedule rule must target either a recurring service or a day of week.");
  }

  const result = db.prepare(`
    INSERT INTO band_schedules (
      band_id, rule_type, day_of_week, week_of_month, recurring_schedule_id
    )
    VALUES ($bandId, $ruleType, $dayOfWeek, $weekOfMonth, $recurringScheduleId)
  `).run({
    $bandId: data.bandId,
    $ruleType: data.ruleType,
    $dayOfWeek: data.dayOfWeek ?? null,
    $weekOfMonth: data.weekOfMonth ?? null,
    $recurringScheduleId: data.recurringScheduleId ?? null
  });

  return Number(result.lastInsertRowid);
}

export function setBandScheduleActive(id: number, isActive: boolean): void {
  db.prepare("UPDATE band_schedules SET is_active = ? WHERE id = ?").run(isActive ? 1 : 0, id);
}

export function deleteBandSchedule(id: number): void {
  db.prepare("DELETE FROM band_schedules WHERE id = ?").run(id);
}

export function formatBandScheduleTarget(rule: BandScheduleWithDetails): string {
  if (rule.recurring_schedule_id && rule.recurring_title) {
    return `${rule.recurring_title}${rule.recurring_time ? ` (${rule.recurring_time})` : ""}`;
  }
  if (rule.day_of_week !== null) {
    const dayName = DAY_NAMES[rule.day_of_week] ?? "Domingo";
    if (rule.week_of_month !== null) {
      const ordinal = WEEK_LABELS[rule.week_of_month] ?? `${rule.week_of_month}º`;
      return `${ordinal} ${dayName} del mes`;
    }
    return `Cada ${dayName}`;
  }
  return "Cualquier espacio";
}
