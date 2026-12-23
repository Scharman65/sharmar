import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  adminBookingErrorText,
  adminDateTime,
  adminMoney,
  adminTripRange,
  eventReasonLabel,
  messageKindLabel,
  timeLeft,
  validateAdminAction,
} from "./adminBookings.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");

// Admin "Requests and bookings" (decisions 23.12.2026).
test("dates are Montenegro time, money is never 'Нет данных EUR'", () => {
  assert.match(adminDateTime("2026-12-30T09:00:00Z", "ru"), /^30 дек\.? 2026( г\.)?, 10:00$/);
  assert.equal(adminDateTime(null, "ru"), "—");
  assert.match(adminTripRange("2026-12-30T09:00:00Z", "2026-12-30T15:00:00Z", "ru"), /10:00–16:00$/);
  assert.equal(adminMoney(550, "EUR"), "550 EUR");
  assert.equal(adminMoney(null, "EUR"), "—");
  assert.equal(timeLeft("2026-12-24T18:45:00Z", "2026-12-24T13:25:00Z", "ru"), "через 5 ч 20 мин");
  assert.equal(timeLeft("2026-12-24T18:45:00Z", "2026-12-24T19:00:00Z", "ru"), "срок прошёл");
});

test("journal and notification labels are in Russian; unknown codes stay visible", () => {
  assert.equal(eventReasonLabel("admin_extended_owner_deadline", "ru"), "Админ продлил срок ответа");
  assert.equal(eventReasonLabel("staging_test_manual_payment", "ru"), "staging_test_manual_payment");
  assert.equal(messageKindLabel("guest_admin_cancelled", "ru"), "Гостю: отменено администратором");
});

test("actions are checked before sending, with the same rules as the CMS", () => {
  assert.equal(validateAdminAction({ action: "cancel", reason: "ok" }, false), "reason_required");
  assert.equal(validateAdminAction({ action: "cancel", reason: "Гость попросил" }, true), "refund_choice_required");
  assert.equal(validateAdminAction({ action: "cancel", reason: "Гость попросил", refund_needed: false }, true), null);
  assert.equal(validateAdminAction({ action: "extend_deadline", reason: "Позвонил", hours: 12 }, false), null);
  assert.match(adminBookingErrorText("deadline_not_extendable", "ru"), /меньше 6 часов/);
});

test("the section is wired: own tab, own API routes, actions only with the moderation permission", () => {
  const cockpit = read("app", "[lang]", "admin", "AdminCockpitClient.tsx");
  assert.match(cockpit, /bookings: "Заявки и брони"/);
  assert.match(cockpit, /<AdminBookingsSection lang=\{lang\} canAct=\{session\.permissions\.includes\("moderation"\)\} \/>/);
  const actions = read("app", "api", "admin", "bookings", "[id]", "actions", "route.ts");
  assert.match(actions, /permissions\.includes\("moderation"\)/);
  assert.match(actions, /sameOriginRequest\(req\)/);
  const list = read("app", "api", "admin", "bookings", "route.ts");
  assert.match(list, /permissions\.includes\("dashboard"\)/);
  const proxy = read("lib", "adminCmsProxy.ts");
  assert.match(proxy, /"x-admin-token": token/);
});

test("Boats section: amounts as numbers, fee and payout only for paid bookings, honest label", () => {
  const boats = read("app", "[lang]", "admin", "AdminBoatControlCenter.tsx");
  assert.match(boats, /adminMoney\(asNumber\(request\.customer_total_amount\)/);
  assert.match(boats, /pendingPayment: "Начатые оплаты"/);
  const lib = read("lib", "adminMarketplaceControlCenter.ts");
  assert.match(lib, /if \(currency && \(isPaid\(status\) \|\| isConfirmed\(status\)\)\) \{/);
});
