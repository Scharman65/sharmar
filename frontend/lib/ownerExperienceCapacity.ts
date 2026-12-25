export type RouteGuestLimitValidation =
  | { ok: true; maxGuests: number; boatCapacity: number }
  | { ok: false; error: string };

function finiteInteger(value: unknown): number | null {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;

  return Number.isInteger(parsed) && Number.isFinite(parsed)
    ? parsed
    : null;
}

function isMissing(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && !value.trim());
}

// Route guest limit. The owner form has no separate field: by product decision a route
// takes the boat's capacity. An explicit value is still accepted when it fits the boat.
export function validateRouteGuestLimit(
  maxGuestsValue: unknown,
  boatCapacityValue: unknown
): RouteGuestLimitValidation {
  const boatCapacity = finiteInteger(boatCapacityValue);
  if (boatCapacity === null || boatCapacity < 1) {
    return {
      ok: false,
      error: "Boat capacity must be configured before saving routes",
    };
  }

  if (isMissing(maxGuestsValue)) {
    return { ok: true, maxGuests: boatCapacity, boatCapacity };
  }

  const maxGuests = finiteInteger(maxGuestsValue);
  if (maxGuests === null || maxGuests < 1) {
    return { ok: false, error: "maxGuests is invalid" };
  }

  if (maxGuests > boatCapacity) {
    return {
      ok: false,
      error: `maxGuests cannot exceed boat capacity (${boatCapacity})`,
    };
  }

  return { ok: true, maxGuests, boatCapacity };
}
