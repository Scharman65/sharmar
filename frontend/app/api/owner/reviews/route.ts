// Guest reviews (stage E): the owner's cabinet lists the reviews of his boats (hidden ones marked).
import { NextRequest, NextResponse } from "next/server";
import { getOwnerInternalToken } from "@/lib/auth/ownerInternalAuth";
import { NO_STORE_HEADERS, getAuthenticatedOwner, jsonError, strapiFetchJson } from "@/lib/auth/ownerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const owner = await getAuthenticatedOwner(req);
  if (!owner.ok) return jsonError(owner.code, owner.status);
  const token = getOwnerInternalToken();
  if (!token) return jsonError("owner_reviews_unavailable", 503);
  const res = await strapiFetchJson(`/api/owner/reviews?user_id=${owner.auth.owner.id}`, { method: "GET" }, token);
  if (!res.ok) return jsonError("owner_reviews_unavailable", res.status >= 500 ? 502 : res.status);
  return NextResponse.json(res.json, { headers: NO_STORE_HEADERS });
}
