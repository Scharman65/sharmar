import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { catalogUnits, localizedBoatType } from "./boatLabels.ts";

// Catalog wording found on staging 20.12.2026: boat type and price unit were in English on RU/ME pages,
// the boat page said "Не нужны · Доступен" without saying what, the number under a calendar date had no
// explanation, and a taken time was reported as "(OCCUPIED)".
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");

test("boat type is translated", () => {
  assert.equal(localizedBoatType("Sailboat", "ru"), "Парусная яхта");
  assert.equal(localizedBoatType("Motorboat", "me"), "Motorna jahta");
  assert.equal(localizedBoatType("Catamaran", "en"), "Catamaran");
  assert.equal(localizedBoatType("", "ru"), "—");
  assert.equal(localizedBoatType("Gulet", "ru"), "Gulet");
});

test("price and spec units follow the page language", () => {
  assert.deepEqual(catalogUnits("ru"), { perDay: "/ день", perHour: "/ час", perWeek: "/ неделя", meters: "м", horsepower: "л. с." });
  assert.equal(catalogUnits("me").perDay, "/ dan");
  assert.equal(catalogUnits("en").perDay, "/ day");
  const specs = read("components", "boat", "BoatCardSpecs.tsx");
  assert.doesNotMatch(specs, /\/ day`|\/ hour`| hp`| m`/);
});

test("every catalog list passes the language to the card and translates the boat type", () => {
  const lists = [
    ["app", "[lang]", "boats", "page.tsx"],
    ["app", "[lang]", "rent", "motor", "page.tsx"],
    ["app", "[lang]", "rent", "sail", "page.tsx"],
    ["app", "[lang]", "sale", "motor", "page.tsx"],
    ["app", "[lang]", "sale", "sail", "page.tsx"],
    ["app", "[lang]", "city", "[slug]", "rent", "[type]", "page.tsx"],
    ["components", "homepage", "FeaturedYachts.tsx"],
  ];
  for (const parts of lists) {
    const src = read(...parts);
    assert.match(src, /<BoatCardSpecs boat=\{\w+\} lang=\{[^}]+\} \/>/, parts.join("/"));
    assert.doesNotMatch(src, /\.boat_type \?\? "—"/, parts.join("/"));
  }
  for (const parts of [["app", "[lang]", "rent", "catamaran", "page.tsx"], ["app", "[lang]", "marina", "[slug]", "page.tsx"]]) {
    assert.doesNotMatch(read(...parts), /\} \/ (day|hour|week)/, parts.join("/"));
  }
});

test("the boat page names what 'not required' and 'available' refer to", () => {
  const page = read("app", "[lang]", "boats", "[slug]", "page.tsx");
  assert.match(page, /\{tr\.boat\.license\}:\{" "\}/);
  assert.match(page, /\{tr\.boat\.skipper\}:\{" "\}/);
});

test("the calendar explains the number under a date in every language", () => {
  const cal = read("components", "boat", "AvailabilityCalendar.tsx");
  const hints = [...cal.matchAll(/startsHint: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(hints.length, 3);
  assert.ok(hints.some((h) => h.startsWith("Число под датой")));
  assert.match(cal, /groups\.length \? <p className="step-note">\{copy\.startsHint\}<\/p> : null/);
});

test("a taken time is reported in plain words, without the technical code", () => {
  const page = read("app", "[lang]", "request", "page.tsx");
  assert.doesNotMatch(page, /\(\$\{holdError\}\)/);
  assert.match(page, /slotJustTaken: "Это время только что заняли\."/);
  assert.match(page, /holdError === "OCCUPIED" \? copy\.slotJustTaken : copy\.selectedSlotUnavailable/);
  assert.doesNotMatch(page, /слот/);
});
