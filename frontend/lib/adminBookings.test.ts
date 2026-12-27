import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ATTENTION_LABELS,
  adminBookingErrorText,
  adminDateTime,
  adminMoney,
  adminTripRange,
  eventReasonLabel,
  messageKindLabel,
  timeLeft,
  validateAdminAction,
  adminReasonOf,
  attemptsText,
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
  assert.match(cockpit, /<AdminBookingsSection lang=\{lang\} canAct=\{session\.permissions\.includes\("moderation"\)\} initialQuery=\{bookingsQuery\} \/>/);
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

// Found on Preview 23.12.2026: "1 попыток", the admin's reason missing in the journal, the card vanishing
// after an action moved the booking to another tab.
test("attempts are pluralised, the admin's reason is read from object or JSON text", () => {
  assert.equal(attemptsText(1, "ru"), "1 попытка");
  assert.equal(attemptsText(3, "ru"), "3 попытки");
  assert.equal(attemptsText(5, "ru"), "5 попыток");
  assert.equal(attemptsText(11, "ru"), "11 попыток");
  assert.equal(attemptsText(21, "ru"), "21 попытка");
  assert.equal(attemptsText(1, "en"), "1 attempt");
  assert.equal(adminReasonOf({ admin_reason: "Тест: продление" }), "Тест: продление");
  assert.equal(adminReasonOf('{"admin_reason":"Тест: проверка кнопки"}'), "Тест: проверка кнопки");
  assert.equal(adminReasonOf("not json"), null);
  assert.equal(adminReasonOf(null), null);
  const section = read("app", "[lang]", "admin", "AdminBookingsSection.tsx");
  assert.match(section, /const pinned = openId !== null && detail/);
});

// 27.12.2026: no raw codes in the admin journal, a refund stays red until Dodo confirms it.
test("every CMS message kind, attention reason and Dodo event has a label in all three languages", () => {
  const cms = readFileSync(join(root, "..", "cms", "src", "api", "booking-request", "services", "trip-confirmation.ts"), "utf8");
  const union = cms.slice(cms.indexOf("export type MessageKind"), cms.indexOf(";", cms.indexOf("export type MessageKind")));
  const kinds = [...union.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(kinds.length >= 20, "the CMS message kinds were found");
  for (const kind of kinds) {
    for (const lang of ["ru", "en", "me"] as const) assert.notEqual(messageKindLabel(kind, lang), kind, `${kind} (${lang})`);
  }
  const bookings = readFileSync(join(root, "..", "cms", "src", "api", "admin-dashboard", "services", "admin-bookings.ts"), "utf8");
  const reasons = bookings.slice(bookings.indexOf("export type AttentionReason"), bookings.indexOf(";", bookings.indexOf("export type AttentionReason")));
  for (const m of reasons.matchAll(/"([a-z_]+)"/g)) {
    assert.ok((ATTENTION_LABELS as Record<string, unknown>)[m[1]], `attention label for ${m[1]}`);
  }
  assert.equal(ATTENTION_LABELS.refund_required.ru, "Верните сбор гостю в Dodo");
  for (const reason of ["dodo_payment_succeeded", "dodo_payment_succeeded_late", "dodo_paid_conflict", "dodo_refund_succeeded", "dodo_refund_failed"]) {
    for (const lang of ["ru", "en", "me"] as const) assert.notEqual(eventReasonLabel(reason, lang), reason, `${reason} (${lang})`);
  }
  assert.equal(eventReasonLabel("dodo_refund_succeeded", "ru"), "Сбор возвращён гостю (Dodo)");
  assert.equal(eventReasonLabel("dodo_dispute_opened", "ru"), "Спор по оплате (Dodo): opened");
});

test("bookings section: search looks in every tab, refund radios sit next to their words, refund hint", () => {
  const section = read("app", "[lang]", "admin", "AdminBookingsSection.tsx");
  assert.match(section, /if \(q\) setFilter\("all"\)/);
  assert.match(section, /\.action-form fieldset label \{\s*display: flex;/);
  assert.match(section, /\.action-form fieldset input\[type="radio"\] \{\s*width: auto;/);
  assert.match(section, /d\.externalRefundStatus === "required" \? <span className="hint">\{t\.refundHint\}<\/span>/);
  assert.match(section, /Transactions → Payments → этот платёж → Refund/);
});
