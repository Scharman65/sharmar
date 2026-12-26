import { factories } from "@strapi/strapi";
import { boatDocumentForRequest, calendarBusyOver, refreshBeforeDecision } from "../../booking/services/calendar-sync";
import { enqueue as enqueueBookingMessages } from "../services/trip-confirmation";
import { deliverBookingMessagesNow } from "../services/notify-now";
import crypto from "crypto";
import { randomUUID } from "crypto";
import { hashOwnerToken, isInternalSecretAuthorized, rejectNotInternal, safeEqual } from "../../../utils/internalSecret";
import { localizedColumnSql, siteLangOf } from "../../../utils/localizedTitle";
import {
  decideBookingMode,
  guestIdentityKeys,
  planNewRequest,
  planOwnerApproval,
  type LifecycleSettings,
  type TimingRule,
} from "../services/lifecycle";
import {
  attachHoldToRequest,
  expireLifecycle,
  loadBoatBookingInfo,
  loadGuestPendingLimit,
  loadLifecycleSettings,
  loadTimingRules,
  lockGuestAndCountPendingOverlaps,
  lockHoldByPublicId,
  lockRequestByPublicToken,
  lockSlotForRequest,
  ownerHasCompletedRental,
  recordRequestEvent,
  releaseSlot,
  setSlotExpiry,
} from "../services/lifecycle-db";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The language the guest booked in: every later guest email uses it, whoever triggers the email.
const GUEST_LOCALES = new Set(["en", "ru", "me"]);
function normalizeGuestLocale(value: unknown): "en" | "ru" | "me" | null {
  const v = typeof value === "string" ? value.trim().toLowerCase() : "";
  return GUEST_LOCALES.has(v) ? (v as "en" | "ru" | "me") : null;
}

// A business rule refused the operation; nothing was written (the transaction is rolled back).
class LifecycleRejection extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

function lifecycleConflict(ctx: any, code: string) {
  ctx.status = 409;
  ctx.body = { error: code, code };
}

// Fields the frontend needs to notify the guest about an owner decision.
async function loadDecisionPayload(id: number) {
  const br: any = await strapi.db.query("api::booking-request.booking-request").findOne({
    where: { id },
    populate: { boat: { select: ["title", "slug"] } },
  });
  if (!br) return {};
  // The decision e-mail goes to the guest, so the boat is named in the guest's language (26.12.2026).
  const titled = await strapi.db.connection.raw(
    `SELECT ${localizedColumnSql("boats", "title", "b", "br.guest_locale")} AS title
       FROM public.booking_requests br
       JOIN public.booking_requests_boat_lnk bl ON bl.booking_request_id = br.id
       JOIN public.boats b ON b.id = bl.boat_id
      WHERE br.id = ? LIMIT 1`,
    [id]
  );
  const guestBoatTitle = (titled?.rows?.[0] ?? (Array.isArray(titled?.[0]) ? titled[0][0] : null))?.title ?? null;
  return {
    status: br.status,
    booking_mode: br.booking_mode ?? null,
    guest_locale: br.guest_locale ?? null,
    public_token: br.public_token,
    full_name: br.full_name,
    email: br.email,
    start_datetime: br.start_datetime,
    end_datetime: br.end_datetime,
    owner_response_due_at: br.owner_response_due_at ?? null,
    payment_due_at: br.payment_due_at ?? null,
    owner_amount: br.owner_amount,
    marketplace_fee_amount: br.marketplace_fee_amount,
    customer_total_amount: br.customer_total_amount,
    currency: br.currency,
    boat_title: guestBoatTitle ?? br.boat?.title ?? br.boat?.slug ?? null,
  };
}


function requireOwnerActionToken(ctx: any): boolean {
  const expected = String(process.env.SHARMAR_OWNER_ACTION_TOKEN || "").trim();
  if (!expected) {
    ctx.status = 500;
    ctx.body = { error: "Server misconfigured (missing owner action token)" };
    return false;
  }

  const raw = ctx.request?.headers?.["x-owner-action-token"];
  const got = (Array.isArray(raw) ? String(raw[0] || "") : String(raw || "")).trim();

  if (!got || !safeEqual(got, expected)) {
    ctx.status = 401;
    ctx.body = { error: "Unauthorized" };
    return false;
  }
  return true;
}

function extractData(body: any): any {
  if (!body) return {};
  if (body.data && typeof body.data === "object") return body.data;
  return body;
}

function extractPublicToken(body: any): string | null {
  const data = extractData(body);
  if (typeof data.public_token === "string" && data.public_token.trim().length > 0) {
    return data.public_token.trim();
  }
  return null;
}

// Fields a booking request may be created with. Everything else (status, admin
// notes, payment links, decisions...) is controlled by the server only.
const BOOKING_REQUEST_CREATE_FIELDS = [
  "full_name",
  "phone",
  "email",
  "start_datetime",
  "end_datetime",
  "people_count",
  "need_skipper",
  "notes",
  "boat",
  "experience",
  "public_token",
  "owner_token_hash",
  "owner_amount",
  "marketplace_fee_amount",
  "customer_total_amount",
  "currency",
  "contact_method",
  "fingerprint",
  "source_ip",
  "user_agent",
];

function pickCreateFields(data: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!data || typeof data !== "object") return out;
  for (const key of BOOKING_REQUEST_CREATE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(data, key)) out[key] = data[key];
  }
  return out;
}

function stableStringify(v: any): string {
  if (v === null || v === undefined) return "null";
  if (typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + stableStringify((v as any)[k])).join(",") + "}";
}

function sha256Hex(s: string): string {
  return crypto.createHash("sha256").update(s, "utf8").digest("hex");
}

function isUniqueViolationForPublicToken(err: any): boolean {
  const message = String(err?.message || "");
  const code = String(err?.code || "");
  const details = String(err?.details || "");
  return (
    code === "23505" ||
    message.includes("duplicate key value violates unique constraint") ||
    message.includes("booking_requests_public_token_uidx") ||
    details.includes("booking_requests_public_token_uidx")
  );
}

function parseDate(value: any): Date | null {
  if (typeof value !== "string") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function isCleanSucceededPayment(status: string): boolean {
  return status.trim().toLowerCase() === "succeeded";
}

export default factories.createCoreController(
  "api::booking-request.booking-request",
  ({ strapi }) => ({
    async create(ctx) {
      if (!isInternalSecretAuthorized(ctx)) return rejectNotInternal(ctx);
      const body = ctx.request.body;
      const data: any = { ...pickCreateFields(extractData(body)), status: "pending" };
      const publicToken = extractPublicToken(body);

      try {
        const created = await strapi.entityService.create("api::booking-request.booking-request", {
          data,
        });
        ctx.status = 201;
        ctx.body = created;
      } catch (err: any) {
        if (publicToken && isUniqueViolationForPublicToken(err)) {
          ctx.status = 409;
          ctx.body = { error: "public_token already exists" };
          return;
        }
        throw err;
      }
    },

    async idempotentCreate(ctx) {
      if (!isInternalSecretAuthorized(ctx)) return rejectNotInternal(ctx);
      const body = ctx.request.body;
      const data: any = { ...pickCreateFields(extractData(body)), status: "pending" };

      const raw = ctx?.request?.headers?.["idempotency-key"] ?? "";
      const idemKey = (Array.isArray(raw) ? String(raw[0] || "") : String(raw || "")).trim();
      if (!idemKey) {
        ctx.status = 400;
        ctx.body = { error: "Idempotency-Key header is required" };
        return;
      }

      const endpoint = "POST:/api/booking-requests-idempotent";
      const requestHash = sha256Hex(stableStringify(data));
      const knex = strapi.db.connection;

      const existing = await knex("idempotency_keys").where({ key: idemKey, endpoint }).first();
      if (existing) {
        if (String(existing.request_hash) !== requestHash) {
          ctx.status = 409;
          ctx.body = { error: "Idempotency-Key conflict (payload differs)" };
          return;
        }

        let out = existing.response_body;
        if (existing.booking_id) {
          const entity = await strapi.db
            .query("api::booking-request.booking-request")
            .findOne({ where: { id: existing.booking_id } });
          if (entity) out = entity;
        }

        ctx.set("X-Idempotency-Replayed", "true");
        ctx.status = Number(existing.response_status) || 200;
        ctx.body = out;
        return;
      }

      try {
        const created = await strapi.entityService.create("api::booking-request.booking-request", {
          data,
        });

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        try {
          await knex("idempotency_keys").insert({
            key: idemKey,
            endpoint,
            request_hash: requestHash,
            response_status: 201,
            response_body: { id: created?.id ?? null },
            booking_id: created?.id ?? null,
            expires_at: expiresAt,
          });
        } catch (e) {
          const code = String(e?.code || "");
          const msg = String(e?.message || "");
          const detail = String(e?.detail || "");
          const constraint = String(e?.constraint || "");
          const isUnique =
            code === "23505" ||
            constraint.includes("idempotency_keys_key_endpoint_key") ||
            msg.includes("idempotency_keys_key_endpoint_key") ||
            detail.includes("idempotency_keys_key_endpoint_key");

          if (!isUnique) throw e;

          const raced = await knex("idempotency_keys").where({ key: idemKey, endpoint }).first();
          if (!raced) throw e;

          if (String(raced.request_hash) !== requestHash) {
            ctx.status = 409;
            ctx.body = { error: "Idempotency-Key conflict (payload differs)" };
            return;
          }

          let out = raced.response_body;
          if (raced.booking_id) {
            const entity = await strapi.db
              .query("api::booking-request.booking-request")
              .findOne({ where: { id: raced.booking_id } });
            if (entity) out = entity;
          }

          ctx.set("X-Idempotency-Replayed", "true");
          ctx.status = Number(raced.response_status) || 200;
          ctx.body = out;
          return;
        }

        ctx.set("X-Idempotency-Replayed", "false");
        ctx.status = 201;
        ctx.body = created;
      } catch (err) {
        const token = extractPublicToken(body);
        if (token && isUniqueViolationForPublicToken(err)) {
          const existing2 = await strapi.db
            .query("api::booking-request.booking-request")
            .findOne({ where: { public_token: token } });

          ctx.status = 409;
          ctx.body = { error: "public_token already exists", existing_id: existing2?.id ?? null };
          return;
        }
        throw err;
      }
    },


    // ADR-0003 §4: a booking request is always created from a live slot hold of the same boat and time.
    // The server decides the booking mode and deadlines; status, slot link and journal are written atomically.
    async requestCreate(ctx) {
      if (!isInternalSecretAuthorized(ctx)) return rejectNotInternal(ctx);
      const body = ctx.request.body;
      const raw = extractData(body);
      const data = pickCreateFields(raw);

      const fullName = data.full_name;
      const phone = data.phone;
      const startRaw = data.start_datetime;
      const endRaw = data.end_datetime;

      if (!fullName || typeof fullName !== "string" || fullName.trim().length === 0) {
        return ctx.badRequest("full_name must be defined");
      }
      if (!phone || typeof phone !== "string" || phone.trim().length === 0) {
        return ctx.badRequest("phone must be defined");
      }

      const start = parseDate(startRaw);
      const end = parseDate(endRaw);
      if (!start) return ctx.badRequest("start_datetime must be a valid datetime");
      if (!end) return ctx.badRequest("end_datetime must be a valid datetime");
      if (end.getTime() <= start.getTime()) return ctx.badRequest("end_datetime must be after start_datetime");

      const boatId = Number.parseInt(String(data.boat ?? ""), 10);
      if (!Number.isFinite(boatId) || boatId <= 0) return ctx.badRequest("boat must be defined");

      const holdPublicId = typeof raw?.hold_public_id === "string" ? raw.hold_public_id.trim() : "";
      if (!UUID_RE.test(holdPublicId)) {
        return lifecycleConflict(ctx, "hold_required");
      }

      const publicToken = extractPublicToken(body);
      const ip = String(ctx.request?.ip || "");
      const ua = String(ctx.request?.header?.["user-agent"] || "");

      const merged: any = {
        ...data,
        source_ip: data.source_ip ?? ip,
        user_agent: data.user_agent ?? ua,
        guest_locale: normalizeGuestLocale(raw?.guest_locale),
      };

      if (!merged.fingerprint) {
        merged.fingerprint = sha256Hex(
          stableStringify({
            full_name: merged.full_name,
            phone: merged.phone,
            start: merged.start_datetime,
            end: merged.end_datetime,
            boat: merged.boat ?? null,
          })
        );
      }

      const knex = strapi.db.connection;
      let rules: TimingRule[];
      let settings: LifecycleSettings;
      let boat: Awaited<ReturnType<typeof loadBoatBookingInfo>>;
      let ownerCompleted: boolean;
      let guestPendingLimit: number;
      try {
        await expireLifecycle(knex);
        [rules, settings, boat, ownerCompleted, guestPendingLimit] = await Promise.all([
          loadTimingRules(knex),
          loadLifecycleSettings(knex),
          loadBoatBookingInfo(knex, boatId),
          ownerHasCompletedRental(knex, boatId),
          loadGuestPendingLimit(knex),
        ]);
      } catch (err: any) {
        strapi.log.error(`[booking-lifecycle] config load failed: ${String(err?.message || err)}`);
        ctx.status = 503;
        ctx.body = { error: "booking_lifecycle_unavailable" };
        return;
      }
      if (!boat) return lifecycleConflict(ctx, "boat_not_found");

      const mode = decideBookingMode({ instantBookingEnabled: boat.instantBooking, ownerHasCompletedRental: ownerCompleted });

      try {
        const created = await strapi.db.transaction(async ({ trx }) => {
          const hold = await lockHoldByPublicId(trx, holdPublicId);
          const now = new Date();
          if (!hold) throw new LifecycleRejection("hold_not_found");
          if (hold.status !== "hold" || !hold.expiresAt || hold.expiresAt.getTime() <= now.getTime()) {
            throw new LifecycleRejection("hold_expired");
          }
          if (hold.bookingRequestId !== null) throw new LifecycleRejection("hold_already_used");
          if (!hold.boatDocumentId || hold.boatDocumentId !== boat.documentId) throw new LifecycleRejection("hold_mismatch");
          if (hold.slotStartUtc.getTime() !== start.getTime() || hold.slotEndUtc.getTime() !== end.getTime()) {
            throw new LifecycleRejection("hold_mismatch");
          }

          const plan = planNewRequest({ mode, now, start, holdExpiresAt: hold.expiresAt, rules, settings });
          if ("code" in plan) throw new LifecycleRejection(plan.code);

          // Calendar protection (C2): one guest cannot block the same time with many unpaid requests.
          const guestKeys = guestIdentityKeys({ email: merged.email, phone: merged.phone });
          const pendingSameTime = await lockGuestAndCountPendingOverlaps(trx, guestKeys, start, end);
          if (pendingSameTime >= guestPendingLimit) throw new LifecycleRejection("too_many_pending_requests");

          const entity: any = await strapi.entityService.create("api::booking-request.booking-request", {
            data: {
              ...merged,
              status: plan.status,
              booking_mode: plan.mode,
              owner_response_due_at: plan.ownerResponseDueAt,
              payment_due_at: plan.paymentDueAt,
              cancellation_policy_version: settings.cancellationPolicyVersion,
            },
          });

          await attachHoldToRequest(trx, hold.id, Number(entity.id), plan.holdExpiresAt);
          await recordRequestEvent(trx, {
            bookingRequestId: Number(entity.id),
            fromStatus: null,
            toStatus: plan.status,
            actor: "client",
            reason: "request_created",
            details: { booking_mode: plan.mode, hold_id: hold.id },
          });
          // Free notification stage: the owner's devices get a push about a request that waits for an answer.
          if (plan.status === "pending_owner") {
            await enqueueBookingMessages(trx, Number(entity.id), ["owner_push_new_request"], now);
          }
          return entity;
        });

        if (created && (created as any).status === "pending_owner") {
          await deliverBookingMessagesNow(strapi, Number((created as any).id));
        }
        ctx.status = 201;
        ctx.body = created;
      } catch (err: any) {
        if (err instanceof LifecycleRejection) {
          // The slot is not usable for this request; release it right away instead of waiting for expiry.
          if (err.code === "request_mode_unavailable" || err.code === "too_close_to_start" || err.code === "too_many_pending_requests") {
            await knex.raw(
              `UPDATE public.bookings SET status = 'expired' WHERE public_id = ?::uuid AND status = 'hold' AND booking_request_id IS NULL`,
              [holdPublicId]
            );
          }
          return lifecycleConflict(ctx, err.code);
        }
        if (publicToken && isUniqueViolationForPublicToken(err)) {
          ctx.status = 409;
          ctx.body = { error: "public_token already exists" };
          return;
        }
        throw err;
      }
    },

    // ADR-0003 §4.2: the owner approves a request-mode booking; the guest then gets a payment window.
    async requestApprove(ctx) {
      if (!requireOwnerActionToken(ctx)) return;
      const token = String(ctx.params?.token || "").trim();
      if (!token) return ctx.badRequest("Missing token");

      const knex = strapi.db.connection;
      // Calendar sync (26.12.2026): links of the boat not read in the last 5 minutes are read first.
      const calendar = await refreshBeforeDecision(knex, await boatDocumentForRequest(knex, { publicToken: token }), { now: new Date() });
      let rules: TimingRule[];
      let settings: LifecycleSettings;
      try {
        await expireLifecycle(knex);
        [rules, settings] = await Promise.all([loadTimingRules(knex), loadLifecycleSettings(knex)]);
      } catch (err: any) {
        strapi.log.error(`[booking-lifecycle] config load failed: ${String(err?.message || err)}`);
        ctx.status = 503;
        ctx.body = { error: "booking_lifecycle_unavailable" };
        return;
      }

      try {
        const result = await strapi.db.transaction(async ({ trx }) => {
          const br = await lockRequestByPublicToken(trx, token);
          if (!br) throw new LifecycleRejection("booking_request_not_found");
          if (br.status === "approved_awaiting_payment") return { id: br.id, idempotent: true };
          if (!br.start) throw new LifecycleRejection("invalid_booking_request");

          const now = new Date();
          const plan = planOwnerApproval({
            status: br.status,
            now,
            start: br.start,
            ownerResponseDueAt: br.ownerResponseDueAt,
            rules,
            settings,
          });
          if ("code" in plan) throw new LifecycleRejection(plan.code);

          const slot = await lockSlotForRequest(trx, br.id);
          if (!slot || slot.status !== "hold" || !slot.expiresAt || slot.expiresAt.getTime() <= now.getTime()) {
            throw new LifecycleRejection("slot_not_held");
          }
          // The time is busy in the owner's other calendar: the guest could not pay for it (closed time), so it
          // is not approved; the owner declines or frees the time there first.
          if (await calendarBusyOver(trx, slot.boatId, slot.slotStartUtc, slot.slotEndUtc)) {
            throw new LifecycleRejection("calendar_busy");
          }
          await setSlotExpiry(trx, slot.id, plan.paymentDueAt);
          await trx.raw(
            `UPDATE public.booking_requests
             SET status = 'approved_awaiting_payment', payment_due_at = ?, approved_at = ?, decided_at = ?, updated_at = ?
             WHERE id = ?`,
            [plan.paymentDueAt.toISOString(), now.toISOString(), now.toISOString(), now.toISOString(), br.id]
          );
          await recordRequestEvent(trx, {
            bookingRequestId: br.id,
            fromStatus: br.status,
            toStatus: "approved_awaiting_payment",
            actor: "owner",
            reason: "owner_approved",
            details: { payment_due_at: plan.paymentDueAt.toISOString() },
          });
          return { id: br.id, idempotent: false };
        });

        const out = await loadDecisionPayload(result.id);
        ctx.status = 200;
        ctx.body = { ok: true, idempotent: result.idempotent, ...out, ...(calendar.warning ? { calendar_warning: calendar.warning } : {}) };
      } catch (err: any) {
        if (err instanceof LifecycleRejection) {
          if (err.code === "booking_request_not_found") return ctx.notFound("Booking request not found");
          return lifecycleConflict(ctx, err.code);
        }
        throw err;
      }
    },

    // ADR-0003 §4.2: the owner declines a request-mode booking; nothing was paid, the slot is released.
    async requestDecline(ctx) {
      if (!requireOwnerActionToken(ctx)) return;
      const token = String(ctx.params?.token || "").trim();
      if (!token) return ctx.badRequest("Missing token");

      const reqData = extractData(ctx.request.body);
      const note = typeof reqData?.decision_note === "string" ? reqData.decision_note.slice(0, 2000) : null;
      const knex = strapi.db.connection;
      await expireLifecycle(knex);

      try {
        const result = await strapi.db.transaction(async ({ trx }) => {
          const br = await lockRequestByPublicToken(trx, token);
          if (!br) throw new LifecycleRejection("booking_request_not_found");
          if (br.status === "declined") return { id: br.id, idempotent: true };
          if (br.status !== "pending_owner") throw new LifecycleRejection("not_pending_owner");

          const now = new Date();
          const slot = await lockSlotForRequest(trx, br.id);
          if (slot) await releaseSlot(trx, slot.id, "cancelled");
          await trx.raw(
            `UPDATE public.booking_requests
             SET status = 'declined', decided_at = ?, decision_note = ?, updated_at = ?
             WHERE id = ?`,
            [now.toISOString(), note, now.toISOString(), br.id]
          );
          await recordRequestEvent(trx, {
            bookingRequestId: br.id,
            fromStatus: br.status,
            toStatus: "declined",
            actor: "owner",
            reason: "owner_declined",
          });
          return { id: br.id, idempotent: false };
        });

        const out = await loadDecisionPayload(result.id);
        ctx.status = 200;
        ctx.body = { ok: true, idempotent: result.idempotent, ...out };
      } catch (err: any) {
        if (err instanceof LifecycleRejection) {
          if (err.code === "booking_request_not_found") return ctx.notFound("Booking request not found");
          return lifecycleConflict(ctx, err.code);
        }
        throw err;
      }
    },

    async ownerConfirm(ctx) {
      if (!requireOwnerActionToken(ctx)) return;

      const token = String(ctx.params?.token || "").trim();
      if (!token) return ctx.badRequest("Missing token");

      const knex = strapi.db.connection;

      // Load booking_request by public_token
      const br = await strapi.db
        .query("api::booking-request.booking-request")
        .findOne({ where: { public_token: token } });

      if (!br) return ctx.notFound("Booking request not found");

      const brStatus = String(br.status || "").toLowerCase();
      if (brStatus === "confirmed" || brStatus === "declined") {
        ctx.status = 200;
        ctx.body = br;
        return;
      }

      if (brStatus !== "paid_pending_owner") {
        return ctx.conflict("Not in paid_pending_owner; cannot owner-confirm");
      }

      // Resolve payment_intent_id (provider_intent_id) from payments table
      const pay = await knex
        .select("provider_intent_id", "status")
        .from("public.payments")
        .where({ provider: "stripe", booking_request_id: br.id })
        .orderByRaw("coalesce(updated_at, created_at) desc nulls last, id desc")
        .first();

      const intentId = String((pay && pay.provider_intent_id) || "").trim();
      if (!intentId) return ctx.conflict("payment_intent_id not found for booking_request");

      const paymentStatus = String((pay && pay.status) || "").toLowerCase();
      if (paymentStatus !== "succeeded") {
        const stripe = strapi.service("api::payment.payment").getStripeClient();
        let pi;
        try {
          pi = await stripe.paymentIntents.retrieve(intentId);
        } catch (e: any) {
          ctx.status = 502;
          ctx.body = { error: "stripe_retrieve_failed", provider_intent_id: intentId, message: String((e && e.message) || "unknown") };
          return;
        }

        const providerStatus = String((pi && pi.status) || "").toLowerCase();

        if (providerStatus === "requires_capture") {
          try {
            pi = await stripe.paymentIntents.capture(intentId, {}, { idempotencyKey: "owner_confirm_capture:" + intentId });
          } catch (e: any) {
            const msg = String((e && (e.message || (e.raw && e.raw.message))) || "").toLowerCase();
            const code = String((e && (e.code || (e.raw && e.raw.code))) || "").toLowerCase();
            const maybeAlready = msg.includes("already") || code.includes("payment_intent_unexpected_state");
            if (maybeAlready) {
              pi = await stripe.paymentIntents.retrieve(intentId);
            } else {
              ctx.status = 502;
              ctx.body = { error: "stripe_capture_failed", provider_intent_id: intentId, message: String((e && e.message) || "unknown") };
              return;
            }
          }
        }

        const finalProviderStatus = String((pi && pi.status) || "").toLowerCase();
        if (finalProviderStatus !== "succeeded") {
          ctx.status = 409;
          ctx.body = { error: "payment_not_captured", provider_intent_id: intentId, provider_status: finalProviderStatus };
          return;
        }

        await knex("public.payments")
          .where({ provider: "stripe", provider_intent_id: intentId })
          .whereNotIn("status", ["succeeded", "canceled"])
          .update({
            status: "succeeded",
            metadata: knex.raw(
              "coalesce(metadata, '{}'::jsonb) || ?::jsonb",
              [JSON.stringify({
                provider_status: finalProviderStatus,
                capture_completed_at: new Date().toISOString(),
                last_action: "owner_confirm_capture"
              })]
            ),
            updated_at: knex.fn.now()
          });
      }

      await knex.transaction(async (trx) => {
        await trx.raw("select pg_advisory_xact_lock(hashtext(?))", ["owner_decision:" + intentId]);

        const b0 = await trx.raw(
          "select id, status, payment_intent_id from public.bookings where payment_intent_id = ? limit 1",
          [intentId]
        );
        const b = (b0 && (b0.rows?.[0] || (Array.isArray(b0[0]) ? b0[0][0] : null))) || null;
        if (!b) {
          ctx.status = 409;
          ctx.body = { error: "booking_not_found_for_intent", provider_intent_id: intentId };
          return;
        }

        const bst = String(b.status || "").toLowerCase();
        if (bst === "confirmed") {
          // idempotent
        } else if (bst !== "paid_pending_owner") {
          ctx.status = 409;
          ctx.body = { error: "booking_not_in_paid_pending_owner", status: b.status, provider_intent_id: intentId };
          return;
        } else {
          await trx.raw(
            `update public.bookings
                set status = \x27deposit_paid\x27::text,
                    owner_decision = \x27confirmed\x27::text,
                    owner_decision_at = coalesce(owner_decision_at, now()),
                    confirmed_at = coalesce(confirmed_at, now()),
                    declined_at = null,
                    decline_reason = null,
                    expires_at = null,
                    owner_decision_by = owner_decision_by
              where id = ?`,
            [b.id]
          );
        }

        await trx.raw(
          `update public.booking_requests
              set status = \x27confirmed\x27::text,
                  updated_at = now(),
                  decided_at = case when decided_at is null then now() else decided_at end
            where id = ?`,
          [br.id]
        );
      });

      const out = await strapi.db
        .query("api::booking-request.booking-request")
        .findOne({ where: { id: br.id } });

      ctx.status = 200;
      ctx.body = { ok: true, status: "confirmed", booking_request: out, public_token: token };
    },

    async ownerRefund(ctx) {
      if (!requireOwnerActionToken(ctx)) return;

      const token = String(ctx.params?.token || "").trim();
      if (!token) return ctx.badRequest("Missing token");

      const br = await strapi.db
        .query("api::booking-request.booking-request")
        .findOne({ where: { public_token: token } });

      if (!br) return ctx.notFound("Booking request not found");

      ctx.status = 409;
      ctx.body = {
        ok: false,
        code: "external_refund_only",
        error: "external_refund_only",
      };
    },

    async ownerDecline(ctx) {
      if (!requireOwnerActionToken(ctx)) return;

      const token = String(ctx.params?.token || "").trim();
      if (!token) return ctx.badRequest("Missing token");

      const body = ctx.request.body;
      const reqData = (body && body.data && typeof body.data === "object") ? body.data : (body || {});
      const reason = (typeof reqData?.decline_reason === "string" && reqData.decline_reason.trim())
        ? reqData.decline_reason.trim()
        : null;

      const knex = strapi.db.connection;

      const br = await strapi.db
        .query("api::booking-request.booking-request")
        .findOne({ where: { public_token: token } });

      if (!br) return ctx.notFound("Booking request not found");

      const brStatus = String(br.status || "").toLowerCase();
      if (brStatus === "declined") {
        ctx.status = 200;
        ctx.body = { ok: true, status: "declined", booking_request: br, public_token: token };
        return;
      }
      if (brStatus === "confirmed") {
        return ctx.conflict("Final state; cannot owner-decline");
      }
      if (brStatus !== "paid_pending_owner") {
        return ctx.conflict("Not in paid_pending_owner; cannot owner-decline");
      }

      const pay = await knex
        .select("provider_intent_id", "status")
        .from("public.payments")
        .where({ provider: "stripe", booking_request_id: br.id })
        .orderByRaw("coalesce(updated_at, created_at) desc nulls last, id desc")
        .first();

      const intentId = String((pay && pay.provider_intent_id) || "").trim();
      if (!intentId) return ctx.conflict("payment_intent_id not found for booking_request");

      await knex.transaction(async (trx) => {
        await trx.raw("select pg_advisory_xact_lock(hashtext(?))", ["owner_decision:" + intentId]);

        const b0 = await trx.raw(
          "select id, status, payment_intent_id, refund_id from public.bookings where payment_intent_id = ? limit 1",
          [intentId]
        );
        const b = (b0 && (b0.rows?.[0] || (Array.isArray(b0[0]) ? b0[0][0] : null))) || null;
        if (!b) {
          ctx.status = 409;
          ctx.body = { error: "booking_not_found_for_intent", provider_intent_id: intentId };
          return;
        }

        const bst = String(b.status || "").toLowerCase();
        if (bst === "declined") {
          // idempotent
          return;
        }
        if (bst === "confirmed") {
          ctx.status = 409;
          ctx.body = { error: "booking_already_confirmed", provider_intent_id: intentId };
          return;
        }
        if (bst !== "paid_pending_owner") {
          ctx.status = 409;
          ctx.body = { error: "booking_not_in_paid_pending_owner", status: b.status, provider_intent_id: intentId };
          return;
        }

        const paymentStatus = String((pay && pay.status) || "").toLowerCase();
        const requiresExternalRefund = isCleanSucceededPayment(paymentStatus);

        await trx.raw(
          `update public.bookings
              set status = \x27expired\x27::text,
                  owner_decision = \x27declined\x27::text,
                  owner_decision_at = coalesce(owner_decision_at, now()),
                  declined_at = coalesce(declined_at, now()),
                  confirmed_at = null,
                  decline_reason = coalesce(decline_reason, ?)
            where id = ?`,
          [reason, b.id]
        );

        await trx.raw(
          `update public.booking_requests
              set status = \x27declined\x27::text,
                  external_refund_status = case when ? then \x27required\x27::text else coalesce(external_refund_status, \x27none\x27) end,
                  external_refund_marked_at = case when ? then coalesce(external_refund_marked_at, now()) else external_refund_marked_at end,
                  external_refund_completed_at = case when ? then null else external_refund_completed_at end,
                  updated_at = now(),
                  decided_at = case when decided_at is null then now() else decided_at end,
                  decision_note = coalesce(decision_note, ?)
            where id = ?`,
          [requiresExternalRefund, requiresExternalRefund, requiresExternalRefund, reason, br.id]
        );
      });

      const out = await strapi.db
        .query("api::booking-request.booking-request")
        .findOne({ where: { id: br.id } });

      ctx.status = 200;
      ctx.body = { ok: true, status: "declined", booking_request: out, public_token: token, provider_intent_id: intentId };
    },

    // Internal: map a secret owner link token to the booking's public token.
    async resolveOwnerToken(ctx) {
      if (!isInternalSecretAuthorized(ctx)) return rejectNotInternal(ctx);
      const body = ctx.request?.body || {};
      const ownerToken = typeof body.owner_token === "string" ? body.owner_token.trim() : "";
      ctx.set("cache-control", "no-store");
      if (!ownerToken || ownerToken.length < 20 || ownerToken.length > 200) {
        ctx.status = 404;
        ctx.body = { ok: false, error: "not_found" };
        return;
      }
      const row = await strapi.db.connection("booking_requests")
        .select("id", "public_token")
        .where({ owner_token_hash: hashOwnerToken(ownerToken) })
        .orderBy("id", "desc")
        .first();
      if (!row || !row.public_token) {
        ctx.status = 404;
        ctx.body = { ok: false, error: "not_found" };
        return;
      }
      // The owner opened the secret owner link: the "owner has not opened the request" alert is no longer needed.
      try {
        await strapi.db.connection.raw(
          `UPDATE public.booking_requests SET viewed_at = (now() AT TIME ZONE 'UTC') WHERE id = ? AND viewed_at IS NULL`,
          [row.id]
        );
      } catch (err: any) {
        strapi.log.warn(`[owner-link] viewed_at not recorded: ${String(err?.message || err)}`);
      }
      ctx.status = 200;
      ctx.body = { ok: true, public_token: row.public_token };
    },

    async statusByToken(ctx) {
      const token = String((ctx.params && ctx.params.token) || "").trim();

      if (!token) {
        ctx.status = 400;
        ctx.body = { error: "token_required" };
        return;
      }

      // Lazy expiry: a passed owner/payment deadline is reflected before the status is shown.
      try {
        await expireLifecycle(strapi.db.connection);
      } catch (err: any) {
        strapi.log.error(`[booking-lifecycle] expiry failed: ${String(err?.message || err)}`);
      }

      const brRes = await strapi.db.connection.raw(
        `
        select
          br.id,
          br.status,
          br.public_token,
          br.full_name,
          br.phone,
          br.email,
          br.start_datetime,
          br.end_datetime,
          br.people_count,
          br.need_skipper,
          br.notes,
          br.owner_amount,
          br.marketplace_fee_amount,
          br.customer_total_amount,
          br.currency,
          br.decided_at,
          br.approved_at,
          br.decision_note,
          br.created_at,
          br.updated_at,
          br.booking_mode,
          br.guest_locale,
          to_char(br.owner_response_due_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as owner_response_due_at,
          to_char(br.payment_due_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as payment_due_at,
          b.id as boat_id,
          b.document_id as boat_document_id,
          ${localizedColumnSql("boats", "title", "b", "coalesce(?::text, br.guest_locale)")} as boat_title,
          b.slug as boat_slug,
          e.id as experience_id,
          e.document_id as experience_document_id,
          ${localizedColumnSql("experiences", "title", "e", "coalesce(?::text, br.guest_locale)")} as experience_title,
          e.slug as experience_slug,
          e.duration_hours as experience_duration_hours,
          e.price as experience_price,
          e.currency as experience_currency
        from public.booking_requests br
        left join public.booking_requests_boat_lnk bl
          on bl.booking_request_id = br.id
        left join public.boats b
          on b.id = bl.boat_id
        left join public.booking_requests_experience_lnk el
          on el.booking_request_id = br.id
        left join public.experiences e
          on e.id = el.experience_id
        where br.public_token = ?
        order by br.id desc
        limit 1
        `,
        // The page's language (?locale=en|ru|me) names the boat and the route; without it, the guest's language.
        [siteLangOf(ctx.query?.locale), siteLangOf(ctx.query?.locale), token]
      );

      const br =
        (brRes && (brRes.rows?.[0] || (Array.isArray(brRes[0]) ? brRes[0][0] : null))) || null;

      if (!br) {
        ctx.status = 404;
        ctx.body = { error: "booking_request_not_found", public_token: token };
        return;
      }

      const payRes = await strapi.db.connection.raw(
        `select id, provider, provider_intent_id, amount_cents, currency, status, booking_id, created_at, updated_at
           from public.payments
          where booking_request_id = ?
          order by id desc
          limit 1`,
        [br.id]
      );

      const payment =
        (payRes && (payRes.rows?.[0] || (Array.isArray(payRes[0]) ? payRes[0][0] : null))) || null;

      let booking: any = null;

      if (payment && payment.booking_id != null) {
        const bRes = await strapi.db.connection.raw(
          `select id, status, payment_intent_id, refund_id, created_at
             from public.bookings
            where id = ?
            limit 1`,
          [payment.booking_id]
        );

        booking =
          (bRes && (bRes.rows?.[0] || (Array.isArray(bRes[0]) ? bRes[0][0] : null))) || null;
      }

      ctx.status = 200;
      ctx.body = {
        ok: true,
        public_token: token,
        booking_request: {
          id: br.id,
          status: br.status || null,
          public_token: br.public_token || token,
          full_name: br.full_name || null,
          phone: br.phone || null,
          email: br.email || null,
          start_datetime: br.start_datetime || null,
          end_datetime: br.end_datetime || null,
          people_count: br.people_count ?? null,
          need_skipper: br.need_skipper ?? null,
          notes: br.notes || null,
          owner_amount: br.owner_amount ?? null,
          marketplace_fee_amount: br.marketplace_fee_amount ?? null,
          customer_total_amount: br.customer_total_amount ?? null,
          currency: br.currency || null,
          decided_at: br.decided_at || null,
          approved_at: br.approved_at || null,
          decision_note: br.decision_note || null,
          created_at: br.created_at || null,
          updated_at: br.updated_at || null,
          booking_mode: br.booking_mode || null,
          guest_locale: br.guest_locale || null,
          owner_response_due_at: br.owner_response_due_at || null,
          payment_due_at: br.payment_due_at || null,
          boat: br.boat_id
            ? {
                id: br.boat_id,
                document_id: br.boat_document_id || null,
                title: br.boat_title || null,
                slug: br.boat_slug || null,
              }
            : null,
          experience: br.experience_id
            ? {
                id: br.experience_id,
                document_id: br.experience_document_id || null,
                title: br.experience_title || null,
                slug: br.experience_slug || null,
                duration_hours: br.experience_duration_hours ?? null,
                price: br.experience_price ?? null,
                currency: br.experience_currency || null,
              }
            : null,
        },
        payment: payment
          ? {
              id: payment.id,
              provider: payment.provider || null,
              provider_intent_id: payment.provider_intent_id || null,
              amount_cents: payment.amount_cents ?? null,
              currency: payment.currency || null,
              status: payment.status || null,
              booking_id: payment.booking_id || null,
              created_at: payment.created_at || null,
              updated_at: payment.updated_at || null,
            }
          : null,
        booking: booking
          ? {
              id: booking.id,
              status: booking.status || null,
              payment_intent_id: booking.payment_intent_id || null,
              refund_id: booking.refund_id || null,
              created_at: booking.created_at || null,
            }
          : null,
      };
    }

  })
);
