import db from "../db/connection.ts";
import {
  getActiveRecurringSchedules,
  getRecurringScheduleById,
  type RecurrenceFrequency,
  type RecurringSchedule
} from "../models/recurring-schedule.ts";
import { scheduleServiceWithRotation } from "./rotation.ts";

export const DAY_NAMES = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado"
] as const;

export const WEEK_LABELS: Record<number, string> = {
  1: "1er",
  2: "2do",
  3: "3er",
  4: "4to",
  [-1]: "Último"
};

export function formatRecurrenceRule(
  rule: Pick<RecurringSchedule, "frequency" | "day_of_week" | "week_of_month" | "service_time">
): string {
  const dayName = DAY_NAMES[rule.day_of_week] ?? "Domingo";
  if (rule.frequency === "weekly") {
    return `Cada ${dayName} a las ${rule.service_time}`;
  }
  const ordinal = rule.week_of_month !== null ? (WEEK_LABELS[rule.week_of_month] ?? `${rule.week_of_month}º`) : "1er";
  return `${ordinal} ${dayName} del mes a las ${rule.service_time}`;
}

function formatUTCDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseISODateUTC(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addMonthsUTC(dateStr: string, months: number): string {
  const start = parseISODateUTC(dateStr);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, start.getUTCDate()));
  return formatUTCDate(end);
}

function getNthWeekdayOfMonthUTC(year: number, monthIndex: number, dayOfWeek: number, weekOfMonth: number): Date | null {
  if (weekOfMonth === -1) {
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0));
    const diff = (lastDay.getUTCDay() - dayOfWeek + 7) % 7;
    return new Date(Date.UTC(year, monthIndex, lastDay.getUTCDate() - diff));
  }

  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const offset = (dayOfWeek - firstDay.getUTCDay() + 7) % 7;
  const targetDay = 1 + offset + (weekOfMonth - 1) * 7;
  const candidate = new Date(Date.UTC(year, monthIndex, targetDay));

  if (candidate.getUTCMonth() !== monthIndex) {
    return null;
  }
  return candidate;
}

/**
 * Pure calendar-date generator (UTC-safe, no DST drift).
 * Generates all matching YYYY-MM-DD dates in [startDateStr, endDateStr] inclusive.
 */
export function generateOccurrenceDatesInRange(
  rule: {
    frequency: RecurrenceFrequency;
    day_of_week: number;
    week_of_month: number | null;
  },
  startDateStr: string,
  endDateStr: string
): string[] {
  const start = parseISODateUTC(startDateStr);
  const end = parseISODateUTC(endDateStr);
  if (end.getTime() < start.getTime()) return [];

  const dates: string[] = [];

  if (rule.frequency === "weekly") {
    const firstOffset = (rule.day_of_week - start.getUTCDay() + 7) % 7;
    const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + firstOffset));

    while (cursor.getTime() <= end.getTime()) {
      dates.push(formatUTCDate(cursor));
      cursor.setUTCDate(cursor.getUTCDate() + 7);
    }
    return dates;
  }

  // monthly_nth_weekday
  const weekOfMonth = rule.week_of_month ?? 1;
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  const endYear = end.getUTCFullYear();
  const endMonth = end.getUTCMonth();

  while (year < endYear || (year === endYear && month <= endMonth)) {
    const candidate = getNthWeekdayOfMonthUTC(year, month, rule.day_of_week, weekOfMonth);
    if (candidate && candidate.getTime() >= start.getTime() && candidate.getTime() <= end.getTime()) {
      dates.push(formatUTCDate(candidate));
    }

    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }

  return dates;
}

/**
 * Backwards-compatible wrapper accepting monthsAhead.
 */
export function generateOccurrenceDates(
  rule: {
    frequency: RecurrenceFrequency;
    day_of_week: number;
    week_of_month: number | null;
  },
  fromDateStr: string,
  monthsAhead: number = 3
): string[] {
  const endDateStr = addMonthsUTC(fromDateStr, monthsAhead);
  return generateOccurrenceDatesInRange(rule, fromDateStr, endDateStr);
}

function resolveRuleDateRange(rule: RecurringSchedule): { startDate: string; endDate: string } {
  const today = new Date().toISOString().split("T")[0];
  const startDate = rule.start_date || today;
  const endDate = rule.end_date || addMonthsUTC(startDate, 3);
  return { startDate, endDate };
}

/**
 * Materializes services for a single recurring schedule within its [start_date, end_date]
 * using the Sound Team rotation algorithm. Idempotent: skips already-generated dates.
 */
export function generateServicesForSchedule(scheduleId: number): number[] {
  const rule = getRecurringScheduleById(scheduleId);
  if (!rule) {
    throw new Error("Horario recurrente no encontrado.");
  }

  const { startDate, endDate } = resolveRuleDateRange(rule);
  const dates = generateOccurrenceDatesInRange(rule, startDate, endDate);
  const createdIds: number[] = [];

  for (const serviceDate of dates) {
    const existing = db.query(`
      SELECT id FROM services
      WHERE recurring_schedule_id = ? AND service_date = ? AND service_time = ?
      LIMIT 1
    `).get(rule.id, serviceDate, rule.service_time) as { id: number } | null;

    if (existing) {
      continue;
    }

    const serviceId = scheduleServiceWithRotation({
      title: rule.title,
      serviceDate,
      serviceTime: rule.service_time,
      recurringScheduleId: rule.id,
      notes: rule.notes ?? undefined
    });
    createdIds.push(serviceId);
  }

  return createdIds;
}

/**
 * Materializes services for all active recurring schedules within each rule's
 * [start_date, end_date], interleaved chronologically for fair Sound Team rotation.
 */
export function generateServicesForAllActiveSchedules(): number {
  const rules = getActiveRecurringSchedules();

  const pendingOccurrences: Array<{
    rule: RecurringSchedule;
    serviceDate: string;
  }> = [];

  for (const rule of rules) {
    const { startDate, endDate } = resolveRuleDateRange(rule);
    const dates = generateOccurrenceDatesInRange(rule, startDate, endDate);
    for (const serviceDate of dates) {
      pendingOccurrences.push({ rule, serviceDate });
    }
  }

  pendingOccurrences.sort((a, b) => {
    const keyA = `${a.serviceDate}T${a.rule.service_time}`;
    const keyB = `${b.serviceDate}T${b.rule.service_time}`;
    return keyA.localeCompare(keyB);
  });

  let createdCount = 0;
  for (const { rule, serviceDate } of pendingOccurrences) {
    const existing = db.query(`
      SELECT id FROM services
      WHERE recurring_schedule_id = ? AND service_date = ? AND service_time = ?
      LIMIT 1
    `).get(rule.id, serviceDate, rule.service_time) as { id: number } | null;

    if (existing) {
      continue;
    }

    scheduleServiceWithRotation({
      title: rule.title,
      serviceDate,
      serviceTime: rule.service_time,
      recurringScheduleId: rule.id,
      notes: rule.notes ?? undefined
    });
    createdCount += 1;
  }

  return createdCount;
}

/**
 * Updates title, start time, and notes on upcoming scheduled services
 * already generated by this recurring schedule (preserving setlists and band/sound assignments).
 */
export function syncUpcomingServicesForSchedule(scheduleId: number, fromDateStr?: string): number {
  const rule = getRecurringScheduleById(scheduleId);
  if (!rule) {
    throw new Error("Horario recurrente no encontrado.");
  }

  const startStr = fromDateStr || new Date().toISOString().split("T")[0];
  const result = db.prepare(`
    UPDATE services
    SET title = $title,
        service_time = $serviceTime,
        notes = $notes,
        updated_at = datetime('now')
    WHERE recurring_schedule_id = $scheduleId
      AND status = 'scheduled'
      AND service_date >= $startStr
  `).run({
    $title: rule.title,
    $serviceTime: rule.service_time,
    $notes: rule.notes,
    $scheduleId: rule.id,
    $startStr: startStr
  });

  return result.changes;
}
