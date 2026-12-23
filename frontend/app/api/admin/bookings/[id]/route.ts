import { getAdminSessionStatus } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ id: string }> };

// Admin "Requests and bookings": one request with its journal, notifications and allowed actions.
export async function GET(_req: Request, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("dashboard")) return adminJson({ ok: false, code: "missing_dashboard_permission" }, 403);

  const { id } = await ctx.params;
  const bookingRequestId = Number(id);
  if (!Number.isInteger(bookingRequestId) || bookingRequestId <= 0) return adminJson({ ok: false, code: "invalid_booking_request_id" }, 400);
  return forwardToCmsAdmin(`/api/admin-dashboard/bookings/${bookingRequestId}`);
}
