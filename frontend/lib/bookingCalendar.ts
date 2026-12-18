// Month calendar for booking: pure date arithmetic on "YYYY-MM-DD" / "YYYY-MM" strings.
// Dates here are the boat's local calendar dates; no time zone conversion happens in this file.

const ISO_DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const ISO_MONTH = /^([0-9]{4})-([0-9]{2})$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

export function isIsoMonth(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_MONTH.exec(value);
  return Boolean(m && Number(m[2]) >= 1 && Number(m[2]) <= 12);
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// The part of a month that can be booked: [today, maxDate] ∩ month. Null when nothing is left.
export function bookableMonthRange(
  month: string,
  today: string,
  maxDate: string
): { from: string; to: string } | null {
  const first = `${month}-01`;
  const last = lastDayOfMonth(month);
  const from = first > today ? first : today;
  const to = last < maxDate ? last : maxDate;
  return from <= to ? { from, to } : null;
}

export type CalendarCell = { date: string; day: number } | null;

// Weeks of a month, Monday first; null cells pad the first and last week.
export function monthGrid(month: string): CalendarCell[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: CalendarCell[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ date: `${month}-${String(day).padStart(2, "0")}`, day });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

function intlLocale(lang: string): string {
  if (lang === "ru") return "ru-RU";
  if (lang === "me") return "sr-Latn-ME";
  return "en-GB";
}

export function monthLabel(month: string, lang: string): string {
  const [y, m] = month.split("-").map(Number);
  const text = new Intl.DateTimeFormat(intlLocale(lang), { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1))
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Monday-first short weekday names.
export function weekdayLabels(lang: string): string[] {
  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { weekday: "short", timeZone: "UTC" });
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i))));
}
