import { NextRequest } from "next/server";
import { getAdminSessionStatus } from "@/lib/adminSession";
import { ADMIN_BOOKING_FILTERS, type AdminBookingFilter } from "@/lib/adminBookings";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

// Admin "Requests and bookings": list with filter, search and paging.
export async function GET(req: NextRequest) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("dashboard")) return adminJson({ ok: false, code: "missing_dashboard_permission" }, 403);

  const sp = req.nextUrl.searchParams;
  const filter = (sp.get("filter") || "attention") as AdminBookingFilter;
  if (!ADMIN_BOOKING_FILTERS.includes(filter)) return adminJson({ ok: false, code: "invalid_filter" }, 400);
  const limit = Number(sp.get("limit") || 50);
  const offset = Number(sp.get("offset") || 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
    return adminJson({ ok: false, code: "invalid_paging" }, 400);
  }
  const q = (sp.get("q") || "").trim().slice(0, 100);

  const params = new URLSearchParams({ filter, limit: String(limit), offset: String(offset) });
  if (q) params.set("q", q);
  return forwardToCmsAdmin(`/api/admin-dashboard/bookings?${params.toString()}`);
}
