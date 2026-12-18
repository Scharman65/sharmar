import { NextResponse } from "next/server";
import { isIsoDate } from "@/lib/bookingCalendar";

// Browser -> CMS availability for one calendar page (a month). Public data; the CMS validates the
// range again, clamps it to the booking window and limits it to 62 days.
type RouteCtx = { params: Promise<{ boatId: string }> };

function json(status: number, body: unknown) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request, ctx: RouteCtx) {
  const { boatId } = await ctx.params;
  const id = Number.parseInt(String(boatId || ""), 10);
  if (!Number.isSafeInteger(id) || id <= 0) return json(400, { ok: false, code: "invalid_boat" });

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return json(400, { ok: false, code: "invalid_range" });

  const base = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "https://api.sharmar.me").replace(/\/+$/, "");
  const qs = new URLSearchParams({ from, to, step: "60" });

  try {
    const res = await fetch(`${base}/api/availability/${id}?${qs.toString()}`, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok || !body || typeof body !== "object") {
      return json(res.ok ? 502 : res.status, { ok: false, code: "availability_unavailable" });
    }
    return json(200, body);
  } catch (err) {
    console.error("AVAILABILITY_PROXY_ERROR", err);
    return json(502, { ok: false, code: "availability_unavailable" });
  }
}
