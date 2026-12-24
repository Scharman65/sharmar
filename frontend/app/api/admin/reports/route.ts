import { NextRequest } from "next/server";
import { getAdminSessionStatus } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

// Admin "Reports": a period chosen in Montenegro time, sent as two instants; checked again by the CMS.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export async function GET(req: NextRequest) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("dashboard")) return adminJson({ ok: false, code: "missing_dashboard_permission" }, 403);

  const sp = req.nextUrl.searchParams;
  const from = (sp.get("from") || "").trim();
  const to = (sp.get("to") || "").trim();
  const lang = sp.get("lang");
  if ((from && !ISO.test(from)) || !ISO.test(to)) return adminJson({ ok: false, code: "invalid_period" }, 400);

  const params = new URLSearchParams({ to, lang: lang === "en" || lang === "me" ? lang : "ru" });
  if (from) params.set("from", from);
  return forwardToCmsAdmin(`/api/admin-dashboard/reports?${params.toString()}`);
}
