import { getAdminSessionStatus } from "@/lib/adminSession";
import { adminJson, forwardCmsAdminFile } from "@/lib/adminCmsProxy";

type RouteCtx = { params: Promise<{ fileId: string }> };

// Owner document (passport, ID, licence): only for a signed-in admin with the moderation right.
// Documents are no longer in the public uploads folder (audit 24.12.2026).
export async function GET(_req: Request, ctx: RouteCtx) {
  const session = await getAdminSessionStatus();
  if (!session.authenticated) return adminJson({ ok: false, code: session.code }, 401);
  if (!session.session.permissions.includes("moderation")) return adminJson({ ok: false, code: "missing_moderation_permission" }, 403);

  const { fileId } = await ctx.params;
  const id = Number(fileId);
  if (!Number.isInteger(id) || id <= 0) return adminJson({ ok: false, code: "invalid_file_id" }, 400);
  return forwardCmsAdminFile(`/api/admin-dashboard/owner-documents/${id}`);
}
