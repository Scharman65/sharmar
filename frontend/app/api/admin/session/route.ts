import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAdminPassword,
  clearAdminSessionCookie,
  createAdminSessionCookie,
  getAdminSessionStatus,
  sameOriginRequest,
  setAdminSessionCookie,
} from "@/lib/adminSession";
import { getClientIp } from "@/lib/auth/ownerApi";
import { checkPersistentRateLimit } from "@/lib/security/ownerRateLimit";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
    },
  });
}

export async function GET() {
  const status = await getAdminSessionStatus();
  const session = status.authenticated ? status.session : null;
  return json({
    ok: true,
    authenticated: status.authenticated,
    permissions: session?.permissions ?? [],
    expiresAt: session?.expiresAt ?? null,
    code: status.code,
  });
}

export async function POST(req: NextRequest) {
  if (!sameOriginRequest(req)) {
    return json({ ok: false, code: "csrf_check_failed" }, 403);
  }

  // Brute-force protection: 10 attempts per IP per 15 minutes.
  const ipLimit = await checkPersistentRateLimit("admin-login-ip", getClientIp(req), 10, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    const res = json(
      { ok: false, code: ipLimit.unavailable ? "rate_limit_unavailable" : "too_many_attempts" },
      ipLimit.unavailable ? 503 : 429
    );
    if (ipLimit.retryAfter) res.headers.set("Retry-After", String(ipLimit.retryAfter));
    return res;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, code: "invalid_json" }, 400);
  }

  const password =
    typeof body === "object" &&
    body !== null &&
    !Array.isArray(body) &&
    typeof (body as { password?: unknown }).password === "string"
      ? (body as { password: string }).password
      : "";
  const session = authenticateAdminPassword(password);
  if (!session) {
    return json({ ok: false, code: "invalid_admin_password" }, 401);
  }

  const cookie = createAdminSessionCookie(session.permissions);
  if (!cookie) {
    return json({ ok: false, code: "admin_session_unavailable" }, 503);
  }

  const response = json({
    ok: true,
    authenticated: true,
    permissions: session.permissions,
    expiresAt: session.expiresAt,
    code: "authenticated",
  });
  setAdminSessionCookie(response, cookie);
  return response;
}

export async function DELETE(req: NextRequest) {
  if (!sameOriginRequest(req)) {
    return json({ ok: false, code: "csrf_check_failed" }, 403);
  }

  const response = json({ ok: true });
  clearAdminSessionCookie(response);
  return response;
}
