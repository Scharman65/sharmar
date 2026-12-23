import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ id: string }> };

const ACTIONS = new Set(["cancel", "extend_deadline", "contacted_owner"]);

// Admin actions on a request: cancel, extend the owner's deadline, "contacted the owner".
// Only a session with the moderation permission may act; the CMS checks the rest and journals it.
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("moderation")) return adminJson({ ok: false, code: "missing_moderation_permission" }, 403);
  if (!sameOriginRequest(req)) return adminJson({ ok: false, code: "csrf_check_failed" }, 403);

  const { id } = await ctx.params;
  const bookingRequestId = Number(id);
  if (!Number.isInteger(bookingRequestId) || bookingRequestId <= 0) return adminJson({ ok: false, code: "invalid_booking_request_id" }, 400);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return adminJson({ ok: false, code: "invalid_json" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return adminJson({ ok: false, code: "invalid_payload" }, 400);
  const b = body as Record<string, unknown>;
  if (typeof b.action !== "string" || !ACTIONS.has(b.action) || typeof b.reason !== "string") {
    return adminJson({ ok: false, code: "invalid_admin_action" }, 400);
  }
  // Only the known fields go to the CMS.
  const forward: Record<string, unknown> = { action: b.action, reason: b.reason.slice(0, 500) };
  if (b.action === "cancel" && typeof b.refund_needed === "boolean") forward.refund_needed = b.refund_needed;
  if (b.action === "extend_deadline") forward.hours = Number(b.hours);
  return forwardToCmsAdmin(`/api/admin-dashboard/bookings/${bookingRequestId}/actions`, { method: "POST", body: forward });
}
