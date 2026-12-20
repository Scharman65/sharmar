import assert from "node:assert/strict";
import test from "node:test";

import {
  blackoutCoversLocalDay,
  blackoutErrorText,
  blackoutReasonText,
  formatBlackoutRange,
  localDayKey,
} from "./ownerBlackouts.ts";

// Closed time is shown to the owner in Montenegro time: UTC+1 in winter, UTC+2 in summer.
test("closed time is shown in local time, not UTC", () => {
  assert.equal(formatBlackoutRange("2027-01-28T08:00:00Z", "2027-01-28T16:00:00Z", "en"), "28 Jan 2027, 09:00–17:00");
  assert.equal(formatBlackoutRange("2027-07-15T07:00:00Z", "2027-07-15T15:00:00Z", "en"), "15 Jul 2027, 09:00–17:00");
  assert.match(formatBlackoutRange("2027-01-28T08:00:00Z", "2027-01-28T16:00:00Z", "ru"), /28 янв\.? 2027( г\.)?, 09:00–17:00/);
});

test("closed time over several days names both days", () => {
  assert.equal(
    formatBlackoutRange("2027-01-28T08:00:00Z", "2027-01-30T17:00:00Z", "en"),
    "28 Jan 2027, 09:00 – 30 Jan 2027, 18:00"
  );
});

test("days are local: 00:30 in Montenegro is still that day, not the previous UTC day", () => {
  assert.equal(localDayKey("2027-01-27T23:30:00Z"), "2027-01-28");
  // Closed 00:00-01:00 local on 28 Jan closes 28 Jan only.
  const start = "2027-01-27T23:00:00Z";
  const end = "2027-01-28T00:00:00Z";
  assert.equal(blackoutCoversLocalDay(start, end, "2027-01-27"), false);
  assert.equal(blackoutCoversLocalDay(start, end, "2027-01-28"), true);
  // Closed until midnight does not close the next day.
  assert.equal(blackoutCoversLocalDay("2027-01-28T08:00:00Z", "2027-01-28T23:00:00Z", "2027-01-29"), false);
  assert.equal(blackoutCoversLocalDay("bad", "2027-01-28T23:00:00Z", "2027-01-28"), false);
});

test("API codes become readable messages in the owner's language", () => {
  assert.match(blackoutErrorText("active_booking_conflict", "ru"), /^На это время уже есть бронь или заявка гостя/);
  assert.match(blackoutErrorText("blackout_overlap", "me"), /^Ovo vrijeme je već zatvoreno/);
  assert.match(blackoutErrorText("blackout_in_past", "en"), /already over/);
  // Unknown codes never leak to the owner.
  assert.doesNotMatch(blackoutErrorText("something_internal", "ru"), /something_internal/);
  assert.equal(blackoutReasonText("owner_blocked", "ru"), "Закрыто владельцем");
  assert.equal(blackoutReasonText("", "en"), "Closed by the owner");
  assert.equal(blackoutReasonText("rented by phone", "ru"), "rented by phone");
});
