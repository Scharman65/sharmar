import assert from "node:assert/strict";
import test from "node:test";

import {
  guestIdentityKeys,
  decideBookingMode,
  findTimingRule,
  PAYABLE_STATUSES,
  planNewRequest,
  planOwnerApproval,
  type LifecycleSettings,
  type TimingRule,
} from "../../src/api/booking-request/services/lifecycle.ts";

// ADR-0003 §6 starting values (same as the migration seed).
const RULES: TimingRule[] = [
  { minHours: 168, maxHours: null, ownerResponseHours: 48, paymentWindowHours: 12 },
  { minHours: 72, maxHours: 168, ownerResponseHours: 24, paymentWindowHours: 12 },
  { minHours: 48, maxHours: 72, ownerResponseHours: 12, paymentWindowHours: 12 },
  { minHours: 24, maxHours: 48, ownerResponseHours: 6, paymentWindowHours: 12 },
  { minHours: 6, maxHours: 24, ownerResponseHours: 2, paymentWindowHours: 1 },
  { minHours: 0, maxHours: 6, ownerResponseHours: null, paymentWindowHours: 1 },
];

const SETTINGS: LifecycleSettings = {
  instantHoldMinutes: 15,
  checkoutHoldMinutes: 30,
  paymentCutoffHoursBeforeStart: 2,
  requestModeMinHoursBeforeStart: 6,
  cancellationPolicyVersion: "B-2026-12-17",
};

const H = 3_600_000;
const NOW = new Date("2026-12-17T12:00:00.000Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * H);
const holdIn15 = new Date(NOW.getTime() + 15 * 60_000);

test("timing ladder matches ADR-0003 §6 at every boundary", () => {
  assert.equal(findTimingRule(RULES, 200)?.ownerResponseHours, 48);
  assert.equal(findTimingRule(RULES, 168)?.ownerResponseHours, 48);
  assert.equal(findTimingRule(RULES, 167.9)?.ownerResponseHours, 24);
  assert.equal(findTimingRule(RULES, 72)?.ownerResponseHours, 24);
  assert.equal(findTimingRule(RULES, 60)?.ownerResponseHours, 12);
  assert.equal(findTimingRule(RULES, 30)?.ownerResponseHours, 6);
  assert.equal(findTimingRule(RULES, 10)?.ownerResponseHours, 2);
  assert.equal(findTimingRule(RULES, 10)?.paymentWindowHours, 1);
  assert.equal(findTimingRule(RULES, 5)?.ownerResponseHours, null);
  assert.equal(findTimingRule(RULES, -1), null);
});

test("instant booking requires the boat flag AND a completed rental of the owner", () => {
  assert.equal(decideBookingMode({ instantBookingEnabled: true, ownerHasCompletedRental: true }), "instant");
  assert.equal(decideBookingMode({ instantBookingEnabled: true, ownerHasCompletedRental: false }), "request");
  assert.equal(decideBookingMode({ instantBookingEnabled: false, ownerHasCompletedRental: true }), "request");
  assert.equal(decideBookingMode({ instantBookingEnabled: false, ownerHasCompletedRental: false }), "request");
});

test("instant request awaits payment within the existing hold", () => {
  const plan = planNewRequest({ mode: "instant", now: NOW, start: at(100), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.status, "awaiting_payment");
  assert.equal(plan.ownerResponseDueAt, null);
  assert.equal(plan.paymentDueAt?.toISOString(), holdIn15.toISOString());
  assert.equal(plan.holdExpiresAt.toISOString(), holdIn15.toISOString());
});

test("request mode waits for the owner per the ladder and holds the slot until then", () => {
  const plan = planNewRequest({ mode: "request", now: NOW, start: at(100), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.status, "pending_owner");
  assert.equal(plan.ownerResponseDueAt?.toISOString(), at(24).toISOString());
  assert.equal(plan.holdExpiresAt.toISOString(), at(24).toISOString());
  assert.equal(plan.paymentDueAt, null);
});

test("owner response deadline leaves time to pay before the 2h cutoff", () => {
  // 7h before start: ladder gives 2h, cutoff is start-2h = +5h -> due at +2h.
  const p1 = planNewRequest({ mode: "request", now: NOW, start: at(7), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.ok(p1.ok && p1.ownerResponseDueAt?.toISOString() === at(2).toISOString());
  // 30h before start: ladder gives 6h (well before cutoff).
  const p2 = planNewRequest({ mode: "request", now: NOW, start: at(30), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.ok(p2.ok && p2.ownerResponseDueAt?.toISOString() === at(6).toISOString());
});

test("request mode is unavailable under 6h; nothing is bookable under 2h", () => {
  const r = planNewRequest({ mode: "request", now: NOW, start: at(5), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.deepEqual(r, { ok: false, code: "request_mode_unavailable" });
  const i = planNewRequest({ mode: "instant", now: NOW, start: at(1.5), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.deepEqual(i, { ok: false, code: "too_close_to_start" });
  const ok = planNewRequest({ mode: "instant", now: NOW, start: at(3), holdExpiresAt: holdIn15, rules: RULES, settings: SETTINGS });
  assert.ok(ok.ok);
});

test("instant payment deadline never passes the 2h cutoff", () => {
  const longHold = at(5);
  const plan = planNewRequest({ mode: "instant", now: NOW, start: at(3), holdExpiresAt: longHold, rules: RULES, settings: SETTINGS });
  assert.ok(plan.ok && plan.paymentDueAt?.toISOString() === at(1).toISOString());
});

test("an expired hold cannot start a request", () => {
  const plan = planNewRequest({ mode: "instant", now: NOW, start: at(100), holdExpiresAt: at(-0.01), rules: RULES, settings: SETTINGS });
  assert.deepEqual(plan, { ok: false, code: "hold_expired" });
});

test("owner approval opens the payment window from the ladder, capped by the cutoff", () => {
  const far = planOwnerApproval({ status: "pending_owner", now: NOW, start: at(100), ownerResponseDueAt: at(24), rules: RULES, settings: SETTINGS });
  assert.ok(far.ok && far.paymentDueAt.toISOString() === at(12).toISOString());
  const near = planOwnerApproval({ status: "pending_owner", now: NOW, start: at(8), ownerResponseDueAt: at(2), rules: RULES, settings: SETTINGS });
  assert.ok(near.ok && near.paymentDueAt.toISOString() === at(1).toISOString());
  const capped = planOwnerApproval({ status: "pending_owner", now: NOW, start: at(2.5), ownerResponseDueAt: at(0.2), rules: RULES, settings: SETTINGS });
  assert.ok(capped.ok && capped.paymentDueAt.toISOString() === at(0.5).toISOString());
});

test("owner approval is refused after the deadline, from other statuses, and past the cutoff", () => {
  assert.deepEqual(
    planOwnerApproval({ status: "pending_owner", now: NOW, start: at(100), ownerResponseDueAt: at(-1), rules: RULES, settings: SETTINGS }),
    { ok: false, code: "owner_response_expired" }
  );
  for (const status of ["awaiting_payment", "approved_awaiting_payment", "confirmed", "declined", "pending", "new"]) {
    assert.deepEqual(
      planOwnerApproval({ status, now: NOW, start: at(100), ownerResponseDueAt: at(24), rules: RULES, settings: SETTINGS }),
      { ok: false, code: "not_pending_owner" }
    );
  }
  assert.deepEqual(
    planOwnerApproval({ status: "pending_owner", now: NOW, start: at(1.5), ownerResponseDueAt: at(1), rules: RULES, settings: SETTINGS }),
    { ok: false, code: "too_close_to_start" }
  );
});

test("only awaiting_payment and approved_awaiting_payment are payable", () => {
  assert.deepEqual([...PAYABLE_STATUSES].sort(), ["approved_awaiting_payment", "awaiting_payment"]);
});

test("the same guest is recognised by e-mail (case, spaces) or by phone digits", () => {
  assert.deepEqual(guestIdentityKeys({ email: "  Guest@Mail.COM ", phone: "+382 (67) 111-222" }), {
    email: "guest@mail.com",
    phone: "38267111222",
  });
  // Sub-addresses stay distinct mailboxes.
  assert.equal(guestIdentityKeys({ email: "dobro+client7@gmail.com" }).email, "dobro+client7@gmail.com");
  // Unusable values give no key instead of a key that would match everyone.
  assert.deepEqual(guestIdentityKeys({ email: "not-an-email", phone: "12-34" }), { email: null, phone: null });
  assert.deepEqual(guestIdentityKeys({ email: 42, phone: undefined }), { email: null, phone: null });
});
