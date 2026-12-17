import type { NextRequest } from "next/server";

import { getAuthenticatedOwner, getStrapiBase, isRecord, strapiFetchJson } from "@/lib/auth/ownerApi";
import { getOwnerInternalToken } from "@/lib/auth/ownerInternalAuth";

/**
 * Who may act on a booking as its boat owner:
 *  1. Whoever holds the secret owner link token (sent only to the owner, stored hashed in the CMS).
 *  2. A logged-in owner whose boat the booking belongs to (owner dashboard, which knows the public token).
 *
 * The customer's public token alone never grants owner rights.
 */

function internalSecretHeaders(): Record<string, string> {
  const secret = (process.env.SHARMAR_INTERNAL_NOTIFY_SECRET ?? "").trim();
  return secret ? { "x-sharmar-internal-secret": secret } : {};
}

/** Returns the booking public token for a secret owner link token, or null. */
export async function resolvePublicTokenFromOwnerToken(ownerToken: string): Promise<string | null> {
  const clean = String(ownerToken || "").trim();
  if (clean.length < 20 || clean.length > 200) return null;

  try {
    const res = await fetch(`${getStrapiBase()}/api/booking-requests-owner-resolve`, {
      method: "POST",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        ...internalSecretHeaders(),
      },
      body: JSON.stringify({ owner_token: clean }),
    });
    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    if (!isRecord(json) || json.ok !== true || typeof json.public_token !== "string") return null;
    return json.public_token.trim() || null;
  } catch {
    return null;
  }
}

async function loadBookingBoat(publicToken: string): Promise<{ id: number | null; documentId: string | null } | null> {
  try {
    const res = await fetch(
      `${getStrapiBase()}/api/booking-requests/${encodeURIComponent(publicToken)}/status`,
      { method: "GET", cache: "no-store", headers: { Accept: "application/json" } }
    );
    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    const br = isRecord(json) && isRecord(json.booking_request) ? json.booking_request : null;
    const boat = br && isRecord(br.boat) ? br.boat : null;
    if (!boat) return null;
    const id = Number(boat.id);
    return {
      id: Number.isFinite(id) ? id : null,
      documentId: typeof boat.document_id === "string" ? boat.document_id : null,
    };
  } catch {
    return null;
  }
}

/** True if the logged-in owner (cookie session) owns the boat of the booking with this public token. */
export async function loggedInOwnerOwnsBooking(req: NextRequest, publicToken: string): Promise<boolean> {
  const auth = await getAuthenticatedOwner(req);
  if (!auth.ok) return false;

  const boat = await loadBookingBoat(publicToken);
  if (!boat) return false;

  const serverToken = getOwnerInternalToken();
  if (!serverToken) return false;

  const res = await strapiFetchJson(
    `/api/owner/boats-by-user?user_id=${auth.auth.owner.id}`,
    { method: "GET" },
    serverToken
  );
  const boats = isRecord(res.json) && Array.isArray(res.json.boats) ? res.json.boats : [];

  return boats.some((item) => {
    if (!isRecord(item)) return false;
    if (boat.documentId && item.documentId === boat.documentId) return true;
    return boat.id !== null && Number(item.id) === boat.id;
  });
}

/**
 * Resolves the token from an owner action URL into a booking public token the caller may act on,
 * or null if the caller has no owner rights for it.
 */
export async function authorizeOwnerBookingAction(req: NextRequest, token: string): Promise<string | null> {
  const fromOwnerLink = await resolvePublicTokenFromOwnerToken(token);
  if (fromOwnerLink) return fromOwnerLink;

  if (await loggedInOwnerOwnsBooking(req, token)) return token;

  return null;
}
