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

// "22 December 2026 at 09:00 (Europe/Podgorica)". Invalid input is returned unchanged.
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
  return `${text} (${zone})`;
}
