import assert from "node:assert/strict";
import test from "node:test";

import {
  GUEST_SLOT_LABELS,
  blackoutConflictText,
  blackoutCoversLocalDay,
  blackoutErrorText,
  closedByText,
  blackoutReasonText,
  formatBlackoutRange,
  formatClosedPeriod,
  guestSlotHint,
  guestSlotLine,
  guestSlotsOnDay,
  localDayKey,
  slotTimeOnDay,
  type OwnerGuestSlot,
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

// Guest requests and bookings in the owner's calendar (24.12.2026): 30.12 read "Open" while a guest request
// held 10:00–16:00.
const slot = (over: Partial<OwnerGuestSlot> = {}): OwnerGuestSlot => ({
  id: 1,
  kind: "waiting_owner",
  reference: "SH-B4C9907E",
  start_utc: "2026-12-30T09:00:00Z",
  end_utc: "2026-12-30T15:00:00Z",
  guests: 1,
  route: "Петровац",
  owner_response_due_utc: "2026-12-24T18:45:00Z",
  ...over,
});

test("a guest request shows on its day in Montenegro time", () => {
  assert.equal(guestSlotsOnDay([slot()], "2026-12-30").length, 1);
  assert.equal(guestSlotsOnDay([slot()], "2026-12-31").length, 0);
  assert.equal(slotTimeOnDay(slot().start_utc, slot().end_utc, "2026-12-30", "ru"), "10:00–16:00");
  // Over midnight: "from" on the first day, "until" on the next.
  const night = slot({ start_utc: "2026-12-30T21:00:00Z", end_utc: "2026-12-31T03:00:00Z" });
  assert.equal(slotTimeOnDay(night.start_utc, night.end_utc, "2026-12-30", "ru"), "с 22:00");
  assert.equal(slotTimeOnDay(night.start_utc, night.end_utc, "2026-12-31", "ru"), "до 04:00");
});

test("the list says what it is and what the owner should do, without guest contacts", () => {
  assert.equal(guestSlotLine(slot(), "ru"), "SH-B4C9907E · 30 дек. 2026 г., 10:00–16:00 · Петровац · 1 гость");
  assert.equal(guestSlotLine(slot({ guests: 3, route: null }), "en"), "SH-B4C9907E · 30 Dec 2026, 10:00–16:00 · 3 guests");
  assert.equal(GUEST_SLOT_LABELS.waiting_owner.ru, "Заявка — ждёт вашего ответа");
  assert.equal(
    guestSlotHint(slot(), "ru"),
    "Ответьте по ссылке из письма до 24 дек. 2026 г., 19:45. Без ответа заявка закроется, а время освободится."
  );
  assert.match(String(guestSlotHint(slot({ kind: "booked" }), "ru")), /Контакты гостя — в письме о брони/);
  assert.equal(guestSlotHint(slot({ kind: "guest_checkout" }), "ru"), null);
});

test("admin closures and conflicts say who and when, in words", () => {
  assert.equal(closedByText("admin", "ru"), "Закрыто администратором Sharmar");
  assert.equal(closedByText("owner", "ru"), "Закрыто владельцем");
  assert.equal(
    blackoutConflictText(
      "active_booking_conflict",
      { id: 3, reference: "SH-8DE4216A", start_utc: "2027-01-12T09:00:00Z", end_utc: "2027-01-12T15:00:00Z", closed_by: null },
      "ru"
    ),
    "На это время есть заявка или бронь гостя (SH-8DE4216A, 12 янв. 2027 г., 10:00–16:00). Выберите другие даты или сначала решите вопрос с этой заявкой."
  );
  assert.equal(
    blackoutConflictText(
      "blackout_overlap",
      { id: 4, reference: null, start_utc: "2027-01-10T08:00:00Z", end_utc: "2027-01-10T16:00:00Z", closed_by: "owner" },
      "ru"
    ),
    "Эти дни уже закрыты владельцем: 10 янв. 2027 г., 09:00–17:00. Выберите другие даты."
  );
  // Whole days read as days, the last one included; "Sharmar" keeps its capital letter.
  assert.equal(
    blackoutConflictText(
      "blackout_overlap",
      { id: 5, reference: null, start_utc: "2026-12-24T23:00:00Z", end_utc: "2027-01-11T23:00:00Z", closed_by: "admin" },
      "ru"
    ),
    "Эти дни уже закрыты администратором Sharmar: 25 дек. 2026 г. – 11 янв. 2027 г. (включительно). Выберите другие даты."
  );
  assert.equal(formatClosedPeriod("2027-02-01T23:00:00Z", "2027-02-02T23:00:00Z", "ru"), "2 февр. 2027 г. (весь день)");
  assert.equal(formatClosedPeriod("2026-12-24T23:10:00Z", "2027-01-11T23:00:00Z", "en"), "25 Dec 2026, 00:10 – 11 Jan 2027 (included)");
  assert.equal(formatClosedPeriod("2027-01-10T08:00:00Z", "2027-01-10T16:00:00Z", "ru"), "10 янв. 2027 г., 09:00–17:00");
  assert.match(blackoutErrorText("blackout_closed_by_admin", "ru"), /Открыть его может только администратор/);
  assert.match(blackoutErrorText("blackout_overlap_admin", "en"), /closed by the Sharmar admin/);
  assert.equal(blackoutConflictText("reason_required", null, "ru"), "Напишите причину: её увидят владелец и журнал.");
});
