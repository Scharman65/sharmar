// Server-side calls from the admin site routes to the CMS admin API (x-admin-token).
// The token never leaves the server; callers check the admin session before calling this.
import { NextResponse } from "next/server";

type JsonObject = Record<string, unknown>;

function strapiBase(): string {
  const configured = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim();
  if (!configured) throw new Error("STRAPI_URL is not configured");
  return configured.replace(/\/+$/, "");
}

function cmsAdminToken(): string {
  return (process.env.PAYMENTS_ADMIN_TOKEN || process.env.SHARMAR_OWNER_ACTION_TOKEN || "").trim();
}

export function adminJson(body: JsonObject, status: number) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

// Forwards one request to the CMS and returns its JSON answer with the same status.
export async function forwardToCmsAdmin(path: string, init: { method: "GET" | "POST"; body?: JsonObject } = { method: "GET" }) {
  const token = cmsAdminToken();
  if (!token) return adminJson({ ok: false, code: "cms_admin_token_missing" }, 500);
  let base: string;
  try {
    base = strapiBase();
  } catch {
    return adminJson({ ok: false, code: "cms_url_missing" }, 500);
  }
  try {
    const res = await fetch(`${base}${path}`, {
      method: init.method,
      headers: { "x-admin-token": token, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as JsonObject) : { ok: false, code: "cms_invalid_response" };
    return adminJson(body, res.status);
  } catch {
    return adminJson({ ok: false, code: "cms_unavailable" }, 502);
  }
}
