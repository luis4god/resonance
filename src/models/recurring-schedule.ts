import db from "../db/connection.ts";

export type RecurrenceFrequency = "weekly" | "monthly_nth_weekday";

export interface RecurringSchedule {
  id: number;
  title: string;
  frequency: RecurrenceFrequency;
  day_of_week: number; // 0 = Sunday .. 6 = Saturday
  week_of_month: number | null; // 1, 2, 3, 4, or -1 (last) for monthly_nth_weekday
  service_time: string; // Start hour HH:MM
  start_date: string | null; // YYYY-MM-DD
  end_date: string | null; // YYYY-MM-DD
  notes: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function getAllRecurringSchedules(): RecurringSchedule[] {
  return db.query(`
    SELECT id, title, frequency, day_of_week, week_of_month, service_time, start_date, end_date, notes, is_active, created_at, updated_at
    FROM recurring_schedules
    ORDER BY is_active DESC, day_of_week ASC, service_time ASC
  `).all() as RecurringSchedule[];
}

export function getActiveRecurringSchedules(): RecurringSchedule[] {
  return db.query(`
    SELECT id, title, frequency, day_of_week, week_of_month, service_time, start_date, end_date, notes, is_active, created_at, updated_at
    FROM recurring_schedules
    WHERE is_active = 1
    ORDER BY day_of_week ASC, service_time ASC
  `).all() as RecurringSchedule[];
}

export function getRecurringScheduleById(id: number): RecurringSchedule | null {
  return db.query(`
    SELECT id, title, frequency, day_of_week, week_of_month, service_time, start_date, end_date, notes, is_active, created_at, updated_at
    FROM recurring_schedules
    WHERE id = ?
  `).get(id) as RecurringSchedule | null;
}

export function createRecurringSchedule(data: {
  title: string;
  frequency: RecurrenceFrequency;
  dayOfWeek: number;
  weekOfMonth?: number | null;
  serviceTime: string;
  startDate: string;
  endDate: string;
  notes?: string;
}): number {
  const weekOfMonth =
    data.frequency === "monthly_nth_weekday" ? (data.weekOfMonth ?? 1) : null;

  const result = db.prepare(`
    INSERT INTO recurring_schedules (
      title, frequency, day_of_week, week_of_month, service_time, start_date, end_date, notes
    )
    VALUES ($title, $frequency, $dayOfWeek, $weekOfMonth, $serviceTime, $startDate, $endDate, $notes)
  `).run({
    $title: data.title,
    $frequency: data.frequency,
    $dayOfWeek: data.dayOfWeek,
    $weekOfMonth: weekOfMonth,
    $serviceTime: data.serviceTime || "18:00",
    $startDate: data.startDate,
    $endDate: data.endDate,
    $notes: data.notes || null
  });

  return Number(result.lastInsertRowid);
}

export function setRecurringScheduleActive(id: number, isActive: boolean): void {
  db.prepare(`
    UPDATE recurring_schedules
    SET is_active = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(isActive ? 1 : 0, id);
}

export function updateRecurringSchedule(
  id: number,
  data: {
    title: string;
    frequency: RecurrenceFrequency;
    dayOfWeek: number;
    weekOfMonth?: number | null;
    serviceTime: string;
    startDate: string;
    endDate: string;
    notes?: string;
  }
): void {
  const weekOfMonth =
    data.frequency === "monthly_nth_weekday" ? (data.weekOfMonth ?? 1) : null;

  db.prepare(`
    UPDATE recurring_schedules
    SET title = $title,
        frequency = $frequency,
        day_of_week = $dayOfWeek,
        week_of_month = $weekOfMonth,
        service_time = $serviceTime,
        start_date = $startDate,
        end_date = $endDate,
        notes = $notes,
        updated_at = datetime('now')
    WHERE id = $id
  `).run({
    $id: id,
    $title: data.title,
    $frequency: data.frequency,
    $dayOfWeek: data.dayOfWeek,
    $weekOfMonth: weekOfMonth,
    $serviceTime: data.serviceTime || "18:00",
    $startDate: data.startDate,
    $endDate: data.endDate,
    $notes: data.notes || null
  });
}

export function deleteRecurringSchedule(id: number): void {
  db.prepare("DELETE FROM recurring_schedules WHERE id = ?").run(id);
}
