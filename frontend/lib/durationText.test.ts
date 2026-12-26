import test from "node:test";
import assert from "node:assert/strict";

import { durationText } from "./durationText.ts";

test("russian hours take the right plural form", () => {
  assert.equal(durationText(1, "ru"), "1 час");
  assert.equal(durationText(2, "ru"), "2 часа");
  assert.equal(durationText(4, "ru"), "4 часа");
  assert.equal(durationText(5, "ru"), "5 часов");
  assert.equal(durationText(11, "ru"), "11 часов");
  assert.equal(durationText(12, "ru"), "12 часов");
  assert.equal(durationText(21, "ru"), "21 час");
  assert.equal(durationText(22, "ru"), "22 часа");
  assert.equal(durationText(1.5, "ru"), "1,5 часа");
});

test("montenegrin and english hours", () => {
  assert.equal(durationText(1, "me"), "1 sat");
  assert.equal(durationText(3, "me"), "3 sata");
  assert.equal(durationText(8, "me"), "8 sati");
  assert.equal(durationText(1, "en"), "1 hour");
  assert.equal(durationText(2, "en"), "2 hours");
  assert.equal(durationText("6", "en"), "6 hours");
});

test("missing or broken values give an empty text", () => {
  assert.equal(durationText(null, "ru"), "");
  assert.equal(durationText(0, "ru"), "");
  assert.equal(durationText("abc", "en"), "");
});
