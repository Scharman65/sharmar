import type { Lang } from "@/i18n";

export type AvailabilitySlot = {
  slot_start_utc: string;
  slot_end_utc: string;
};

export type AvailabilityResponse = {
  ok: true;
  boatId: number;
  listing_type: "rent" | "sale";
  timezone: string;
  from: string;
  to: string;
  stepMinutes: number;
  // ADR-0003 calendar window (absent from older CMS builds).
  booking_mode?: "instant" | "request";
  lead_hours?: number;
  window?: {
    today: string;
    max_date: string;
    horizon_days: number;
  };
  data: AvailabilitySlot[];
};

function isoDateUTC(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function endOfMonthUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
}

// Same-origin URL the browser uses to load another month (proxied to the CMS by app/api/availability).
export function availabilityMonthUrl(boatId: number, from: string, to: string): string {
  const qs = new URLSearchParams({ from, to });
  return `/api/availability/${encodeURIComponent(String(boatId))}?${qs.toString()}`;
}

export function parseAvailabilityResponse(json: unknown): AvailabilityResponse | null {
  if (typeof json !== "object" || json === null || !("ok" in json) || (json as { ok?: unknown }).ok !== true) {
    return null;
  }
  const response = json as AvailabilityResponse;
  const nowMs = Date.now();
  return {
    ...response,
    data: Array.isArray(response.data)
      ? response.data.filter((slot) => {
          const startMs = Date.parse(slot.slot_start_utc);
          return Number.isFinite(startMs) && startMs > nowMs;
        })
      : [],
  };
}

function getApiBaseUrl(): string {
  const v = process.env.NEXT_PUBLIC_STRAPI_URL || process.env.STRAPI_URL || "";
  if (v) return v.replace(/\/+$/, "");
  return "https://api.sharmar.me";
}

export type FetchAvailabilityOpts = {
  from?: string;
  to?: string;
  stepMinutes?: number;
};

export async function fetchAvailability(
  lang: Lang,
  boatId: number,
  opts: FetchAvailabilityOpts = {}
): Promise<AvailabilityResponse | null> {
  if (!Number.isFinite(boatId) || boatId <= 0) return null;

  const stepMinutes = opts.stepMinutes ?? 60;

  // Default: the rest of the current month. The calendar pages through later months itself;
  // the CMS clamps every range to [today, today + booking horizon] in the boat's time zone.
  const today = new Date();
  const from = opts.from ?? isoDateUTC(today);
  const to = opts.to ?? isoDateUTC(endOfMonthUTC(today));

  const base = getApiBaseUrl();
  const url =
    `${base}/api/availability/${boatId}` +
    `?from=${encodeURIComponent(from)}` +
    `&to=${encodeURIComponent(to)}` +
    `&step=${encodeURIComponent(String(stepMinutes))}`;

  const res = await fetch(url, {
    method: "GET",
    headers: {
      "accept": "application/json",
      "accept-language": lang,
    },
    cache: "no-store",
  });

  if (!res.ok) return null;

  const json: unknown = await res.json();
  return parseAvailabilityResponse(json);
}
