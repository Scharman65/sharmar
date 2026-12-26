import { getOwnerInternalToken } from "@/lib/auth/ownerInternalAuth";
import { NextRequest, NextResponse } from "next/server";
import { sameOriginRequest } from "@/lib/adminSession";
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
      "X-Sharmar-Route": "owner_calendar_feeds_v1",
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
        "X-Sharmar-Route": "owner_calendar_feeds_v1",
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

// Calendar sync of the owner's own boat (26.12.2026): links of his other calendars and the link for other
// platforms. Only for a boat of the signed-in owner; same-origin writes only.
export async function GET(req: NextRequest) {
  const boatId = (req.nextUrl.searchParams.get("boat_id") || "").trim();
  if (!/^\d{1,10}$/.test(boatId)) return json(400, { ok: false, error: "boat_id_required" });
  if (!(await ownerOwnsBoat(req, boatId))) return json(403, { ok: false, error: "boat_not_found_for_owner" });
  return proxyJson(`/api/owner/calendar-feeds?${new URLSearchParams({ boat_id: boatId }).toString()}`);
}

export async function POST(req: NextRequest) {
  if (!sameOriginRequest(req)) return json(403, { ok: false, error: "csrf_check_failed" });
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, error: "invalid_json" });
  }
  if (!isRecord(body)) return json(400, { ok: false, error: "invalid_json" });
  const boatId = String(body.boat_id || "").trim();
  if (!/^\d{1,10}$/.test(boatId)) return json(400, { ok: false, error: "boat_id_required" });
  if (!(await ownerOwnsBoat(req, boatId))) return json(403, { ok: false, error: "boat_not_found_for_owner" });
  if (body.action === "rotate_export") {
    return proxyJson("/api/owner/calendar-feeds/export-link", { method: "POST", body: JSON.stringify({ boat_id: boatId }) });
  }
  if (typeof body.url !== "string") return json(400, { ok: false, error: "feed_url_invalid" });
  return proxyJson("/api/owner/calendar-feeds", {
    method: "POST",
    body: JSON.stringify({
      boat_id: boatId,
      url: body.url.slice(0, 2100),
      label: typeof body.label === "string" ? body.label.slice(0, 80) : "",
    }),
  });
}

export async function DELETE(req: NextRequest) {
  if (!sameOriginRequest(req)) return json(403, { ok: false, error: "csrf_check_failed" });
  const boatId = (req.nextUrl.searchParams.get("boat_id") || "").trim();
  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!/^\d{1,10}$/.test(boatId) || !/^\d{1,10}$/.test(id)) return json(400, { ok: false, error: "valid_id_required" });
  if (!(await ownerOwnsBoat(req, boatId))) return json(403, { ok: false, error: "boat_not_found_for_owner" });
  return proxyJson(`/api/owner/calendar-feeds/${id}?${new URLSearchParams({ boat_id: boatId }).toString()}`, { method: "DELETE" });
}
