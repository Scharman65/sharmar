import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ documentId: string }> };
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function actor() {
  return String(process.env.ADMIN_MODERATION_ACTOR || "").trim().slice(0, 160) || "sharmar-admin";
}

// Admin closes time on a boat (reason required). The CMS checks guest requests and other closures under the
// same per-boat lock as guest holds and writes the Log entry.
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("moderation")) return adminJson({ ok: false, code: "missing_moderation_permission" }, 403);
  if (!sameOriginRequest(req)) return adminJson({ ok: false, code: "csrf_check_failed" }, 403);
  const { documentId } = await ctx.params;
  if (!DOCUMENT_ID.test(documentId)) return adminJson({ ok: false, code: "invalid_document_id" }, 400);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return adminJson({ ok: false, code: "invalid_json" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return adminJson({ ok: false, code: "invalid_payload" }, 400);
  const b = body as Record<string, unknown>;
  if (typeof b.start_utc !== "string" || typeof b.end_utc !== "string" || typeof b.reason !== "string") {
    return adminJson({ ok: false, code: "valid_start_utc_and_end_utc_required" }, 400);
  }
  return forwardToCmsAdmin(`/api/admin-dashboard/boats/${documentId}/closed-time`, {
    method: "POST",
    body: { start_utc: b.start_utc.slice(0, 40), end_utc: b.end_utc.slice(0, 40), reason: b.reason.slice(0, 300), actor: actor() },
  });
}
