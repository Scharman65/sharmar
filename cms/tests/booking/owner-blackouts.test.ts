import assert from "node:assert/strict";
import test from "node:test";

import { blackoutReason, checkBlackoutRange, MAX_BLACKOUT_DAYS } from "../../src/api/booking/services/owner-blackouts.ts";

const now = new Date("2026-12-20T12:00:00Z");

test("closed time needs both ends with an explicit zone, end after start", () => {
  assert.deepEqual(checkBlackoutRange("2027-01-10T09:00", "2027-01-10T17:00Z", now), { ok: false, code: "valid_start_utc_and_end_utc_required" });
  assert.deepEqual(checkBlackoutRange(undefined, "2027-01-10T17:00:00Z", now), { ok: false, code: "valid_start_utc_and_end_utc_required" });
  assert.deepEqual(checkBlackoutRange("2027-01-10T17:00:00Z", "2027-01-10T09:00:00Z", now), { ok: false, code: "end_must_be_after_start" });
  const ok = checkBlackoutRange("2027-01-10T10:00:00+01:00", "2027-01-10T18:00:00.000Z", now);
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.start.toISOString(), "2027-01-10T09:00:00.000Z");
});

test("closed time that is already over or absurdly long is refused", () => {
  assert.deepEqual(checkBlackoutRange("2026-12-19T09:00:00Z", "2026-12-20T11:00:00Z", now), { ok: false, code: "blackout_in_past" });
  // Closing the rest of a day that has started is allowed.
  assert.ok(checkBlackoutRange("2026-12-20T08:00:00Z", "2026-12-20T18:00:00Z", now).ok);
  const tooLongEnd = new Date(Date.parse("2027-01-01T00:00:00Z") + (MAX_BLACKOUT_DAYS + 1) * 86_400_000).toISOString();
  assert.deepEqual(checkBlackoutRange("2027-01-01T00:00:00Z", tooLongEnd, now), { ok: false, code: "blackout_too_long" });
});

test("the owner's reason is short and never empty", () => {
  assert.equal(blackoutReason("  rented by phone  "), "rented by phone");
  assert.equal(blackoutReason(""), "owner_blocked");
  assert.equal(blackoutReason(null), "owner_blocked");
  assert.equal(blackoutReason("x".repeat(500)).length, 200);
});
