// Server-side helpers for the owner push routes (not a route file: route files may export only handlers).
import { NextResponse } from "next/server";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";

export function pushJson(status: number, body: unknown) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function cmsBase(): string {
  return (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
}

export function langOf(raw: unknown): "en" | "ru" | "me" {
  return raw === "ru" || raw === "me" ? raw : "en";
}

export async function cmsPush(path: string, init: RequestInit): Promise<NextResponse> {
  const base = cmsBase();
  const auth = ownerInternalHeader();
  if (!base || !auth) return pushJson(503, { ok: false, error: "push_not_configured" });
  try {
    const res = await fetch(`${base}/api${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...auth },
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return pushJson(502, { ok: false, error: "push_unavailable" });
    return pushJson(res.status, data);
  } catch {
    return pushJson(502, { ok: false, error: "push_unavailable" });
  }
}

