import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { bookingApprovedCustomerEmail, bookingCustomerRequestEmail, bookingDeclinedCustomerEmail } from "../app/lib/emailTemplates.ts";
import {
  bookableMonthRange,
  isIsoDate,
  lastDayOfMonth,
  monthGrid,
  monthLabel,
  shiftMonth,
  weekdayLabels,
} from "./bookingCalendar.ts";
import { bookingReference, displayBoatTitle } from "./bookingReference.ts";
import { formatBookingRange } from "./bookingTime.ts";
import { paymentErrorText } from "./paymentErrors.ts";
import { bookingModeFromParam, formatRequestDate, requestModeCopy } from "./requestModeCopy.ts";
import { buildBookingRequestParams } from "./bookingSelection.ts";

// ADR-0003 package 2b: booking calendar window, request-mode wording, one request number,
// guest language, readable payment errors.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");
const TOKEN = "ffa47a4f-1b52-4e25-a2b7-c79f2b39d525";

test("month grid: Monday first, padded weeks, correct month lengths", () => {
  const dec = monthGrid("2026-12");
  // 1 December 2026 is a Tuesday.
  assert.equal(dec[0][0], null);
  assert.deepEqual(dec[0][1], { date: "2026-12-01", day: 1 });
  assert.ok(dec.every((week) => week.length === 7));
  assert.equal(dec.flat().filter(Boolean).length, 31);
  assert.equal(monthGrid("2028-02").flat().filter(Boolean).length, 29);
  assert.equal(lastDayOfMonth("2027-02"), "2027-02-28");
});

test("month paging crosses years and the bookable range is clamped to [today, max date]", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  assert.deepEqual(bookableMonthRange("2026-12", "2026-12-18", "2027-12-18"), { from: "2026-12-18", to: "2026-12-31" });
  assert.deepEqual(bookableMonthRange("2027-03", "2026-12-18", "2027-12-18"), { from: "2027-03-01", to: "2027-03-31" });
  assert.deepEqual(bookableMonthRange("2027-12", "2026-12-18", "2027-12-18"), { from: "2027-12-01", to: "2027-12-18" });
  assert.equal(bookableMonthRange("2028-01", "2026-12-18", "2027-12-18"), null);
  assert.equal(bookableMonthRange("2026-11", "2026-12-18", "2027-12-18"), null);
});

test("calendar labels and date validation", () => {
  assert.equal(monthLabel("2027-01", "ru"), "Январь 2027 г.");
  assert.equal(monthLabel("2027-01", "en"), "January 2027");
  assert.equal(weekdayLabels("en")[0], "Mon");
  assert.equal(weekdayLabels("en").length, 7);
  assert.equal(isIsoDate("2027-02-29"), false);
  assert.equal(isIsoDate("2028-02-29"), true);
  assert.equal(isIsoDate("2027-1-01"), false);
  assert.equal(isIsoDate(null), false);
});

test("one short request number, derived from the public token", () => {
  assert.equal(bookingReference(TOKEN), "SH-FFA47A4F");
  assert.equal(bookingReference("not-a-token"), "");
  assert.equal(bookingReference(null), "");
  assert.equal(displayBoatTitle("Beneteau oceanis 46."), "Beneteau oceanis 46");
  assert.equal(displayBoatTitle("  Bali 4.2 "), "Bali 4.2");
  assert.equal(displayBoatTitle("Lagoon 42..."), "Lagoon 42");
});

test("one-day trips show the date once, with the time zone", () => {
  assert.equal(
    formatBookingRange("2026-12-31T08:00:00.000Z", "2026-12-31T14:00:00.000Z", "en"),
    "31 December 2026, 09:00–15:00 (Europe/Podgorica)"
  );
  assert.equal(
    formatBookingRange("2026-12-31T08:00:00.000Z", "2026-12-31T14:00:00.000Z", "ru"),
    "31 декабря 2026 г., 09:00–15:00 (Europe/Podgorica)"
  );
  assert.match(formatBookingRange("2026-12-31T08:00:00.000Z", "2027-01-01T14:00:00.000Z", "en"), / – /);
  assert.equal(formatBookingRange(null, null, "en"), "");
});

test("guest emails: short number, no double full stop", () => {
  const approved = bookingApprovedCustomerEmail({
    locale: "ru",
    boatTitle: "Beneteau oceanis 46.",
    customerName: "Гость",
    start: "s",
    end: "e",
    publicToken: TOKEN,
    paymentUrl: `https://example.test/ru/payments/${TOKEN}`,
    paymentDeadline: "19 декабря 2026 г. в 05:54 (Europe/Podgorica)",
    ownerAmount: 500,
    marketplaceFeeAmount: 50,
    customerTotalAmount: 550,
    currency: "EUR",
  } as Parameters<typeof bookingApprovedCustomerEmail>[0]);
  assert.match(approved.text, /Номер заявки: SH-FFA47A4F/);
  assert.doesNotMatch(approved.text, new RegExp(`Номер заявки: ${TOKEN}`));
  assert.doesNotMatch(approved.text, /46\.\./);
  assert.match(approved.subject, /Beneteau oceanis 46$/);
  // The payment link keeps the full token.
  assert.match(approved.text, new RegExp(TOKEN));

  const received = bookingCustomerRequestEmail({
    locale: "en",
    boatTitle: "Beneteau oceanis 46.",
    customerName: "Guest",
    start: "s",
    end: "e",
    bookingMode: "request",
    deadline: "d",
    publicToken: TOKEN,
  } as Parameters<typeof bookingCustomerRequestEmail>[0]);
  assert.doesNotMatch(received.text, /46\.\./);
  assert.match(received.text, /SH-FFA47A4F/);
});

test("request mode wording never promises an immediate payment", () => {
  assert.equal(bookingModeFromParam(null), "request");
  assert.equal(bookingModeFromParam("bogus"), "request");
  assert.equal(bookingModeFromParam("instant"), "instant");
  for (const lang of ["en", "ru", "me"] as const) {
    const copy = requestModeCopy(lang);
    assert.doesNotMatch(copy.continueAuthorization, /оплат|pay|plat/i, lang);
  }
  assert.equal(requestModeCopy("ru").continueAuthorization, "Отправить заявку владельцу");

  const href = buildBookingRequestParams({
    lang: "ru",
    boatId: 13,
    boatSlug: "b",
    boatTitle: "B",
    route: { id: 1, title: "R", duration_hours: 6 } as Parameters<typeof buildBookingRequestParams>[0]["route"],
    slotRange: { slot_start_utc: "2027-01-10T08:00:00.000Z", slot_end_utc: "2027-01-10T14:00:00.000Z" },
    mode: "request",
  });
  assert.match(href, /[?&]mode=request(&|$)/);

  const page = read("app/[lang]/request/page.tsx");
  assert.match(page, /bookingMode === "request" \? \{ \.\.\.requestCopy\(lang\), \.\.\.requestModeCopy\(lang\) \}/);
  assert.match(page, /guestLocale: lang,/);
  const calendar = read("components/boat/AvailabilityCalendar.tsx");
  assert.match(calendar, /mode: bookingMode,/);
  assert.match(calendar, /bookingMode === "request" \? copy\.noPaymentRequest : copy\.noPayment/);
});

test("guest emails follow the guest's language, not the owner's page", () => {
  const ownerActions = read("app/api/owner-actions/[token]/[action]/route.ts");
  assert.match(ownerActions, /const guestLocale = customerNotificationPayload\.guestLocale \?\? "en";/);
  assert.doesNotMatch(ownerActions, /emailLocaleFromRequest/);
  assert.match(ownerActions, /qs\.append\("fields\[9\]", "guest_locale"\);/);

  const requestRoute = read("app/api/request/route.ts");
  const customerBlock = requestRoute.slice(requestRoute.indexOf("bookingCustomerRequestEmail({"));
  assert.match(customerBlock.slice(0, 900), /locale: guestLocale,/);
  assert.doesNotMatch(customerBlock.slice(0, 900), /emailLocale/);
});

test("owner page: decision buttons only while a decision is possible, short number, local time with zone", () => {
  const actions = read("app/[lang]/owner/[token]/OwnerActions.tsx");
  assert.match(actions, /\{canConfirm \? \(/);
  assert.match(actions, /\{canDecline \? \(/);
  const page = read("app/[lang]/owner/[token]/page.tsx");
  assert.match(page, /\{refLabel\}: <b>\{bookingReference\(publicToken\)\}<\/b>/);
  assert.doesNotMatch(page, /\{refLabel\}: <b>\{token\}<\/b>/);
  assert.match(page, /formatBookingRange\(start, end, lang, bookingTimeZone\(\)\)/);
  assert.match(page, /c\.awaitingPaymentNote/);
});

test("payment errors are explained in words; the code stays small for support", () => {
  assert.equal(paymentErrorText("ru", "payments_disabled").title, "Онлайн-оплата временно недоступна");
  assert.equal(paymentErrorText("en", "owner_approval_required").title, "The owner has not decided yet");
  assert.equal(paymentErrorText("ru", "booking_not_payable", "payment_expired").title, "Срок оплаты истёк");
  assert.equal(paymentErrorText("en", "booking_not_payable", "confirmed").title, "The fee is already paid");
  assert.equal(paymentErrorText("en", "booking_not_payable", "declined").title, "This request is closed");
  assert.equal(paymentErrorText("me", "dodo_checkout_failed", "approved_awaiting_payment").title, "Plaćanje nije moguće otvoriti");
  const page = read("app/[lang]/payments/[public_token]/page.tsx");
  assert.match(page, /paymentErrorText\(lang, err, errStatus \?\? summary\?\.status\)\.title/);
  assert.match(page, /<b>\{bookingReference\(publicToken\) \|\| '—'\}<\/b>/);
});

test("availability proxy validates the range before calling the CMS", () => {
  const route = read("app/api/availability/[boatId]/route.ts");
  assert.match(route, /if \(!isIsoDate\(from\) \|\| !isIsoDate\(to\) \|\| to < from\)/);
  assert.match(route, /cache: "no-store"/);
});

test("request mode: received email and form say the fee is paid after approval, not now", () => {
  const mail = bookingCustomerRequestEmail({
    locale: "ru",
    boatTitle: "Beneteau oceanis 46.",
    customerName: "Гость",
    start: "s",
    end: "e",
    bookingMode: "request",
    deadline: "d",
    publicToken: TOKEN,
    ownerAmount: 650,
    marketplaceFeeAmount: 65,
    customerTotalAmount: 715,
    currency: "EUR",
  } as Parameters<typeof bookingCustomerRequestEmail>[0]);
  assert.match(mail.text, /Оплатить онлайн после одобрения: 65/);
  assert.doesNotMatch(mail.text, /Оплатить сейчас онлайн/);
  assert.doesNotMatch(mail.text, /Сейчас вы оплачиваете/);
  assert.doesNotMatch(mail.html, /Оплатить сейчас онлайн/);

  const instant = bookingCustomerRequestEmail({
    locale: "ru",
    boatTitle: "B",
    customerName: "Гость",
    start: "s",
    end: "e",
    bookingMode: "instant",
    deadline: "d",
    publicToken: TOKEN,
    ownerAmount: 650,
    marketplaceFeeAmount: 65,
    customerTotalAmount: 715,
    currency: "EUR",
  } as Parameters<typeof bookingCustomerRequestEmail>[0]);
  assert.match(instant.text, /Оплатить сейчас онлайн: 65/);

  for (const lang of ["en", "ru", "me"] as const) {
    assert.doesNotMatch(requestModeCopy(lang).splitPaymentText, /^(Сейчас|Sada)|online now/, lang);
  }
});

test("request form shows the date in words", () => {
  assert.equal(formatRequestDate("2027-10-15", "ru"), "15 октября 2027 г.");
  assert.equal(formatRequestDate("2027-10-15", "en"), "15 October 2027");
  assert.equal(formatRequestDate("2027-02-31", "en"), "2027-02-31");
  assert.match(read("app/[lang]/request/page.tsx"), /value: date \? formatRequestDate\(date, lang\) : "—"/);
});

test("declined email: no payment lines, says nothing was charged, links to other boats", () => {
  const mail = bookingDeclinedCustomerEmail({
    locale: "ru",
    boatTitle: "Beneteau oceanis 46.",
    customerName: "Гость",
    start: "s",
    end: "e",
    publicToken: TOKEN,
    browseUrl: "https://example.test/ru/boats",
    ownerAmount: 500,
    marketplaceFeeAmount: 50,
    customerTotalAmount: 550,
    currency: "EUR",
  } as Parameters<typeof bookingDeclinedCustomerEmail>[0]);
  assert.match(mail.text, /отклонена/);
  assert.match(mail.text, /Вы ничего не оплачивали, списаний не было\./);
  assert.match(mail.text, /Выбрать другую дату или лодку: https:\/\/example\.test\/ru\/boats/);
  assert.doesNotMatch(mail.text, /Оплатить|Комиссия|550 EUR/);
  assert.doesNotMatch(mail.html, /Оплатить|Комиссия/);
  assert.match(mail.html, /<a href="https:\/\/example\.test\/ru\/boats">/);
  assert.match(mail.text, /SH-FFA47A4F/);
  const route = read("app/api/owner-actions/[token]/[action]/route.ts");
  assert.match(route, /bookingDeclinedCustomerEmail\(\{ \.\.\.common, browseUrl: `\$\{origin\}\/\$\{locale\}\/boats` \}\)/);
});

test("boat page date label includes the year", () => {
  assert.match(read("components/boat/AvailabilityCalendar.tsx"), /day: "numeric",\n\s+\/\/ Bookings reach a year ahead, so the year is part of the date\.\n\s+year: "numeric",/);
});
