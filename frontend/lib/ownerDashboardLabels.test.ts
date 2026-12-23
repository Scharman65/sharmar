import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { hoursText, listingTypeLabel, ownerDateTimeText, priceText, routeHoursText, routePriceLabel } from "./ownerDashboardLabels.ts";

// Owner cabinet wording found on staging 23.12.2026: "rent", "8 h", a raw ISO timestamp,
// "Бронирование: Бронирование включено", "Цена/час: — EUR", and a closed-time error that stayed
// on screen while the owner typed new values.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dashboard = readFileSync(join(root, "app", "[lang]", "owner-dashboard", "OwnerDashboardClient.tsx"), "utf8");

test("listing type and minimum hours are in the owner's language", () => {
  assert.equal(listingTypeLabel("rent", "ru"), "аренда");
  assert.equal(listingTypeLabel("sale", "me"), "prodaja");
  assert.equal(listingTypeLabel("RENT", "en"), "rent");
  assert.equal(listingTypeLabel(null, "ru"), "—");
  assert.equal(hoursText(8, "ru"), "8 ч");
  assert.equal(hoursText(8, "en"), "8 h");
  assert.equal(hoursText(null, "ru"), "1 ч");
});

test("dates are shown in Montenegro time, not as a raw timestamp", () => {
  assert.match(ownerDateTimeText("2026-07-25T21:21:01.211Z", "ru"), /^25 июл\.? 2026( г\.)?, 23:21$/);
  assert.equal(ownerDateTimeText("2027-01-28T08:00:00Z", "en"), "28 Jan 2027, 09:00");
  assert.equal(ownerDateTimeText("not a date", "ru"), "not a date");
  assert.equal(ownerDateTimeText(null, "ru"), "—");
});

test("a missing price is a plain dash, never '— EUR'", () => {
  assert.equal(priceText(650, "EUR"), "650 EUR");
  assert.equal(priceText(null, "EUR"), "—");
  assert.equal(priceText(undefined, undefined), "—");
  assert.equal(priceText("1200", null), "1200 EUR");
});

test("the boat card uses the labels and does not repeat 'Booking'", () => {
  assert.match(dashboard, /listingTypeLabel\(boat\.listing_type, lang\)/);
  assert.match(dashboard, /hoursText\(boat\.min_rental_hours, lang\)/);
  assert.match(dashboard, /ownerDateTimeText\(boat\.submitted_for_review_at, lang\)/);
  assert.equal((dashboard.match(/priceText\(boat\.price_per_(hour|day|week), boat\.currency\)/g) || []).length, 3);
  assert.doesNotMatch(dashboard, /\{copy\.booking\}: \{boat\.booking_enabled/);
  assert.doesNotMatch(dashboard, /\?\? "—"\} \{boat\.currency/);
});

test("editing the closed-time form clears the previous error", () => {
  assert.match(dashboard, /const clearBlackoutError = \(boatId: number\) =>/);
  // Every field of the form (two dates, two times, reason) clears it before updating its value.
  assert.equal((dashboard.match(/clearBlackoutError\(Number\(boat\.id\)\);\s*setBlackoutForm\(/g) || []).length, 5);
});

// Found on staging 23.12.2026: the route list showed "6h" and "Цена owner" in the Russian cabinet,
// and the owner page and booking summaries showed "Beneteau oceanis 46." with the owner's trailing dot.
test("route length and prices are in the owner's language", () => {
  assert.equal(routeHoursText(6, "ru"), "6 ч");
  assert.equal(routeHoursText("8", "me"), "8 h");
  assert.equal(routeHoursText(null, "ru"), "—");
  assert.equal(routeHoursText("", "ru"), "—");
  assert.equal(routePriceLabel("own", "ru"), "Ваша цена");
  assert.equal(routePriceLabel("guest", "ru"), "Цена для гостя");
  assert.equal(routePriceLabel("ownPlaceholder", "en"), "Your price, EUR");
  assert.doesNotMatch(dashboard, /Цена owner|Owner price|\}h ·/);
  assert.match(dashboard, /routeHoursText\(experience\.duration_hours, lang\)/);
});

test("booking summaries show the boat title without the owner's trailing dot", () => {
  const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");
  assert.match(read("app", "[lang]", "owner", "[token]", "page.tsx"), /displayBoatTitle\(textValue\(br\?\.boat\?\.title\)/);
  assert.match(read("app", "[lang]", "request", "page.tsx"), /displayBoatTitle\(sp\.get\("title"\)/);
  assert.match(read("components", "boat", "AvailabilityCalendar.tsx"), /<b>\{displayBoatTitle\(boat\.title \?\? slug\)\}<\/b>/);
  assert.match(read("app", "[lang]", "payments", "[public_token]", "page.tsx"), /displayBoatTitle\(textValue\(intent/);
});
