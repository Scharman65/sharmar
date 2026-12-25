import assert from "node:assert/strict";
import test from "node:test";

import { validateRouteGuestLimit } from "./ownerExperienceCapacity.ts";

test("missing maxGuests takes the boat capacity (the owner form has no such field)", () => {
  for (const missing of [null, undefined, "", "  "]) {
    assert.deepEqual(validateRouteGuestLimit(missing, 8), { ok: true, maxGuests: 8, boatCapacity: 8 });
  }
});

test("rejects an explicit invalid maxGuests", () => {
  for (const bad of [0, -2, 2.5, "abc"]) {
    assert.deepEqual(validateRouteGuestLimit(bad, 8), { ok: false, error: "maxGuests is invalid" });
  }
});

test("missing maxGuests still needs a configured boat capacity", () => {
  assert.deepEqual(validateRouteGuestLimit(null, null), {
    ok: false,
    error: "Boat capacity must be configured before saving routes",
  });
});

test("requires configured boat capacity", () => {
  assert.deepEqual(validateRouteGuestLimit(3, null), {
    ok: false,
    error: "Boat capacity must be configured before saving routes",
  });
});

test("rejects route limit above boat capacity", () => {
  assert.deepEqual(validateRouteGuestLimit(8, 3), {
    ok: false,
    error: "maxGuests cannot exceed boat capacity (3)",
  });
});

test("accepts route limit equal to boat capacity", () => {
  assert.deepEqual(validateRouteGuestLimit(3, 3), {
    ok: true,
    maxGuests: 3,
    boatCapacity: 3,
  });
});

test("accepts route limit below boat capacity", () => {
  assert.deepEqual(validateRouteGuestLimit("6", "8"), {
    ok: true,
    maxGuests: 6,
    boatCapacity: 8,
  });
});
