// Owner's calendar sync settings (26.12.2026). Called only by the site's owner routes with the owner API token,
// after the site checked that the boat belongs to the signed-in owner.
import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import { rotateExportToken } from "../services/calendar-export";
import { addFeedAndSync, calendarSettings, documentIdForBoatId, removeBoatFeed } from "../services/calendar-sync";

function deny(ctx: any): boolean {
  if (isOwnerInternalAuthorized(ctx)) return false;
  ctx.status = 401;
  ctx.body = { ok: false, error: "owner_api_token_required" };
  return true;
}

async function documentFrom(ctx: any, raw: unknown): Promise<string | null> {
  const documentId = await documentIdForBoatId(strapi.db.connection, Number(raw));
  if (!documentId) {
    ctx.status = 404;
    ctx.body = { ok: false, error: "boat_not_found" };
  }
  return documentId;
}

export default {
  async list(ctx: any) {
    if (deny(ctx)) return;
    const documentId = await documentFrom(ctx, ctx.query?.boat_id);
    if (!documentId) return;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { ok: true, ...(await calendarSettings(strapi.db.connection, documentId, "owner")) };
  },

  async add(ctx: any) {
    if (deny(ctx)) return;
    const body = ctx.request?.body || {};
    const documentId = await documentFrom(ctx, body.boat_id);
    if (!documentId) return;
    const result = await addFeedAndSync(
      strapi.db.connection,
      { documentId, url: body.url, label: body.label, createdBy: "owner" },
      { now: new Date() }
    );
    if ("code" in result) {
      ctx.status = result.code === "boat_not_found" ? 404 : result.code === "feed_already_added" || result.code === "feed_limit_reached" ? 409 : 400;
      ctx.body = { ok: false, error: result.code };
      return;
    }
    ctx.status = 201;
    ctx.body = { ok: true, feed: result.feed };
  },

  async remove(ctx: any) {
    if (deny(ctx)) return;
    const documentId = await documentFrom(ctx, ctx.query?.boat_id);
    if (!documentId) return;
    const removed = await removeBoatFeed(strapi.db.connection, documentId, Number(ctx.params?.id));
    ctx.status = removed ? 200 : 404;
    ctx.body = removed ? { ok: true } : { ok: false, error: "feed_not_found" };
  },

  async rotateExport(ctx: any) {
    if (deny(ctx)) return;
    const body = ctx.request?.body || {};
    const documentId = await documentFrom(ctx, body.boat_id);
    if (!documentId) return;
    ctx.body = { ok: true, export_token: await rotateExportToken(strapi.db.connection, documentId, "owner") };
  },
};
