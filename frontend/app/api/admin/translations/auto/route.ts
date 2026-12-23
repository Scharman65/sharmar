import { getAdminSessionStatus } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

// Status of automatic translations per boat (stage A).
export async function GET() {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  const permissions = session.session.permissions;
  if (!permissions.includes("translation") && !permissions.includes("moderation") && !permissions.includes("dashboard")) {
    return adminJson({ ok: false, code: "missing_permission" }, 403);
  }
  return forwardToCmsAdmin("/api/admin-dashboard/translations");
}
