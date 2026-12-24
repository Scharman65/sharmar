import assert from "node:assert/strict";
import test from "node:test";

import {
  answerTimeText,
  csvCell,
  customRange,
  euros,
  montenegroMidnight,
  ownerVerdict,
  periodText,
  presetRange,
  reportCsv,
  reportFileName,
  type ReportOwner,
  type ReportRow,
} from "./adminReports.ts";

test("periods are whole days in Montenegro time, summer and winter", () => {
  assert.equal(montenegroMidnight(2026, 12, 1).toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(montenegroMidnight(2026, 7, 1).toISOString(), "2026-06-30T22:00:00.000Z");
  // 24 Dec 2026 23:30 in Montenegro is still December, even though it is 22:30 UTC.
  const now = new Date("2026-12-24T22:30:00Z");
  assert.deepEqual(presetRange("this_month", now), { from: "2026-11-30T23:00:00.000Z", to: "2026-12-31T23:00:00.000Z" });
  assert.deepEqual(presetRange("last_month", now), { from: "2026-10-31T23:00:00.000Z", to: "2026-11-30T23:00:00.000Z" });
  assert.deepEqual(presetRange("this_year", now), { from: "2025-12-31T23:00:00.000Z", to: "2026-12-31T23:00:00.000Z" });
  assert.deepEqual(presetRange("all", now), { from: null, to: "2026-12-24T23:00:00.000Z" });
  // January: "last month" is December of the year before.
  assert.equal(presetRange("last_month", new Date("2027-01-05T10:00:00Z")).from, "2026-11-30T23:00:00.000Z");
  // 1 Jan 00:30 local is 31 Dec 23:30 UTC: already the new month.
  assert.equal(presetRange("this_month", new Date("2026-12-31T23:30:00Z")).from, "2026-12-31T23:00:00.000Z");
});

test("a custom period includes both chosen days", () => {
  assert.deepEqual(customRange("2026-12-01", "2026-12-24"), { from: "2026-11-30T23:00:00.000Z", to: "2026-12-24T23:00:00.000Z" });
  assert.deepEqual(customRange("2026-12-24", "2026-12-24"), { from: "2026-12-23T23:00:00.000Z", to: "2026-12-24T23:00:00.000Z" });
  assert.equal(customRange("2026-12-24", "2026-12-01"), null);
  assert.equal(customRange("", "2026-12-01"), null);
});

test("period, money and answer time read naturally", () => {
  assert.equal(periodText({ from: "2026-11-30T23:00:00.000Z", to: "2026-12-31T23:00:00.000Z" }, "ru"), "1 дек. 2026 г. – 31 дек. 2026 г.");
  assert.match(periodText({ from: null, to: "2026-12-24T23:00:00.000Z" }, "ru"), /^За всё время, по 24 дек\. 2026/);
  assert.equal(euros(5000).replace(/\s/g, " "), "50 €");
  assert.equal(euros(123450).replace(/\s/g, " "), "1 234,50 €");
  assert.equal(answerTimeText(30, "ru"), "30 мин");
  assert.equal(answerTimeText(135, "ru"), "2 ч 15 мин");
  assert.equal(answerTimeText(1620, "ru"), "1 д 3 ч");
  assert.equal(answerTimeText(null, "ru"), "—");
});

test("owners: problems first, in one short line", () => {
  const base: ReportOwner = {
    key: "1", name: "Марко", boats: 1, requests: 4, bookings: 1, answered: 2, noAnswer: 0, declined: 1,
    medianAnswerMinutes: 75, ownerCancellations: 0,
  };
  assert.deepEqual(ownerVerdict(base, "ru"), { tone: "good", text: "Отвечает вовремя" });
  assert.deepEqual(ownerVerdict({ ...base, noAnswer: 1, ownerCancellations: 2 }, "ru"), {
    tone: "bad",
    text: "Внимание: не ответил: 1, отменил брони: 2",
  });
  assert.equal(ownerVerdict({ ...base, answered: 0 }, "ru").tone, "neutral");
});

const row: ReportRow = {
  id: 1, reference: "SH-A050A90F", status: "confirmed", bookingMode: "request", createdAt: "2026-12-03T09:00:00.000Z",
  tripStart: "2027-06-01T08:00:00.000Z", tripEnd: "2027-06-01T14:00:00.000Z", guests: 4, boatDocumentId: "b",
  boatTitle: "Океанис 46", marina: "Бар", route: "Петровац", ownerKey: "2", ownerName: "Марко Петрович",
  totalCents: 55000, feeCents: 5000, ownerCashCents: 50000, currency: "EUR", feePaidCents: 5000,
  feePaidAt: "2026-12-03T12:00:00.000Z", paymentNeedsReview: false, refundStatus: "none", refundCompletedAt: null,
  cancellationReason: null, ownerDecision: "approved", ownerDecidedAt: "2026-12-03T11:00:00.000Z",
  createdInPeriod: true, paidInPeriod: true, refundedInPeriod: false,
};

test("the Excel file: Cyrillic mark, semicolons, decimal commas, Montenegro time", () => {
  const csv = reportCsv([row], "ru");
  assert.ok(csv.startsWith("\uFEFFНомер;Заявка создана;"));
  const line = csv.split("\r\n")[1];
  assert.equal(
    line,
    "SH-A050A90F;03.12.2026 10:00;01.06.2027 10:00;01.06.2027 16:00;Океанис 46;Бар;Петровац;Марко Петрович;4;по запросу;Подтверждено;550,00;50,00;500,00;EUR;да;03.12.2026 13:00;;;;одобрил;120"
  );
  const cancelled = reportCsv([{ ...row, status: "cancelled", cancellationReason: "owner", refundStatus: "completed" }], "ru").split("\r\n")[1];
  assert.match(cancelled, /;Отменено;.*;сделан;;владелец;одобрил;120$/);
  // Codes the site writes itself read as words, never as codes (seen in the staging file 24.12.2026).
  const byAdmin = reportCsv([{ ...row, status: "cancelled", cancellationReason: "admin_cancelled" }], "ru").split("\r\n")[1];
  assert.match(byAdmin, /;администратор;/);
  const byGuest = reportCsv([{ ...row, status: "cancelled", cancellationReason: "guest_cancelled_pre_trip" }], "ru").split("\r\n")[1];
  assert.match(byGuest, /;гость;/);
  const unknown = reportCsv([{ ...row, status: "cancelled", cancellationReason: "something_new" }], "ru").split("\r\n")[1];
  assert.match(unknown, /;не указано;/);
});

test("names from owners cannot run as formulas or break columns", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell("+382 67"), "'+382 67");
  assert.equal(csvCell("Лодка; люкс"), `"Лодка; люкс"`);
  assert.equal(csvCell(null), "");
});

test("file names say the period", () => {
  assert.equal(reportFileName({ from: "2026-11-30T23:00:00.000Z", to: "2026-12-31T23:00:00.000Z" }), "sharmar-report-2026-12-01-2026-12-31.csv");
  assert.equal(reportFileName({ from: null, to: "2026-12-24T23:00:00.000Z" }), "sharmar-report-all-2026-12-24.csv");
});
