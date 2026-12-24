import assert from "node:assert/strict";
import test from "node:test";

import type { AdminBookingRow } from "./adminBookings";
import { ownerDocuments, ownerNeedsReview, ownerNeedsWhatsApp, ownerStatusText, ownerTodo, ownerTone, ownerMatchesQuery, ownerMatchesFilter, ownerDate } from "./adminOwners";
import { buildTodayItems } from "./adminToday";

const booking = (over: Partial<AdminBookingRow>): AdminBookingRow =>
  ({
    id: 1, reference: "SH-8DE4216A", status: "pending_owner", group: "awaiting_owner", bookingMode: "request", boatTitle: "Oceanis 46", routeTitle: "Petrovac",
    tripStart: "2027-01-12T09:00:00Z", tripEnd: "2027-01-12T15:00:00Z", createdAt: null, viewedAt: null, ownerResponseDueAt: null, paymentDueAt: null, slotStatus: "hold",
    guest: { name: "Ana", email: null, phone: null, language: "ru" }, owner: { name: null, email: null, phone: null, whatsapp: null, language: "ru" },
    money: { ownerAmount: null, fee: null, total: null, currency: "EUR" }, externalRefundStatus: "none", cancellationReason: null,
    tripConfirmation: { ownerResponse: null, ownerProblemNote: null, guestResponse: null }, failedMessages: 0, lastAdminContactAt: null, attention: [], ...over,
  }) as AdminBookingRow;

const owner = (over: Record<string, unknown>) => ({ profile_id: 2, display_name: "Дима Майор", email: "d@example.com", verification_status: "approved", email_verified: true, whatsapp_verified: true, whatsapp_number: "+38267000000", documents: [], ...over });

test("owner cards use plain words, own document links and no field names", () => {
  const o = owner({ documents: [{ id: 30, field: "license_document" }, { id: 9, field: "passport_document" }, { id: "x", field: "identity_document" }] });
  assert.deepEqual(ownerDocuments(o, "ru").map((d) => [d.label, d.href]), [["Паспорт", "/api/admin/owner-documents/9"], ["Лицензия", "/api/admin/owner-documents/30"]]);
  assert.equal(ownerStatusText("documents_uploaded", "ru"), "Ждёт проверки документов");
  assert.equal(ownerStatusText("approved", "ru"), "Одобрен");
  assert.equal(ownerTone(o), "green");
  assert.equal(ownerDate("2026-07-22T23:45:59.000Z", "ru").includes("23 июл"), true, "Podgorica time, not UTC text");
  assert.equal(ownerDate(null, "ru"), "Не указано");
});

test("who needs the admin", () => {
  assert.equal(ownerNeedsReview(owner({ verification_status: "documents_uploaded" })), true);
  assert.equal(ownerNeedsReview(owner({ verification_status: "new", documents: [{ id: 1, field: "passport_document" }] })), true);
  assert.equal(ownerNeedsReview(owner({ verification_status: "new", documents: [{ id: 1, field: "license_document" }] })), false, "a licence alone is not identity");
  assert.equal(ownerNeedsReview(owner({ verification_status: "approved", documents: [{ id: 1, field: "passport_document" }] })), false);
  assert.equal(ownerNeedsReview(owner({ verification_status: "documents_uploaded", archived_at: "2026-01-01" })), false);
  assert.equal(ownerNeedsWhatsApp(owner({ whatsapp_verified: false })), true);
  assert.equal(ownerNeedsWhatsApp(owner({ whatsapp_verified: false, whatsapp_number: "" })), false);
  assert.equal(ownerNeedsWhatsApp(owner({ whatsapp_verified: false, verification_status: "blocked" })), false);
  assert.deepEqual(ownerTodo(owner({}), "ru"), { admin: [], owner: [] }, "approved owner has nothing to do");
  const fresh = ownerTodo(owner({ verification_status: "new", email_verified: false, whatsapp_number: "" , whatsapp_verified: false }), "ru");
  assert.deepEqual(fresh.admin, [], "nothing for the admin yet");
  assert.deepEqual(fresh.owner, ["паспорт или удостоверение личности", "номер WhatsApp в профиле", "подтверждение email (письмо со ссылкой)"]);
  const review = ownerTodo(owner({ verification_status: "documents_uploaded", whatsapp_verified: false }), "ru");
  assert.deepEqual(review.admin, ["Проверить документы и решить: одобрить или отклонить", "Написать владельцу в WhatsApp и подтвердить номер"]);
});

test("search and filters", () => {
  assert.equal(ownerMatchesQuery(owner({}), "майор"), true);
  assert.equal(ownerMatchesQuery(owner({ phone: "+382 67 123 456" }), "67123"), true);
  assert.equal(ownerMatchesQuery(owner({}), "nobody"), false);
  assert.equal(ownerMatchesFilter(owner({}), "approved"), true);
  assert.equal(ownerMatchesFilter(owner({}), "admin"), false);
  assert.equal(ownerMatchesFilter(owner({ whatsapp_verified: false }), "admin"), true, "approved but WhatsApp not confirmed");
  assert.equal(ownerMatchesFilter(owner({ verification_status: "email_verified" }), "onboarding"), true);
  assert.equal(ownerMatchesFilter(owner({ verification_status: "email_verified" }), "admin"), false);
  assert.equal(ownerMatchesFilter(owner({ verification_status: "rejected" }), "closed"), true);
  assert.equal(ownerTone(owner({ verification_status: "email_verified" })), "yellow");
  assert.equal(ownerTone(owner({ verification_status: "documents_uploaded" })), "red");
});

test("Today lists what needs doing, urgent first, with a link", () => {
  const items = buildTodayItems({
    lang: "ru",
    bookings: [booking({ attention: ["owner_not_opened"] }), booking({ id: 2, reference: "SH-2", attention: [] }), booking({ id: 3, reference: "SH-3", attention: ["message_failed"] })],
    owners: [owner({ verification_status: "documents_uploaded", whatsapp_verified: false }), owner({ profile_id: 5 })],
    boats: [{ documentId: "b1", title: "Swift", pendingReview: true, pendingRoutes: 2, blockers: [] }],
    translationJobs: [{ boatDocumentId: "b1", boatTitle: "Swift", status: "failed" }, { boatDocumentId: "b2", boatTitle: "RIB", status: "needs_source" }],
    payments: [{ id: 7, status: "paid_needs_review", booking_reference: "SH-9" }, { id: 8, status: "succeeded" }],
  });
  assert.deepEqual(items.map((i) => i.title), [
    "SH-8DE4216A · Владелец не открыл заявку",
    "SH-3 · Письмо или push не дошли",
    "Перевод не готов: Swift",
    "Проблема с оплатой: SH-9",
    "Проверить владельца: Дима Майор",
    "Подтвердить WhatsApp: Дима Майор",
    "Проверить лодку: Swift",
    "Проверить маршруты лодки Swift: 2",
  ]);
  assert.equal(items[0].tone, "red");
  assert.deepEqual(items[0].target, { section: "bookings", query: "SH-8DE4216A" });
  assert.equal(items.find((i) => i.key === "booking-3")?.group, "errors");
  assert.equal(items.some((i) => i.title.includes("RIB")), false, "needs_source is the owner's language choice, not an error");
  assert.equal(items.some((i) => i.key === "payment-8"), false);
  assert.equal(items.filter((i) => i.tone === "red").length, 4);
});
