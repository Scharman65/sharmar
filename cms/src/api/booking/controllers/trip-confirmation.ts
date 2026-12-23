// Pre-trip confirmation links (D6). Called only server-to-server by the Next.js site
// (owner API token), which renders /[lang]/trip/[token] for owners and guests.
import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import { TripRejection, respondToTrip, viewTripByToken, type TripAction } from "../../booking-request/services/trip-confirmation";
import { deliverBookingMessagesNow } from "../../booking-request/services/notify-now";

function requireInternal(ctx: any): boolean {
  if (isOwnerInternalAuthorized(ctx)) return true;
  ctx.status = 401;
  ctx.body = { ok: false, error: "owner_api_token_required" };
  return false;
}

function bodyData(ctx: any): Record<string, any> {
  const body = ctx.request?.body || {};
  return body.data && typeof body.data === "object" ? body.data : body;
}

export default {
  async view(ctx: any) {
    if (!requireInternal(ctx)) return;
    ctx.set?.("cache-control", "no-store");
    const view = await viewTripByToken(strapi.db.connection as any, String(ctx.params?.token || ""), new Date());
    if (!view) {
      ctx.status = 404;
      ctx.body = { ok: false, error: "trip_not_found" };
      return;
    }
    ctx.body = { ok: true, data: view };
  },

  async respond(ctx: any) {
    if (!requireInternal(ctx)) return;
    ctx.set?.("cache-control", "no-store");
    const data = bodyData(ctx);
    const action = String(data.action || "") as TripAction;
    if (!["confirm", "problem", "cancel"].includes(action)) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "invalid_action" };
      return;
    }
    try {
      const result = await strapi.db.transaction(({ trx }) =>
        respondToTrip(trx as any, String(ctx.params?.token || ""), action, data.note, new Date())
      );
      if (!result.idempotent) await deliverBookingMessagesNow(strapi, result.bookingRequestId);
      ctx.body = { ok: true, idempotent: result.idempotent, data: result.view };
    } catch (err: any) {
      if (err instanceof TripRejection) {
        ctx.status = err.code === "trip_not_found" ? 404 : err.code === "problem_note_required" || err.code === "invalid_action" ? 400 : 409;
        ctx.body = { ok: false, error: err.code };
        return;
      }
      throw err;
    }
  },
};
