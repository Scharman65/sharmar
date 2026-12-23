import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  TRIP_TOKEN_PATTERN,
  isTripView,
  tripActions,
  tripErrorText,
  tripFeeText,
  tripStateText,
  tripTexts,
  tripWhenText,
  type TripView,
} from "./tripConfirmation";

const view = (over: Partial<TripView> = {}): TripView => ({
  role: "guest",
  reference: "SH-ABCDEF12",
  boat_title: "Oceanis 46",
  location_name: "Budva",
  trip_start_utc: "2027-01-15T09:00:00.000Z",
  trip_end_utc: "2027-01-15T15:00:00.000Z",
  status: "upcoming",
  owner_response: null,
  guest_response: null,
  fee_amount: 50,
  currency: "EUR",
  lang: "ru",
  ...over,
});

test("buttons: confirmed may still change to problem/cancel; problem and cancel are final", () => {
  assert.deepEqual(tripActions(view()), ["confirm", "cancel"]);
  assert.deepEqual(tripActions(view({ guest_response: "confirmed" })), ["cancel"]);
  assert.deepEqual(tripActions(view({ guest_response: "cancelled", status: "cancelled" })), []);
  assert.deepEqual(tripActions(view({ role: "owner" })), ["confirm", "problem"]);
  assert.deepEqual(tripActions(view({ role: "owner", owner_response: "confirmed" })), ["problem"]);
  assert.deepEqual(tripActions(view({ role: "owner", owner_response: "problem" })), []);
  assert.deepEqual(tripActions(view({ status: "started" })), []);
  assert.deepEqual(tripActions(view({ status: "inactive" })), []);
});

test("state lines in Russian", () => {
  assert.equal(tripStateText(view(), "ru"), null);
  assert.match(tripStateText(view({ guest_response: "confirmed" }), "ru")!, /^Спасибо! Ждём вас/);
  assert.match(tripStateText(view({ status: "cancelled", guest_response: "cancelled" }), "ru")!, /^Поездка отменена/);
  assert.match(tripStateText(view({ role: "owner", owner_response: "problem" }), "ru")!, /Бронь пока не отменена/);
  assert.match(tripStateText(view({ status: "started" }), "ru")!, /уже началась/);
});

test("the cancel warning names the fee", () => {
  assert.equal(tripTexts("ru").cancelWarning(tripFeeText(view())), "Комиссия 50 EUR не возвращается. Отменить поездку?");
  assert.equal(tripFeeText(view({ fee_amount: null })), null);
  assert.match(tripTexts("ru").cancelWarning(null), /^Комиссия Sharmar не возвращается/);
});

test("errors are human text in every language, never codes", () => {
  for (const lang of ["ru", "me", "en"]) {
    for (const code of ["problem_note_required", "answer_already_final", "booking_not_active", "trip_already_started", "trip_not_found", "weird", null]) {
      const text = tripErrorText(lang, code);
      assert.ok(text.length > 5 && !/_/.test(text), `${lang}/${code}`);
    }
  }
});

test("all languages have the same texts", () => {
  const keys = (l: string) => Object.keys(tripTexts(l)).sort().join(",");
  assert.equal(keys("ru"), keys("en"));
  assert.equal(keys("me"), keys("en"));
  assert.equal(Object.keys(tripTexts("ru").errors).sort().join(), Object.keys(tripTexts("me").errors).sort().join());
});

test("token shape and payload guard", () => {
  assert.ok(TRIP_TOKEN_PATTERN.test("A".repeat(43)));
  assert.ok(!TRIP_TOKEN_PATTERN.test("short"));
  assert.ok(!TRIP_TOKEN_PATTERN.test("a".repeat(30) + "/.."));
  assert.ok(isTripView(view()));
  assert.ok(!isTripView({ role: "admin" }));
});

test("the page is not indexed and hides the link from other sites", () => {
  const page = readFileSync(new URL("../app/[lang]/trip/[token]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /referrer: "no-referrer"/);
  const route = readFileSync(new URL("../app/api/trip/[token]/route.ts", import.meta.url), "utf8");
  assert.match(route, /ownerInternalHeader\(\)/);
  assert.match(route, /\/api\/trip-confirmations\/\$\{encodeURIComponent\(token\)\}\/respond/);
});

test("the page shows the time like the e-mails: Montenegro time in words", () => {
  const s = "2026-12-24T09:00:00.000Z";
  const e = "2026-12-24T15:00:00.000Z";
  assert.match(tripWhenText(s, e, "ru"), /^четверг, 24 декабря 2026 г\., 10:00–16:00 \(время Черногории\)$/);
  assert.equal(tripWhenText(s, e, "en"), "Thursday, 24 December 2026, 10:00–16:00 (Montenegro time)");
  assert.match(tripWhenText(s, e, "me"), /24\. decembar 2026\..*10:00–16:00 \(crnogorsko vrijeme\)$/);
  // Summer time: UTC+2.
  assert.match(tripWhenText("2027-07-01T08:00:00Z", "2027-07-01T12:00:00Z", "en"), /10:00–14:00 \(Montenegro time\)$/);
  assert.equal(tripWhenText("bad", e, "ru"), "");
  const page = readFileSync(new URL("../app/[lang]/trip/[token]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /tripWhenText\(view\.trip_start_utc, view\.trip_end_utc, lang\)/);
  assert.doesNotMatch(page, /formatBookingRange/);
});
