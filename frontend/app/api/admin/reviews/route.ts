import { getAdminSessionStatus } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

// Admin "Boats → Reviews": all guest reviews, hidden ones too.
export async function GET() {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("dashboard")) return adminJson({ ok: false, code: "missing_dashboard_permission" }, 403);
  return forwardToCmsAdmin("/api/admin-dashboard/reviews");
}
