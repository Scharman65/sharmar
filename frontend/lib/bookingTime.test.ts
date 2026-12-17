import assert from "node:assert/strict";
import test from "node:test";
import { bookingTimeZone, DEFAULT_BOOKING_TIME_ZONE, formatBookingDateTime } from "./bookingTime.ts";

test("formats UTC slot start in Podgorica local time (winter, UTC+1)", () => {
  assert.equal(
    formatBookingDateTime("2026-12-22T08:00:00.000Z", "en"),
    "22 December 2026 at 09:00 (Europe/Podgorica)"
  );
});

test("formats UTC slot start in Podgorica local time (summer, UTC+2)", () => {
  assert.equal(
    formatBookingDateTime("2026-07-22T08:00:00.000Z", "en"),
    "22 July 2026 at 10:00 (Europe/Podgorica)"
  );
});

test("uses the booking locale", () => {
  assert.match(formatBookingDateTime("2026-12-22T08:00:00.000Z", "ru"), /^22 декабря 2026.*09:00 \(Europe\/Podgorica\)$/);
  assert.match(formatBookingDateTime("2026-12-22T08:00:00.000Z", "me"), /^22\. decembar 2026\..*09:00 \(Europe\/Podgorica\)$/);
});

test("invalid or empty input is not turned into a wrong date", () => {
  assert.equal(formatBookingDateTime("not-a-date", "en"), "not-a-date");
  assert.equal(formatBookingDateTime("", "en"), "");
  assert.equal(formatBookingDateTime(null, "en"), "");
});

test("unknown time zone falls back to the default instead of throwing", () => {
  assert.equal(
    formatBookingDateTime("2026-12-22T08:00:00.000Z", "en", "Mars/Olympus"),
    "22 December 2026 at 09:00 (Europe/Podgorica)"
  );
  assert.equal(bookingTimeZone({ BOOKING_TZ: "Mars/Olympus" }), DEFAULT_BOOKING_TIME_ZONE);
  assert.equal(bookingTimeZone({ BOOKING_TZ: "Europe/Belgrade" }), "Europe/Belgrade");
  assert.equal(bookingTimeZone({}), DEFAULT_BOOKING_TIME_ZONE);
});
