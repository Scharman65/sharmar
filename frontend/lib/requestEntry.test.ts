import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 26.12.2026: the top "send request" button of a rental opened the form without a route, so it had no price and
// could not be sent. Rentals now go to the booking steps; a form opened without a route says what to do.
const boatPage = readFileSync(new URL("../app/[lang]/boats/[slug]/page.tsx", import.meta.url), "utf8");
const requestPage = readFileSync(new URL("../app/[lang]/request/page.tsx", import.meta.url), "utf8");
const calendar = readFileSync(new URL("../components/boat/AvailabilityCalendar.tsx", import.meta.url), "utf8");

test("the top button of a rental leads to the booking steps, a sale keeps the request form", () => {
  assert.match(boatPage, /listing_type === "sale" \? `\/\$\{lang\}\/request\?\$\{requestParams\.toString\(\)\}` : "#booking-flow"/);
  assert.match(calendar, /<section id="booking-flow"/);
});

test("a form opened without a route or time sends the guest back to the steps", () => {
  assert.match(requestPage, /!hasExperience \|\| !hasHoldSlot \? \(/);
  assert.match(requestPage, /Сначала выберите маршрут, дату и время/);
  assert.match(requestPage, /Prvo izaberite rutu, datum i vrijeme/);
  assert.match(requestPage, /First choose a route, a date and a time/);
  assert.match(requestPage, /boats\/\$\{encodeURIComponent\(boatSlug\)\}#booking-flow/);
});
