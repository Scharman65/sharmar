// Pre-trip confirmation links (D6). Called only server-to-server by the Next.js site
// (owner API token), which renders /[lang]/trip/[token] for owners and guests.
import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import {
  TripRejection,
  deliverPendingMessages,
  loadTripSettings,
  resendSender,
  respondToTrip,
  tripEmailConfigFromEnv,
  viewTripByToken,
  type TripAction,
} from "../../booking-request/services/trip-confirmation";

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

// New alerts and notices go out right after the answer; if that fails the scheduled run retries them.
async function sendNow(bookingRequestId: number): Promise<void> {
  const { config } = tripEmailConfigFromEnv(process.env);
  if (!config) return;
  const knex = strapi.db.connection as any;
  try {
    await deliverPendingMessages(knex, {
      now: new Date(),
      send: resendSender(config.apiKey, config.from),
      siteUrl: config.siteUrl,
      adminEmail: config.adminEmail,
      secret: config.secret,
      settings: await loadTripSettings(knex),
      onlyBookingRequestId: bookingRequestId,
    });
  } catch (err: any) {
    strapi.log.error(`[trip-confirmation] immediate delivery failed: ${err?.message || err}`);
  }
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
      if (!result.idempotent) await sendNow(result.bookingRequestId);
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
