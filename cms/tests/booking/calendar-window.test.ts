import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  MAX_AVAILABILITY_RANGE_DAYS,
  addDaysIso,
  checkAvailabilityRange,
  minimumLeadHours,
  startsAfterLeadTime,
} from "../../src/api/booking/services/calendar-window.ts";

const settings = {
  instantHoldMinutes: 15,
  checkoutHoldMinutes: 30,
  paymentCutoffHoursBeforeStart: 2,
  requestModeMinHoursBeforeStart: 6,
  cancellationPolicyVersion: "B-2026-12-17",
};

test("availability range: valid month, reversed, malformed, rolled-over and too long", () => {
  assert.deepEqual(checkAvailabilityRange("2027-01-01", "2027-01-31"), { ok: true, from: "2027-01-01", to: "2027-01-31" });
  assert.deepEqual(checkAvailabilityRange("2027-01-31", "2027-01-01"), { ok: false, code: "invalid_range" });
  assert.deepEqual(checkAvailabilityRange("2027-1-01", "2027-01-31"), { ok: false, code: "invalid_range" });
  assert.deepEqual(checkAvailabilityRange("2027-02-31", "2027-03-01"), { ok: false, code: "invalid_range" });
  assert.deepEqual(checkAvailabilityRange("", ""), { ok: false, code: "invalid_range" });
  const lastAllowed = addDaysIso("2027-01-01", MAX_AVAILABILITY_RANGE_DAYS - 1);
  assert.equal(checkAvailabilityRange("2027-01-01", lastAllowed).ok, true);
  assert.deepEqual(checkAvailabilityRange("2027-01-01", addDaysIso(lastAllowed, 1)), { ok: false, code: "range_too_long" });
});

test("addDaysIso crosses month and year boundaries", () => {
  assert.equal(addDaysIso("2026-12-18", 365), "2027-12-18");
  assert.equal(addDaysIso("2027-02-28", 1), "2027-03-01");
  assert.equal(addDaysIso("2028-02-28", 1), "2028-02-29");
});

test("lead time: request mode leaves the owner time, instant mode stops at the payment cutoff", () => {
  assert.equal(minimumLeadHours("request", settings), 6);
  assert.equal(minimumLeadHours("instant", settings), 2);

  const now = new Date("2027-01-10T08:00:00.000Z");
  const slots = ["2027-01-10T09:00:00.000Z", "2027-01-10T10:00:00.000Z", "2027-01-10T14:00:00.000Z", "2027-01-10T15:00:00.000Z"].map(
    (s) => ({ slot_start_utc: s, slot_end_utc: s })
  );
  assert.deepEqual(startsAfterLeadTime(slots, now, 6).map((s) => s.slot_start_utc), ["2027-01-10T14:00:00.000Z", "2027-01-10T15:00:00.000Z"]);
  assert.deepEqual(startsAfterLeadTime(slots, now, 2).map((s) => s.slot_start_utc), [
    "2027-01-10T10:00:00.000Z",
    "2027-01-10T14:00:00.000Z",
    "2027-01-10T15:00:00.000Z",
  ]);
  assert.deepEqual(startsAfterLeadTime([{ slot_start_utc: "garbage" }], now, 0), []);
});

test("availability controller uses the window helpers and returns explicit UTC strings", () => {
  const controller = fs.readFileSync(path.join(__dirname, "../../src/api/booking/controllers/availability.ts"), "utf8");
  assert.match(controller, /checkAvailabilityRange\(/);
  assert.match(controller, /startsAfterLeadTime\(slots, new Date\(\), leadHours\)/);
  assert.match(controller, /to_char\(slot_start_utc, 'YYYY-MM-DD"T"HH24:MI:SS\.MS"Z"'\)/);
  assert.match(controller, /booking_lifecycle_unavailable/);
});

test("guest locale is stored once at creation and returned to the notifier", () => {
  const controller = fs.readFileSync(
    path.join(__dirname, "../../src/api/booking-request/controllers/booking-request.ts"),
    "utf8"
  );
  assert.match(controller, /guest_locale: normalizeGuestLocale\(raw\?\.guest_locale\)/);
  assert.match(controller, /guest_locale: br\.guest_locale \?\? null/);
  assert.match(controller, /br\.guest_locale,/);
  const schema = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../../src/api/booking-request/content-types/booking-request/schema.json"), "utf8")
  );
  assert.deepEqual(schema.attributes.guest_locale, { type: "enumeration", enum: ["en", "ru", "me"] });
});
