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
export async function forwardToCmsAdmin(path: string, init: { method: "GET" | "POST" | "DELETE"; body?: JsonObject } = { method: "GET" }) {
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

// Streams a file from the CMS admin API (owner documents). The CMS sets the type and disposition; the answer is never
// cached and is not sniffed into another type.
export async function forwardCmsAdminFile(path: string) {
  const token = cmsAdminToken();
  if (!token) return adminJson({ ok: false, code: "cms_admin_token_missing" }, 500);
  let base: string;
  try {
    base = strapiBase();
  } catch {
    return adminJson({ ok: false, code: "cms_url_missing" }, 500);
  }
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { headers: { "x-admin-token": token }, cache: "no-store" });
  } catch {
    return adminJson({ ok: false, code: "cms_unavailable" }, 502);
  }
  const type = res.headers.get("content-type") || "application/octet-stream";
  if (!res.ok || type.includes("application/json")) {
    let body: JsonObject = { ok: false, code: "cms_invalid_response" };
    try {
      const parsed = (await res.json()) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as JsonObject;
    } catch {
      // keep the generic code
    }
    return adminJson(body, res.ok ? 502 : res.status);
  }
  const headers = new Headers({
    "content-type": type,
    "cache-control": "no-store, private",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  for (const name of ["content-disposition", "content-security-policy", "content-length"]) {
    const value = res.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new NextResponse(res.body, { status: 200, headers });
}
