// Guest reviews (stage E): the owner answers a review of his boat once; the CMS refuses a second answer.
import { NextRequest, NextResponse } from "next/server";
import { getOwnerInternalToken } from "@/lib/auth/ownerInternalAuth";
import { NO_STORE_HEADERS, getAuthenticatedOwner, jsonError, strapiFetchJson } from "@/lib/auth/ownerApi";
import { sameOriginRequest } from "@/lib/adminSession";
import { REPLY_MAX } from "@/lib/reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOriginRequest(req)) return jsonError("csrf_check_failed", 403);
  const owner = await getAuthenticatedOwner(req);
  if (!owner.ok) return jsonError(owner.code, owner.status);
  const { id } = await ctx.params;
  const reviewId = Number(id);
  if (!Number.isInteger(reviewId) || reviewId <= 0) return jsonError("review_not_found", 404);
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.slice(0, REPLY_MAX) : "";
  if (text.trim().length < 2) return jsonError("reply_required", 400);
  const token = getOwnerInternalToken();
  if (!token) return jsonError("owner_reviews_unavailable", 503);
  const res = await strapiFetchJson(
    `/api/owner/reviews/${reviewId}/reply`,
    { method: "POST", body: JSON.stringify({ user_id: owner.auth.owner.id, text }) },
    token
  );
  return NextResponse.json(res.json, { status: res.status, headers: NO_STORE_HEADERS });
}
