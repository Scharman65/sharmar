// ADR-0003 booking calendar window: how far ahead and from how soon a slot may be offered.
// The window values live in booking_lifecycle_settings and are read through the SQL function
// booking_calendar_settings(), the same source hold_booking() uses, so the offer and the hold agree.
import type { BookingMode, LifecycleSettings } from "../../booking-request/services/lifecycle";

type Knexish = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<any>;
};

export const MAX_AVAILABILITY_RANGE_DAYS = 62;

export type CalendarWindow = {
  horizonDays: number;
  dayStartLocal: string;
  dayEndLocal: string;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

export async function loadCalendarWindow(db: Knexish): Promise<CalendarWindow> {
  const row = rowsOf(
    await db.raw(
      `SELECT horizon_days, to_char(day_start_local, 'HH24:MI') AS day_start_local,
              to_char(day_end_local, 'HH24:MI') AS day_end_local
       FROM public.booking_calendar_settings()`
    )
  )[0];
  if (!row) throw new Error("booking_calendar_settings returned nothing");
  return {
    horizonDays: Number(row.horizon_days),
    dayStartLocal: String(row.day_start_local),
    dayEndLocal: String(row.day_end_local),
  };
}

export async function todayInTimeZone(db: Knexish, timeZone: string): Promise<string> {
  const row = rowsOf(await db.raw(`SELECT to_char((now() AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS today`, [timeZone]))[0];
  return String(row?.today ?? "");
}

const ISO_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function parseIsoDate(value: string): number | null {
  if (!ISO_DATE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  // Reject rolled-over dates such as 2026-02-31.
  return new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

export function addDaysIso(value: string, days: number): string {
  const ms = parseIsoDate(value);
  if (ms === null) throw new Error(`invalid date ${value}`);
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

export type RangeCheck =
  | { ok: true; from: string; to: string }
  | { ok: false; code: "invalid_range" | "range_too_long" };

// Validates the requested calendar range; the database still clamps it to [today, today + horizon].
export function checkAvailabilityRange(from: string, to: string): RangeCheck {
  const fromMs = parseIsoDate(from);
  const toMs = parseIsoDate(to);
  if (fromMs === null || toMs === null || toMs < fromMs) return { ok: false, code: "invalid_range" };
  const days = Math.round((toMs - fromMs) / 86_400_000) + 1;
  if (days > MAX_AVAILABILITY_RANGE_DAYS) return { ok: false, code: "range_too_long" };
  return { ok: true, from, to };
}

// Earliest start the guest can still complete: request mode needs time for the owner (ADR-0003 §5),
// instant mode needs the payment to land before the payment cutoff.
export function minimumLeadHours(mode: BookingMode, settings: LifecycleSettings): number {
  return mode === "request" ? settings.requestModeMinHoursBeforeStart : settings.paymentCutoffHoursBeforeStart;
}

export function startsAfterLeadTime<T extends { slot_start_utc: string }>(slots: readonly T[], now: Date, leadHours: number): T[] {
  const earliest = now.getTime() + Math.max(0, leadHours) * 3_600_000;
  return slots.filter((slot) => {
    const start = Date.parse(slot.slot_start_utc);
    return Number.isFinite(start) && start >= earliest;
  });
}
