import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ id: string }> };

const ACTIONS = new Set(["request", "reveal", "paid"]);

// Fee refund to a bank account (27.12.2026): ask the guest for the IBAN, show it, "transfer done".
// Only a session with the moderation permission; the CMS journals every step, showing the IBAN included.
// The answer to "reveal" carries the account: never cached (adminJson sets no-store).
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("moderation")) return adminJson({ ok: false, code: "missing_moderation_permission" }, 403);
  if (!sameOriginRequest(req)) return adminJson({ ok: false, code: "csrf_check_failed" }, 403);

  const { id } = await ctx.params;
  const bookingRequestId = Number(id);
  if (!Number.isInteger(bookingRequestId) || bookingRequestId <= 0) return adminJson({ ok: false, code: "invalid_booking_request_id" }, 400);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== "string" || !ACTIONS.has(body.action)) return adminJson({ ok: false, code: "invalid_refund_bank_action" }, 400);
  const forward: Record<string, unknown> = { action: body.action };
  if (body.action !== "reveal") forward.reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : "";
  return forwardToCmsAdmin(`/api/admin-dashboard/bookings/${bookingRequestId}/refund-bank`, { method: "POST", body: forward });
}
