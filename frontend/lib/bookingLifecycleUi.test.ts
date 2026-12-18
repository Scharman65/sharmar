import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { bookingApprovedCustomerEmail, bookingCustomerRequestEmail } from "../app/lib/emailTemplates.ts";
import { bookingStatusLabel } from "./bookingStatusLabels.ts";

// ADR-0003 stage 2: booking modes in the guest/owner UI and messages.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");

const base = {
  boatTitle: "Bali 4.2",
  customerName: "Guest",
  start: "1 August 2026 at 12:00 (Europe/Podgorica)",
  end: "1 August 2026 at 16:00 (Europe/Podgorica)",
  publicToken: "11111111-1111-4111-8111-111111111111",
  ownerAmount: 1000,
  marketplaceFeeAmount: 100,
  customerTotalAmount: 1100,
  currency: "EUR",
};

test("guest request email states the next step for each booking mode", () => {
  const instant = bookingCustomerRequestEmail({ ...base, locale: "en", bookingMode: "instant", deadline: "17 December 2026 at 15:15 (Europe/Podgorica)" });
  assert.match(instant.text, /To confirm the booking, pay the booking fee by 17 December 2026 at 15:15/);
  const request = bookingCustomerRequestEmail({ ...base, locale: "ru", bookingMode: "request", deadline: "18 декабря 2026 г. в 15:00 (Europe/Podgorica)" });
  assert.match(request.text, /Владелец ответит до 18 декабря 2026/);
  const legacy = bookingCustomerRequestEmail({ ...base, locale: "en" });
  assert.match(legacy.text, /not final until confirmed/);
});

test("approval email carries the payment link and deadline, escaped in HTML", () => {
  const mail = bookingApprovedCustomerEmail({
    ...base,
    locale: "en",
    paymentUrl: "https://example.test/en/payments/abc?x=1&y=<2>",
    paymentDeadline: "18 December 2026 at 03:00 (Europe/Podgorica)",
  });
  assert.match(mail.subject, /Owner approved your request/);
  assert.match(mail.text, /Pay now: https:\/\/example\.test\/en\/payments\/abc\?x=1&y=<2>/);
  assert.match(mail.text, /pay the booking fee by 18 December 2026 at 03:00/);
  assert.match(mail.html, /href="https:\/\/example\.test\/en\/payments\/abc\?x=1&amp;y=&lt;2&gt;"/);
});

test("status labels cover ADR-0003 statuses in all languages and keep legacy ones", () => {
  for (const status of [
    "awaiting_payment",
    "pending_owner",
    "approved_awaiting_payment",
    "confirmed",
    "completed",
    "declined",
    "owner_expired",
    "payment_expired",
    "paid_conflict",
    "cancelled",
    "paid_pending_owner",
    "pending",
  ]) {
    for (const lang of ["en", "ru", "me"]) {
      const label = bookingStatusLabel(lang, status);
      assert.notEqual(label, status, `${lang}:${status}`);
    }
  }
  assert.equal(bookingStatusLabel("ru", null), "Неизвестно");
});

test("request flow sends the hold, notifies the owner only in request mode", () => {
  const route = read("app/api/request/route.ts");
  // Contract with the CMS: hold_public_id must travel inside body.data (CMS extractData).
  assert.match(route, /data: \{ \.\.\.createBody\.data, hold_public_id: p\.holdPublicId \?\? null, guest_locale: guestLocale \}/);
  const cms = read("../cms/src/api/booking-request/controllers/booking-request.ts");
  assert.match(cms, /const raw = extractData\(body\);/);
  assert.match(cms, /raw\?\.hold_public_id/);
  assert.match(route, /!suppressNotifications && bookingMode === "request"/);
  const page = read("app/[lang]/request/page.tsx");
  assert.match(page, /payload\.holdPublicId = typeof holdJson\.public_id === "string"/);
  assert.match(page, /json\.bookingMode === "request"/);
});

test("owner approve/decline go to the lifecycle endpoints; owner cannot refund", () => {
  const route = read("app/api/owner-actions/[token]/[action]/route.ts");
  assert.match(route, /if \(a === "confirm"\) return `\/api\/request\/\$\{cleanToken\}\/approve`;/);
  assert.match(route, /if \(a === "decline"\) return `\/api\/request\/\$\{cleanToken\}\/decline`;/);
  assert.doesNotMatch(route, /owner-confirm|owner-decline/);
  const ui = read("app/[lang]/owner/[token]/OwnerActions.tsx");
  assert.match(ui, /const canConfirm = requestStatus === "pending_owner"/);
  assert.match(ui, /const canRefund = false;/);
});
