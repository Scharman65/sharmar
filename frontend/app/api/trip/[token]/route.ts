// Pre-trip confirmation (D6): the page's buttons post here; the CMS checks the link and applies the answer.
import { NextRequest, NextResponse } from "next/server";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";
import { TRIP_NOTE_MAX, TRIP_TOKEN_PATTERN } from "@/lib/tripConfirmation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(status: number, body: unknown) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

function strapiBase(): string {
  return (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!TRIP_TOKEN_PATTERN.test(String(token || ""))) return json(404, { ok: false, error: "trip_not_found" });

  const body = (await req.json().catch(() => null)) as { action?: unknown; note?: unknown } | null;
  const action = typeof body?.action === "string" ? body.action : "";
  if (!["confirm", "problem", "cancel"].includes(action)) return json(400, { ok: false, error: "invalid_action" });
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, TRIP_NOTE_MAX) : undefined;

  const base = strapiBase();
  const auth = ownerInternalHeader();
  if (!base || !auth) return json(503, { ok: false, error: "trip_service_unavailable" });

  try {
    const res = await fetch(`${base}/api/trip-confirmations/${encodeURIComponent(token)}/respond`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify({ action, ...(note !== undefined ? { note } : {}) }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return json(502, { ok: false, error: "trip_service_unavailable" });
    return json(res.status, data);
  } catch {
    return json(502, { ok: false, error: "trip_service_unavailable" });
  }
}
