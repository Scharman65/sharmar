import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ documentId: string }> };
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

async function guard(req: NextRequest, ctx: RouteCtx, write: boolean) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return { error: adminJson({ ok: false, code: session.code }, 401) };
  const permission = write ? "moderation" : "dashboard";
  if (!session.session.permissions.includes(permission)) return { error: adminJson({ ok: false, code: `missing_${permission}_permission` }, 403) };
  if (write && !sameOriginRequest(req)) return { error: adminJson({ ok: false, code: "csrf_check_failed" }, 403) };
  const { documentId } = await ctx.params;
  if (!DOCUMENT_ID.test(documentId)) return { error: adminJson({ ok: false, code: "invalid_document_id" }, 400) };
  return { documentId };
}

// Calendar sync of a boat (26.12.2026): links of the boat's other calendars and the link for other platforms.
export async function GET(req: NextRequest, ctx: RouteCtx) {
  const g = await guard(req, ctx, false);
  if ("error" in g) return g.error;
  return forwardToCmsAdmin(`/api/admin-dashboard/boats/${g.documentId}/calendar-sync`);
}

// { url, label } adds a link and reads it at once; { action: "rotate_export" } makes a new link for other platforms.
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const g = await guard(req, ctx, true);
  if ("error" in g) return g.error;
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("payload");
    body = parsed as Record<string, unknown>;
  } catch {
    return adminJson({ ok: false, code: "invalid_payload" }, 400);
  }
  if (body.action === "rotate_export") {
    return forwardToCmsAdmin(`/api/admin-dashboard/boats/${g.documentId}/calendar-sync/export-link`, { method: "POST", body: {} });
  }
  if (typeof body.url !== "string") return adminJson({ ok: false, code: "feed_url_invalid" }, 400);
  return forwardToCmsAdmin(`/api/admin-dashboard/boats/${g.documentId}/calendar-sync/feeds`, {
    method: "POST",
    body: { url: body.url.slice(0, 2100), label: typeof body.label === "string" ? body.label.slice(0, 80) : "" },
  });
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const g = await guard(req, ctx, true);
  if ("error" in g) return g.error;
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return adminJson({ ok: false, code: "valid_id_required" }, 400);
  return forwardToCmsAdmin(`/api/admin-dashboard/boats/${g.documentId}/calendar-sync/feeds/${id}`, { method: "DELETE" });
}
