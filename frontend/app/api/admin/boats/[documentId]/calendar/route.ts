import { NextRequest } from "next/server";
import { getAdminSessionStatus } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ documentId: string }> };
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

// Admin: the boat's calendar — closed time (owner's and admin's) and guest requests/bookings, no contacts.
export async function GET(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("dashboard")) return adminJson({ ok: false, code: "missing_dashboard_permission" }, 403);
  const { documentId } = await ctx.params;
  if (!DOCUMENT_ID.test(documentId)) return adminJson({ ok: false, code: "invalid_document_id" }, 400);
  const lang = req.nextUrl.searchParams.get("lang");
  const params = new URLSearchParams({ lang: lang === "ru" || lang === "me" ? lang : "en" });
  return forwardToCmsAdmin(`/api/admin-dashboard/boats/${documentId}/calendar?${params.toString()}`);
}
