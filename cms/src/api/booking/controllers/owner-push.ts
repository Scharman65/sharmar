// Owner push subscriptions (free stage, layer 2). Called only server-to-server by the Next.js site
// (owner API token), which has already checked the owner's session and passes the owner's user id.
import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import {
  PushRejection,
  countActiveSubscriptions,
  parseSubscription,
  pushToOwner,
  removeSubscription,
  saveSubscription,
  vapidFromEnv,
  webPushSender,
} from "../../booking-request/services/owner-push";
import { normalizeTripLang, pushNotification } from "../../booking-request/services/trip-confirmation-texts";

function requireInternal(ctx: any): boolean {
  ctx.set?.("cache-control", "no-store");
  if (isOwnerInternalAuthorized(ctx)) return true;
  ctx.status = 401;
  ctx.body = { ok: false, error: "owner_api_token_required" };
  return false;
}

function bodyData(ctx: any): Record<string, any> {
  const body = ctx.request?.body || {};
  return body.data && typeof body.data === "object" ? body.data : body;
}

function userIdOf(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function reject(ctx: any, err: unknown) {
  if (err instanceof PushRejection) {
    ctx.status = err.code === "too_many_devices" ? 409 : 400;
    ctx.body = { ok: false, error: err.code };
    return;
  }
  throw err;
}

export default {
  async config(ctx: any) {
    if (!requireInternal(ctx)) return;
    const vapid = vapidFromEnv(process.env);
    const userId = userIdOf(ctx.query?.user_id);
    const devices = userId ? await countActiveSubscriptions(strapi.db.connection as any, userId) : 0;
    ctx.body = { ok: true, enabled: Boolean(vapid), public_key: vapid ? vapid.publicKey : null, devices };
  },

  async subscribe(ctx: any) {
    if (!requireInternal(ctx)) return;
    if (!vapidFromEnv(process.env)) {
      ctx.status = 503;
      ctx.body = { ok: false, error: "push_not_configured" };
      return;
    }
    const data = bodyData(ctx);
    const userId = userIdOf(data.user_id);
    if (!userId) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "owner_required" };
      return;
    }
    try {
      const sub = parseSubscription(data.subscription);
      await saveSubscription(strapi.db.connection as any, userId, sub, data.lang, data.user_agent);
      ctx.body = { ok: true, devices: await countActiveSubscriptions(strapi.db.connection as any, userId) };
    } catch (err) {
      reject(ctx, err);
    }
  },

  async unsubscribe(ctx: any) {
    if (!requireInternal(ctx)) return;
    const data = bodyData(ctx);
    const userId = userIdOf(data.user_id);
    if (!userId) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "owner_required" };
      return;
    }
    const removed = await removeSubscription(strapi.db.connection as any, userId, data.endpoint);
    ctx.body = { ok: true, removed, devices: await countActiveSubscriptions(strapi.db.connection as any, userId) };
  },

  async test(ctx: any) {
    if (!requireInternal(ctx)) return;
    const vapid = vapidFromEnv(process.env);
    if (!vapid) {
      ctx.status = 503;
      ctx.body = { ok: false, error: "push_not_configured" };
      return;
    }
    const data = bodyData(ctx);
    const userId = userIdOf(data.user_id);
    if (!userId) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "owner_required" };
      return;
    }
    const siteUrl = String(process.env.PUBLIC_SITE_URL || process.env.SITE_URL || "").trim();
    if (!/^https:\/\//.test(siteUrl)) {
      ctx.status = 503;
      ctx.body = { ok: false, error: "push_not_configured" };
      return;
    }
    const payload = pushNotification("test", normalizeTripLang(data.lang), siteUrl, null);
    const r = await pushToOwner(strapi.db.connection as any, userId, payload, webPushSender(vapid));
    ctx.body = { ok: true, devices: r.devices, delivered: r.delivered };
  },
};
