import { getOwnerInternalToken } from "@/lib/auth/ownerInternalAuth";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedOwner as getFreshOwnerAuth, isRecord, strapiFetchJson as ownerStrapiFetchJson } from "@/lib/auth/ownerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getStrapiBase(): string {
  const configured = (
    process.env.STRAPI_URL ||
    process.env.NEXT_PUBLIC_STRAPI_URL ||
    ""
  ).trim();

  if (!configured) {
    throw new Error(
      "STRAPI_URL is not configured"
    );
  }

  return configured.replace(/\/+$/, "");
}

function getServerToken(): string {
  return (
    process.env.OWNER_API_TOKEN ||
    process.env.STRAPI_WRITE_TOKEN ||
    process.env.STRAPI_TOKEN ||
    ""
  ).trim();
}

function json(status: number, body: unknown) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Sharmar-Route": "owner_blackouts_proxy_v1",
    },
  });
}

async function proxyJson(path: string, init?: RequestInit) {
  const token = getServerToken();

  const res = await fetch(`${getStrapiBase()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  const text = await res.text();

  try {
    return json(res.status, text ? JSON.parse(text) : null);
  } catch {
    return new NextResponse(text, {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("content-type") || "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Sharmar-Route": "owner_blackouts_proxy_v1",
      },
    });
  }
}

async function ownerOwnsBoat(req: NextRequest, boatId: string): Promise<boolean> {
  const auth = await getFreshOwnerAuth(req);
  if (!auth.ok) return false;
  const token = getServerToken();
  if (!token) return false;
  const res = await ownerStrapiFetchJson(`/api/owner/boats-by-user?user_id=${auth.auth.owner.id}`, { method: "GET" }, getOwnerInternalToken());
  const boats = isRecord(res.json) && Array.isArray(res.json.boats) ? res.json.boats : [];
  return boats.some((boat) => isRecord(boat) && String(boat.id) === String(boatId));
}

// Owner-closed time is managed only from the logged-in owner cabinet for the owner's own boat.
// Overlap with other closed time and with guest bookings is checked by the CMS under the per-boat lock.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const boatId = (url.searchParams.get("boat_id") || "").trim();

  if (!boatId) {
    return json(400, { ok: false, error: "boat_id_required" });
  }

  if (!(await ownerOwnsBoat(req, boatId))) {
    return json(403, { ok: false, error: "boat_not_found_for_owner" });
  }

  // The language only picks route names for guest requests in the calendar.
  const langParam = url.searchParams.get("lang");
  const lang = langParam === "ru" || langParam === "me" ? langParam : "en";
  return proxyJson(`/api/owner/blackouts?${new URLSearchParams({ boat_id: boatId, lang }).toString()}`);
}

export async function POST(req: NextRequest) {
  let body: unknown = null;

  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, error: "invalid_json" });
  }

  if (!isRecord(body)) {
    return json(400, { ok: false, error: "invalid_json" });
  }

  const boatId = String(body.boat_id || "").trim();
  if (!boatId) {
    return json(400, { ok: false, error: "boat_id_required" });
  }

  if (!(await ownerOwnsBoat(req, boatId))) {
    return json(403, { ok: false, error: "boat_not_found_for_owner" });
  }

  return proxyJson("/api/owner/blackouts", {
    method: "POST",
    body: JSON.stringify({
      boat_id: boatId,
      start_utc: body.start_utc,
      end_utc: body.end_utc,
      reason: body.reason,
    }),
  });
}
