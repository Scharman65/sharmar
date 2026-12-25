// Guest reviews (stage E): the review page posts here; the CMS checks the signed link and saves one review per trip.
import { NextRequest, NextResponse } from "next/server";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";
import { sameOriginRequest } from "@/lib/adminSession";
import { REVIEW_BODY_MAX, REVIEW_TOKEN } from "@/lib/reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(status: number, body: unknown) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!REVIEW_TOKEN.test(String(token || ""))) return json(404, { ok: false, code: "review_link_invalid" });
  if (!sameOriginRequest(req)) return json(403, { ok: false, code: "csrf_check_failed" });

  const body = (await req.json().catch(() => null)) as { rating?: unknown; body?: unknown } | null;
  const rating = Number(body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json(400, { ok: false, code: "rating_required" });
  const text = typeof body?.body === "string" ? body.body.slice(0, REVIEW_BODY_MAX) : "";

  const base = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
  const auth = ownerInternalHeader();
  if (!base || !auth) return json(503, { ok: false, code: "review_service_unavailable" });
  try {
    const res = await fetch(`${base}/api/reviews/invite/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify({ rating, body: text }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return json(502, { ok: false, code: "review_service_unavailable" });
    return json(res.status, data);
  } catch {
    return json(502, { ok: false, code: "review_service_unavailable" });
  }
}
