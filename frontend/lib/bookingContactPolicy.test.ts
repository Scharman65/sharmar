import assert from "node:assert/strict";
import test from "node:test";
import { canOwnerSeeGuestContacts } from "./bookingContactPolicy.ts";

test("owner sees guest contacts only after payment", () => {
  assert.equal(canOwnerSeeGuestContacts("confirmed"), true);
  assert.equal(canOwnerSeeGuestContacts("completed"), true);
  assert.equal(canOwnerSeeGuestContacts(" Confirmed "), true);
});

test("unpaid, pending, declined and unknown statuses hide guest contacts", () => {
  for (const status of [
    "new",
    "pending",
    "approved",
    "awaiting_payment",
    "pending_owner",
    "approved_awaiting_payment",
    "paid_pending_owner",
    "paid_needs_review",
    "paid_conflict",
    "declined",
    "cancelled",
    "expired",
    "",
    null,
    undefined,
  ]) {
    assert.equal(canOwnerSeeGuestContacts(status), false, String(status));
  }
});
