import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ documentId: string; id: string }> };
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function actor() {
  return String(process.env.ADMIN_MODERATION_ACTOR || "").trim().slice(0, 160) || "sharmar-admin";
}

// Admin opens time he closed. An owner's closure is refused by the CMS.
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("moderation")) return adminJson({ ok: false, code: "missing_moderation_permission" }, 403);
  if (!sameOriginRequest(req)) return adminJson({ ok: false, code: "csrf_check_failed" }, 403);
  const { documentId, id } = await ctx.params;
  const blackoutId = Number(id);
  if (!DOCUMENT_ID.test(documentId) || !Number.isInteger(blackoutId) || blackoutId <= 0) {
    return adminJson({ ok: false, code: "valid_id_required" }, 400);
  }
  return forwardToCmsAdmin(`/api/admin-dashboard/boats/${documentId}/closed-time/${blackoutId}/open`, {
    method: "POST",
    body: { actor: actor() },
  });
}
