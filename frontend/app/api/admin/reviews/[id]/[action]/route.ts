import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ id: string; action: string }> };

function actor() {
  return String(process.env.ADMIN_MODERATION_ACTOR || "").trim().slice(0, 160) || "sharmar-admin";
}

// Admin hides a guest review (reason required, goes to the Log) or shows it again.
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("moderation")) return adminJson({ ok: false, code: "missing_moderation_permission" }, 403);
  if (!sameOriginRequest(req)) return adminJson({ ok: false, code: "csrf_check_failed" }, 403);
  const { id, action } = await ctx.params;
  const reviewId = Number(id);
  if (!Number.isInteger(reviewId) || reviewId <= 0 || (action !== "hide" && action !== "show")) {
    return adminJson({ ok: false, code: "valid_id_required" }, 400);
  }
  const body = (await req.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (action === "hide" && reason.length < 3) return adminJson({ ok: false, code: "reason_required" }, 400);
  return forwardToCmsAdmin(`/api/admin-dashboard/reviews/${reviewId}/${action}`, {
    method: "POST",
    body: { actor: actor(), reason },
  });
}
