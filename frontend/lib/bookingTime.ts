// Human-readable booking times for emails and messages.
// Booking slots are stored in UTC; owners and guests read them in the marina's local time.

export const DEFAULT_BOOKING_TIME_ZONE = "Europe/Podgorica";

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function bookingTimeZone(env: Record<string, string | undefined> = process.env): string {
  const configured = String(env.BOOKING_TZ || "").trim();
  return configured && isValidTimeZone(configured) ? configured : DEFAULT_BOOKING_TIME_ZONE;
}

function intlLocale(locale: string | null | undefined): string {
  const l = String(locale || "").trim().toLowerCase();
  if (l === "ru") return "ru-RU";
  if (l === "me") return "sr-Latn-ME";
  return "en-GB";
}

// "22 December 2026 at 09:00 (Montenegro time)". Invalid input is returned unchanged.
export function formatBookingDateTime(
  value: string | Date | null | undefined,
  locale: string | null | undefined,
  timeZone: string = DEFAULT_BOOKING_TIME_ZONE
): string {
  if (value === null || value === undefined || value === "") return "";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_BOOKING_TIME_ZONE;
  const text = new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  }).format(date);
  return `${text} (${zoneLabel(zone, locale)})`;
}

// Readers see "(время Черногории)" like the CMS e-mails, not the technical zone name.
const ZONE_LABELS: Record<string, Record<string, string>> = {
  "Europe/Podgorica": { ru: "время Черногории", me: "crnogorsko vrijeme", en: "Montenegro time" },
};

export function zoneLabel(zone: string, locale: string | null | undefined): string {
  const l = String(locale || "").trim().toLowerCase();
  const labels = ZONE_LABELS[zone];
  if (!labels) return zone;
  return labels[l === "ru" || l === "me" ? l : "en"];
}

function dayKey(date: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).format(date);
}

// "31 December 2026, 09:00–15:00 (Montenegro time)" for a one-day trip; both full dates otherwise.
export function formatBookingRange(
  start: string | Date | null | undefined,
  end: string | Date | null | undefined,
  locale: string | null | undefined,
  timeZone: string = DEFAULT_BOOKING_TIME_ZONE
): string {
  const s = start instanceof Date ? start : start ? new Date(start) : null;
  const e = end instanceof Date ? end : end ? new Date(end) : null;
  if (!s || !Number.isFinite(s.getTime())) return "";
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_BOOKING_TIME_ZONE;
  if (!e || !Number.isFinite(e.getTime())) return formatBookingDateTime(s, locale, zone);
  const loc = intlLocale(locale);
  const time = (d: Date) =>
    new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).format(d);
  if (dayKey(s, zone) === dayKey(e, zone)) {
    const day = new Intl.DateTimeFormat(loc, { day: "numeric", month: "long", year: "numeric", timeZone: zone }).format(s);
    return `${day}, ${time(s)}–${time(e)} (${zoneLabel(zone, locale)})`;
  }
  const full = (d: Date) =>
    new Intl.DateTimeFormat(loc, {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: zone,
    }).format(d);
  return `${full(s)} – ${full(e)} (${zoneLabel(zone, locale)})`;
}
