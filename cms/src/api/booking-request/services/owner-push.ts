// Web Push to owners (free stage, layer 2). Subscriptions live in owner_push_subscriptions; sending goes through
// the booking_trip_messages outbox like the e-mails. Database access only through the passed knex/transaction.
import webpush from "web-push";

import type { PushPayload } from "./trip-confirmation-texts";

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

export class PushRejection extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

export function vapidFromEnv(env: NodeJS.ProcessEnv): VapidConfig | null {
  const publicKey = String(env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(env.VAPID_SUBJECT || "").trim();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) return null;
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(privateKey)) return null;
  if (!/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

// Only the browsers' own push services. The server POSTs to the endpoint, so an arbitrary URL would let
// anyone make our server call any address.
const PUSH_HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.username && !u.password && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export type SubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };
export const MAX_SUBSCRIPTIONS_PER_OWNER = 10;

export function parseSubscription(raw: unknown): SubscriptionInput {
  const s = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const keys = s.keys && typeof s.keys === "object" ? s.keys : {};
  if (!isAllowedPushEndpoint(s.endpoint)) throw new PushRejection("push_endpoint_not_allowed");
  const p256dh = String(keys.p256dh || "");
  const auth = String(keys.auth || "");
  if (!/^[A-Za-z0-9_-]{20,200}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,100}={0,2}$/.test(auth)) {
    throw new PushRejection("push_keys_invalid");
  }
  return { endpoint: s.endpoint, keys: { p256dh, auth } };
}

function langOf(raw: unknown): "en" | "ru" | "me" {
  return raw === "ru" || raw === "me" ? raw : "en";
}

export async function saveSubscription(
  db: Knexish,
  userId: number,
  sub: SubscriptionInput,
  lang: unknown,
  userAgent: unknown
): Promise<void> {
  if (!Number.isInteger(userId) || userId <= 0) throw new PushRejection("owner_required");
  const active = Number(
    rowsOf(
      await db.raw(
        `SELECT count(*)::int AS n FROM public.owner_push_subscriptions
         WHERE user_id = ? AND disabled_at IS NULL AND endpoint <> ?`,
        [userId, sub.endpoint]
      )
    )[0]?.n ?? 0
  );
  if (active >= MAX_SUBSCRIPTIONS_PER_OWNER) throw new PushRejection("too_many_devices");
  await db.raw(
    `INSERT INTO public.owner_push_subscriptions (user_id, endpoint, p256dh, auth, lang, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, lang = EXCLUDED.lang,
           user_agent = EXCLUDED.user_agent, updated_at = now(), failure_count = 0, disabled_at = NULL`,
    [userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, langOf(lang), String(userAgent || "").slice(0, 300) || null]
  );
}

export async function removeSubscription(db: Knexish, userId: number, endpoint: unknown): Promise<number> {
  if (typeof endpoint !== "string") return 0;
  const res = await db.raw(
    `UPDATE public.owner_push_subscriptions SET disabled_at = now(), updated_at = now()
     WHERE user_id = ? AND endpoint = ? AND disabled_at IS NULL`,
    [userId, endpoint]
  );
  return Number(res?.rowCount ?? 0);
}

export async function countActiveSubscriptions(db: Knexish, userId: number): Promise<number> {
  return Number(
    rowsOf(
      await db.raw(
        `SELECT count(*)::int AS n FROM public.owner_push_subscriptions WHERE user_id = ? AND disabled_at IS NULL`,
        [userId]
      )
    )[0]?.n ?? 0
  );
}

export type PushSendResult = "sent" | "gone" | "failed";
export type PushSender = (sub: SubscriptionInput, payload: PushPayload) => Promise<PushSendResult>;

export function webPushSender(vapid: VapidConfig): PushSender {
  return async (sub, payload) => {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), {
        vapidDetails: { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
        TTL: 6 * 3600,
        urgency: "high",
        timeout: 10_000,
      });
      return "sent";
    } catch (err: any) {
      const code = Number(err?.statusCode);
      return code === 404 || code === 410 ? "gone" : "failed";
    }
  };
}

// Sends to every active device of the owner. Returns how many devices got it.
export async function pushToOwner(
  db: Knexish,
  userId: number,
  payload: PushPayload,
  send: PushSender
): Promise<{ devices: number; delivered: number; failed: number }> {
  const subs = rowsOf(
    await db.raw(
      `SELECT id, endpoint, p256dh, auth FROM public.owner_push_subscriptions
       WHERE user_id = ? AND disabled_at IS NULL ORDER BY id`,
      [userId]
    )
  );
  let delivered = 0;
  let failed = 0;
  for (const s of subs) {
    const result = await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
    if (result === "sent") {
      delivered += 1;
      await db.raw(
        `UPDATE public.owner_push_subscriptions SET last_success_at = now(), failure_count = 0 WHERE id = ?`,
        [s.id]
      );
    } else if (result === "gone") {
      await db.raw(`UPDATE public.owner_push_subscriptions SET disabled_at = now() WHERE id = ?`, [s.id]);
    } else {
      failed += 1;
      await db.raw(
        `UPDATE public.owner_push_subscriptions
         SET failure_count = failure_count + 1,
             disabled_at = CASE WHEN failure_count + 1 >= 5 THEN now() ELSE disabled_at END
         WHERE id = ?`,
        [s.id]
      );
    }
  }
  return { devices: subs.length, delivered, failed };
}

export async function ownerUserIdForRequest(db: Knexish, bookingRequestId: number): Promise<number | null> {
  const r = rowsOf(
    await db.raw(
      `SELECT b.owner_user_id
       FROM public.bookings bk JOIN public.boats b ON b.id = bk.boat_id
       WHERE bk.booking_request_id = ? ORDER BY bk.id DESC LIMIT 1`,
      [bookingRequestId]
    )
  )[0];
  const id = Number(r?.owner_user_id);
  return Number.isInteger(id) && id > 0 ? id : null;
}
