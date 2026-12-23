import { NextRequest } from "next/server";
import { getAdminSessionStatus, sameOriginRequest } from "@/lib/adminSession";
import { adminJson, forwardToCmsAdmin } from "@/lib/adminCmsProxy";

// The AI translation of a boat and its routes takes up to about a minute.
export const maxDuration = 120;

type RouteCtx = { params: Promise<{ documentId: string }> };
const LOCALES = new Set(["ru", "en", "sr-Latn-ME"]);

// The admin asks to translate a boat now from the chosen language (drafts only; publication stays manual).
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  const permissions = session.session.permissions;
  if (!permissions.includes("translation") && !permissions.includes("moderation")) {
    return adminJson({ ok: false, code: "missing_permission" }, 403);
  }
  if (!sameOriginRequest(req)) return adminJson({ ok: false, code: "csrf_check_failed" }, 403);

  const { documentId } = await ctx.params;
  if (!/^[a-z0-9]{10,64}$/i.test(documentId)) return adminJson({ ok: false, code: "invalid_document_id" }, 400);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return adminJson({ ok: false, code: "invalid_json" }, 400);
  }
  const sourceLocale = body && typeof body === "object" ? (body as Record<string, unknown>).sourceLocale : null;
  if (typeof sourceLocale !== "string" || !LOCALES.has(sourceLocale)) return adminJson({ ok: false, code: "invalid_source_locale" }, 400);
  return forwardToCmsAdmin(`/api/admin-dashboard/translations/${encodeURIComponent(documentId)}/run`, {
    method: "POST",
    body: { sourceLocale },
  });
}
