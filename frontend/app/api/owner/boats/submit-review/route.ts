import { getOwnerInternalToken } from "@/lib/auth/ownerInternalAuth";
import { NextRequest, NextResponse } from "next/server";
import { ownerCanSubmitForReview, ownerWhatsAppVerificationReady } from "@/lib/security/ownerContactVerification";

import {
  asString,
  getServerToken,
  getStrapiBase,
  isRecord,
  jsonError,
  readJson,
  requireAuthenticatedOwner,
  strapiFetchJson,
} from "@/lib/auth/ownerApi";

const SUBMITTABLE_STATUSES = new Set(["draft", "needs_changes", "rejected"]);

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedOwner(req);
  if (!auth.ok) return auth.response;

  // owner_email_not_verified / owner_whatsapp_not_verified: see ownerCanSubmitForReview.
  const contacts = ownerCanSubmitForReview(auth.auth.ownerProfile, ownerWhatsAppVerificationReady());
  if (!contacts.ok) {
    return jsonError(contacts.code, 409);
  }

  const contentType = req.headers.get("content-type") || "";
  const isNativeForm = contentType.includes("application/x-www-form-urlencoded")
    || contentType.includes("multipart/form-data");

  let body: Record<string, unknown>;
  try {
    if (isNativeForm) {
      const formData = await req.formData();
      body = Object.fromEntries(formData.entries());
    } else {
      const parsed = await req.json();
      body = isRecord(parsed) ? parsed : {};
    }
  } catch {
    return jsonError("invalid_request", 400);
  }

  const documentId = asString(body.documentId);
  const returnTo = asString(body.returnTo);

  const redirectWithResult = (result: "submitted" | "error", code?: string) => {
    if (!isNativeForm || !returnTo) return null;

    const target = new URL(returnTo, req.url);
    target.searchParams.set("reviewResult", result);

    if (code) target.searchParams.set("reviewCode", code);

    return NextResponse.redirect(target, 303);
  };

  if (!documentId) {
    return redirectWithResult("error", "document_id_required")
      || jsonError("document_id_required", 400);
  }

  const serverToken = getServerToken();
  if (!serverToken) return jsonError("server_token_missing", 500);

  const ownerBoatsRes = await strapiFetchJson(
    `/api/owner/boats-by-user?user_id=${auth.auth.owner.id}`,
    { method: "GET" },
    getOwnerInternalToken()
  );
  const boats = isRecord(ownerBoatsRes.json) && Array.isArray(ownerBoatsRes.json.boats) ? ownerBoatsRes.json.boats : [];
  const ownedBoat = boats.find((item) => isRecord(item) && item.documentId === documentId);

  if (!ownedBoat || !isRecord(ownedBoat)) {
    return redirectWithResult("error", "boat_not_found_for_owner")
      || jsonError("boat_not_found_for_owner", 404);
  }

  const status = asString(ownedBoat.moderation_status) || "draft";
  if (!SUBMITTABLE_STATUSES.has(status)) {
    return redirectWithResult("error", "boat_not_submittable")
      || jsonError("boat_not_submittable", 409);
  }

  // moderation fields are shared by all locales; write through a locale the boat exists in, or Strapi 5
  // would use the default (en) and create an empty English copy of a ru/me listing.
  const boatLocale = asString(ownedBoat.locale) || "en";
  const res = await fetch(`${getStrapiBase()}/api/boats/${encodeURIComponent(documentId)}?status=draft&locale=${encodeURIComponent(boatLocale)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${serverToken}`,
    },
    cache: "no-store",
    body: JSON.stringify({
      data: {
        moderation_status: "submitted",
        submitted_for_review_at: new Date().toISOString(),
      },
    }),
  });
  const json = await readJson(res);

  if (!res.ok) {
    return redirectWithResult("error", "submit_for_review_failed")
      || NextResponse.json(
        { ok: false, code: "submit_for_review_failed", details: json },
        {
          status: 502,
          headers: { "cache-control": "no-store" },
        },
      );
  }

  return redirectWithResult("submitted")
    || NextResponse.json(
      { ok: true },
      {
        status: 200,
        headers: { "cache-control": "no-store" },
      },
    );
}
