import { autoTranslationConfig, isTranslationLocale, translateBoat } from "../../admin-translation/services/auto-translate";
import { readOwnerDocument } from "../../owner-profile/services/private-documents";
import { timingSafeEqual } from "node:crypto";

import {
  AdminBookingRejection,
  applyAdminAction,
  getAdminBooking,
  listAdminBookings,
  parseAdminAction,
  parseAdminBookingFilter,
} from "../services/admin-bookings";
import { buildAdminReport, parseReportLang, parseReportRange } from "../services/admin-reports";
import { ReviewRejection, adminReviews, adminSetHidden } from "../../review/services/reviews";
import {
  AdminClosedTimeRejection,
  adminBoatCalendar,
  adminCloseTime,
  adminOpenTime,
  type JournalWriter,
} from "../services/admin-closed-time";
import { expireLifecycle } from "../../booking-request/services/lifecycle-db";
import { addFeedAndSync, calendarSettings, removeBoatFeed } from "../../booking/services/calendar-sync";
import { rotateExportToken } from "../../booking/services/calendar-export";
import { loadTripSettings } from "../../booking-request/services/trip-confirmation";
import { deliverBookingMessagesNow } from "../../booking-request/services/notify-now";
import {
  RefundBankRejection,
  markRefundBankPaid,
  refundBankKey,
  requestRefundBank,
  revealRefundBank,
} from "../../payment/services/refund-bank";

// Log entries for admin closed time, in the same table as other admin decisions.
function adminClosedTimeJournal(actorRaw: unknown): JournalWriter {
  const actor = typeof actorRaw === "string" && actorRaw.trim() ? actorRaw.trim().slice(0, 160) : "sharmar-admin";
  return async (entry) => {
    await strapi.db.query("api::moderation-event.moderation-event").create({
      data: {
        entity_type: "boat",
        entity_document_id: entry.documentId,
        entity_id: null,
        action: entry.action,
        previous_status: entry.action === "admin_closed_time" ? "open" : "closed",
        new_status: entry.action === "admin_closed_time" ? "closed" : "open",
        comment: entry.comment,
        actor,
        metadata: entry.metadata,
        occurred_at: new Date().toISOString(),
      },
    });
  };
}

// "Not opened" threshold for the admin list; falls back to the shipped default if the setting is unreadable.
async function adminNotOpenedMinutes(knex): Promise<number> {
  try {
    return (await loadTripSettings(knex)).notOpenedMinutes;
  } catch {
    return 30;
  }
}

function publicSiteUrl(): string | null {
  const raw = String(process.env.PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  return /^https:\/\//.test(raw) ? raw : null;
}

const ADMIN_BOOKING_ERROR_STATUS: Record<string, number> = {
  booking_request_not_found: 404,
  booking_closed: 409,
  trip_already_started: 409,
  deadline_not_extendable: 409,
  refund_choice_required: 400,
};

const ROW_LIMIT = 100;

function adminTokens() {
  const paymentsConfig = strapi.config.get("payments") as { adminToken?: string } | undefined;

  return Array.from(
    new Set(
      [
        String(paymentsConfig?.adminToken || "").trim(),
        String(process.env.PAYMENTS_ADMIN_TOKEN || "").trim(),
        String(process.env.SHARMAR_OWNER_ACTION_TOKEN || "").trim(),
      ].filter(Boolean)
    )
  );
}

function tokenMatches(providedToken: string, expectedToken: string) {
  const provided = Buffer.from(providedToken);
  const expected = Buffer.from(expectedToken);

  return (
    provided.length === expected.length &&
    timingSafeEqual(provided, expected)
  );
}

function requestToken(ctx) {
  return String(ctx.request.headers["x-admin-token"] || ctx.request.headers["X-Admin-Token"] || "").trim();
}

function rawRows(result) {
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.[0])) return result[0];
  return [];
}

function firstRawRow(result) {
  return rawRows(result)[0] || null;
}

function nullableString(value) {
  // PostgreSQL timestamps arrive as Date objects; String(date) gave "Sun Aug 02 2026 09:40:04 GMT+0000 (…)" in the admin.
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  return value == null ? null : String(value);
}

function nullableNumber(value) {
  if (value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function nullableBoolean(value) {
  if (value == null) return null;
  return Boolean(value);
}

function invalidAdminToken(ctx) {
  const expectedTokens = adminTokens();

  if (!expectedTokens.length) {
    ctx.status = 503;
    ctx.body = {
      ok: false,
      error: "admin_token_missing",
    };
    return true;
  }

  const providedToken = requestToken(ctx);

  if (
    !providedToken ||
    !expectedTokens.some((expectedToken) =>
      tokenMatches(providedToken, expectedToken)
    )
  ) {
    ctx.status = 401;
    ctx.body = {
      ok: false,
      error: "admin_unauthorized",
    };
    return true;
  }

  return false;
}

function parsePeriod(value) {
  const raw = String(value || "30").trim().toLowerCase();
  if (raw === "all") return "all";
  if (raw === "7") return 7;
  if (raw === "30") return 30;
  if (raw === "90") return 90;
  return null;
}

function parseRecentLimit(value) {
  if (value == null || value === "") return 25;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 100) return null;
  return number;
}

function parseExternalRefundStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  return status === "none" || status === "required" || status === "completed"
    ? status
    : null;
}

type ExternalRefundStatus = "none" | "required" | "completed";
type ExternalRefundTransition =
  | { ok: true; idempotent: boolean }
  | { ok: false; code: "external_refund_transition_invalid" | "external_refund_status_completed_terminal" };

type ExternalRefundTransitionErrorCode =
  Extract<ExternalRefundTransition, { ok: false }>["code"];

type ExternalRefundUpdateResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | ExternalRefundTransitionErrorCode
        | "external_refund_transaction_unavailable"
        | "booking_request_not_found"
        | "external_refund_transition_conflict";
    };

export function resolveExternalRefundTransition(
  current: ExternalRefundStatus,
  next: ExternalRefundStatus
): ExternalRefundTransition {
  if (current === next) return { ok: true, idempotent: true };
  if (current === "completed") return { ok: false, code: "external_refund_status_completed_terminal" };
  if (current === "none" && next === "required") return { ok: true, idempotent: false };
  if (current === "required" && (next === "completed" || next === "none")) {
    return { ok: true, idempotent: false };
  }
  return { ok: false, code: "external_refund_transition_invalid" };
}


function jsonArray(value) {
  if (Array.isArray(value)) return value;

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  return [];
}

async function countTable(tableName: string, warnings: string[], label: string) {
  try {
    const result = await strapi.db.connection.raw(`select count(*)::int as count from ${tableName}`);
    return nullableNumber(firstRawRow(result)?.count) ?? 0;
  } catch (error) {
    warnings.push(`Could not count ${label}.`);
    return null;
  }
}

function mapBookingRequest(row) {
  return {
    id: nullableNumber(row.id),
    public_token: nullableString(row.public_token),
    status: nullableString(row.status),
    locale: nullableString(row.locale),
    customer_name: nullableString(row.customer_name),
    customer_email: nullableString(row.customer_email),
    customer_phone: nullableString(row.customer_phone),
    boat_id: nullableNumber(row.boat_id),
    boat_document_id: nullableString(row.boat_document_id),
    boat_title: nullableString(row.boat_title),
    experience_id: nullableNumber(row.experience_id),
    experience_title: nullableString(row.experience_title),
    owner_amount: nullableNumber(row.owner_amount),
    marketplace_fee_amount: nullableNumber(row.marketplace_fee_amount),
    customer_total_amount: nullableNumber(row.customer_total_amount),
    currency: nullableString(row.currency),
    external_refund_status: nullableString(row.external_refund_status) || "none",
    external_refund_marked_at: nullableString(row.external_refund_marked_at),
    external_refund_completed_at: nullableString(row.external_refund_completed_at),
    created_at: nullableString(row.created_at),
    updated_at: nullableString(row.updated_at),
  };
}

async function loadBookingRequests(warnings: string[]) {
  try {
    const result = await strapi.db.connection.raw(
      `
      select
        br.id,
        br.public_token,
        br.status,
        null::text as locale,
        br.full_name as customer_name,
        br.email as customer_email,
        br.phone as customer_phone,
        min(bl.boat_id) as boat_id,
        min(b.document_id) as boat_document_id,
        min(b.title) as boat_title,
        min(el.experience_id) as experience_id,
        min(e.title) as experience_title,
        br.owner_amount,
        br.marketplace_fee_amount,
        br.customer_total_amount,
        br.currency,
        br.external_refund_status,
        br.external_refund_marked_at,
        br.external_refund_completed_at,
        br.created_at,
        br.updated_at
      from public.booking_requests br
      left join public.booking_requests_boat_lnk bl
        on bl.booking_request_id = br.id
      left join public.boats b
        on b.id = bl.boat_id
      left join public.booking_requests_experience_lnk el
        on el.booking_request_id = br.id
      left join public.experiences e
        on e.id = el.experience_id
      group by br.id
      order by br.created_at desc nulls last, br.id desc
      limit ?
      `,
      [ROW_LIMIT]
    );

    return rawRows(result).map(mapBookingRequest);
  } catch (error) {
    warnings.push("Could not load linked booking request details; returning base booking request rows.");
  }

  try {
    const result = await strapi.db.connection.raw(
      `
      select
        id,
        public_token,
        status,
        null::text as locale,
        full_name as customer_name,
        email as customer_email,
        phone as customer_phone,
        null::int as boat_id,
        null::text as boat_document_id,
        null::text as boat_title,
        null::int as experience_id,
        null::text as experience_title,
        owner_amount,
        marketplace_fee_amount,
        customer_total_amount,
        currency,
        external_refund_status,
        external_refund_marked_at,
        external_refund_completed_at,
        created_at,
        updated_at
      from public.booking_requests
      order by created_at desc nulls last, id desc
      limit ?
      `,
      [ROW_LIMIT]
    );

    return rawRows(result).map(mapBookingRequest);
  } catch (error) {
    warnings.push("Could not load booking requests.");
    return [];
  }
}

async function loadPayments(warnings: string[]) {
  try {
    const result = await strapi.db.connection.raw(
      `
      select
        p.id,
        p.provider,
        p.provider_intent_id,
        p.amount_cents,
        p.currency,
        p.status,
        p.booking_request_id,
        min(b.document_id) as boat_document_id,
        min(b.title) as boat_title,
        min(marina.name) as marina_name,
        p.metadata ->> 'provider_status' as provider_status,
        p.metadata ->> 'last_event_type' as last_event_type,
        p.metadata ->> 'webhook_received_at' as webhook_received_at,
        p.created_at,
        p.updated_at
      from public.payments p
      left join public.booking_requests br
        on br.id = p.booking_request_id
      left join public.booking_requests_boat_lnk bl
        on bl.booking_request_id = br.id
      left join public.boats b
        on b.id = bl.boat_id
      left join public.boats_home_marina_lnk bml
        on bml.boat_id = b.id
      left join public.locations marina
        on marina.id = bml.location_id
      group by p.id
      order by p.created_at desc nulls last, p.id desc
      limit ?
      `,
      [ROW_LIMIT]
    );

    return rawRows(result).map((row) => {
      const amountCents = nullableNumber(row.amount_cents);

      return {
        id: nullableNumber(row.id),
        provider: nullableString(row.provider),
        provider_intent_id: nullableString(row.provider_intent_id),
        provider_payment_id: nullableString(row.provider_intent_id),
        amount_cents: amountCents == null ? null : Math.trunc(amountCents),
        currency: nullableString(row.currency),
        status: nullableString(row.status),
        booking_request_id: nullableNumber(row.booking_request_id),
        boat_document_id: nullableString(row.boat_document_id),
        boat_title: nullableString(row.boat_title),
        marina_name: nullableString(row.marina_name),
        provider_status: nullableString(row.provider_status),
        last_event_type: nullableString(row.last_event_type),
        webhook_received_at: nullableString(row.webhook_received_at),
        created_at: nullableString(row.created_at),
        updated_at: nullableString(row.updated_at),
      };
    });
  } catch (error) {
    warnings.push("Could not load payments.");
    return [];
  }
}

async function loadOwners(warnings: string[]) {
  try {
    const result = await strapi.db.connection.raw(
      `
      select
        op.id as profile_id,
        l.user_id,
        nullif(to_jsonb(u) ->> 'email', '') as email,
        nullif(to_jsonb(u) ->> 'username', '') as username,
        nullif(to_jsonb(u) ->> 'confirmed', '')::boolean as confirmed,
        nullif(to_jsonb(u) ->> 'blocked', '')::boolean as blocked,
        nullif(trim(concat(coalesce(op.first_name, ''), ' ', coalesce(op.last_name, ''))), '') as display_name,
        op.phone,
        op.whatsapp_number,
        op.email_verified,
        op.whatsapp_verified,
        op.preferred_language,
        op.notes,
        op.verification_status,
        op.documents_uploaded_at,
        op.verified_at,
        op.rejected_at,
        op.rejection_reason,
        op.archived_at,
        coalesce(u.must_change_password, false) as must_change_password,
        coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', file.id,
                'name', file.name,
                'url', file.url,
                'mime', file.mime,
                'field', relation.field
              )
              order by relation.field, relation."order", file.id
            )
            from public.files_related_mph relation
            inner join public.files file
              on file.id = relation.file_id
            where
              relation.related_type = 'api::owner-profile.owner-profile'
              and relation.related_id = op.id
              and relation.field in (
                'passport_document',
                'identity_document',
                'license_document'
              )
          ),
          '[]'::jsonb
        ) as documents,
        op.created_at,
        op.updated_at
      from public.owner_profiles op
      left join public.owner_profiles_user_lnk l
        on l.owner_profile_id = op.id
      left join public.up_users u
        on u.id = l.user_id
      order by op.created_at desc nulls last, op.id desc
      limit ?
      `,
      [ROW_LIMIT]
    );

    return rawRows(result).map((row) => ({
      id: nullableNumber(row.profile_id),
      user_id: nullableNumber(row.user_id),
      email: nullableString(row.email),
      username: nullableString(row.username),
      confirmed: nullableBoolean(row.confirmed),
      blocked: nullableBoolean(row.blocked),
      profile_id: nullableNumber(row.profile_id),
      display_name: nullableString(row.display_name),
      phone: nullableString(row.phone),
      whatsapp_number: nullableString(row.whatsapp_number),
      email_verified: nullableBoolean(row.email_verified),
      whatsapp_verified: nullableBoolean(row.whatsapp_verified),
      preferred_language: nullableString(row.preferred_language),
      notes: nullableString(row.notes),
      verification_status: nullableString(row.verification_status),
      documents_uploaded_at: nullableString(row.documents_uploaded_at),
      verified_at: nullableString(row.verified_at),
      rejected_at: nullableString(row.rejected_at),
      rejection_reason: nullableString(row.rejection_reason),
      archived_at: nullableString(row.archived_at),
      must_change_password: nullableBoolean(row.must_change_password),
      documents: jsonArray(row.documents),
      document_count: jsonArray(row.documents).length,
      created_at: nullableString(row.created_at),
      updated_at: nullableString(row.updated_at),
    }));
  } catch (error) {
    warnings.push("Could not load owners.");
    return [];
  }
}

async function loadBoatOwnerLinks(warnings: string[]) {
  try {
    const result = await strapi.db.connection.raw(
      `
      select
        b.id as boat_id,
        b.document_id as boat_document_id,
        b.locale as boat_locale,
        b.owner_user_id,
        b.created_by_id,
        op.id as owner_profile_id,
        nullif(to_jsonb(u) ->> 'email', '') as owner_email,
        nullif(to_jsonb(u) ->> 'username', '') as owner_username,
        nullif(trim(concat(coalesce(op.first_name, ''), ' ', coalesce(op.last_name, ''))), '') as owner_display_name,
        op.phone as owner_phone,
        op.verification_status as owner_verification_status,
        nullif(to_jsonb(u) ->> 'confirmed', '')::boolean as owner_confirmed,
        nullif(to_jsonb(u) ->> 'blocked', '')::boolean as owner_blocked,
        marina.id as home_marina_id,
        marina.document_id as home_marina_document_id,
        marina.name as home_marina_name,
        marina.slug as home_marina_slug,
        marina.locale as home_marina_locale
      from public.boats b
      left join public.up_users u
        on u.id = coalesce(b.owner_user_id, b.created_by_id)
      left join public.owner_profiles_user_lnk opul
        on opul.user_id = u.id
      left join public.owner_profiles op
        on op.id = opul.owner_profile_id
      left join public.boats_home_marina_lnk bhml
        on bhml.boat_id = b.id
      left join public.locations marina
        on marina.id = bhml.location_id
      order by b.updated_at desc nulls last, b.id desc
      limit ?
      `,
      [ROW_LIMIT * 5]
    );

    return rawRows(result).map((row) => ({
      boat_id: nullableNumber(row.boat_id),
      boat_document_id: nullableString(row.boat_document_id),
      boat_locale: nullableString(row.boat_locale),
      owner_user_id: nullableNumber(row.owner_user_id),
      created_by_id: nullableNumber(row.created_by_id),
      owner_profile_id: nullableNumber(row.owner_profile_id),
      owner_email: nullableString(row.owner_email),
      owner_username: nullableString(row.owner_username),
      owner_display_name: nullableString(row.owner_display_name),
      owner_phone: nullableString(row.owner_phone),
      owner_verification_status: nullableString(row.owner_verification_status),
      owner_confirmed: nullableBoolean(row.owner_confirmed),
      owner_blocked: nullableBoolean(row.owner_blocked),
      home_marina_id: nullableNumber(row.home_marina_id),
      home_marina_document_id: nullableString(row.home_marina_document_id),
      home_marina_name: nullableString(row.home_marina_name),
      home_marina_slug: nullableString(row.home_marina_slug),
      home_marina_locale: nullableString(row.home_marina_locale),
    }));
  } catch (error) {
    warnings.push("Could not load boat owner links.");
    return [];
  }
}

export default {
  async summary(ctx) {
    if (invalidAdminToken(ctx)) return;

    const warnings: string[] = [];
    const [bookingRequests, payments, owners, boatOwnerLinks, totalBookingRequests, totalPayments, totalOwners] = await Promise.all([
      loadBookingRequests(warnings),
      loadPayments(warnings),
      loadOwners(warnings),
      loadBoatOwnerLinks(warnings),
      countTable("public.booking_requests", warnings, "booking requests"),
      countTable("public.payments", warnings, "payments"),
      countTable("public.owner_profiles", warnings, "owners"),
    ]);
    const bookingRequestComplete = totalBookingRequests !== null && bookingRequests.length >= totalBookingRequests;
    const paymentsComplete = totalPayments !== null && payments.length >= totalPayments;

    ctx.set("cache-control", "no-store");
    ctx.status = 200;
    ctx.body = {
      ok: true,
      bookingRequests,
      payments,
      owners,
      boatOwnerLinks,
      summary: {
        totalBookingRequests: totalBookingRequests ?? bookingRequests.length,
        totalPayments: totalPayments ?? payments.length,
        totalOwners: totalOwners ?? owners.length,
      },
      collectionCompleteness: {
        bookingRequests: {
          rowLimit: ROW_LIMIT,
          returned: bookingRequests.length,
          total: totalBookingRequests,
          complete: bookingRequestComplete,
        },
        payments: {
          rowLimit: ROW_LIMIT,
          returned: payments.length,
          total: totalPayments,
          complete: paymentsComplete,
        },
      },
      warnings,
    };
  },

  async moderationEvents(ctx) {
    if (invalidAdminToken(ctx)) return;

    const rows = await strapi.db
      .query("api::moderation-event.moderation-event")
      .findMany({
        select: [
          "id",
          "entity_type",
          "entity_document_id",
          "entity_id",
          "action",
          "previous_status",
          "new_status",
          "comment",
          "actor",
          "occurred_at",
          "metadata",
        ],
        orderBy: {
          occurred_at: "desc",
        },
        limit: 50,
      });

    ctx.set("cache-control", "no-store");
    ctx.status = 200;
    ctx.body = {
      ok: true,
      data: Array.isArray(rows) ? rows : [],
    };
  },

  async marketplaceAnalytics(ctx) {
    if (invalidAdminToken(ctx)) return;

    const period = parsePeriod(ctx.query?.period);
    if (!period) {
      ctx.status = 400;
      ctx.body = {
        ok: false,
        code: "invalid_period",
      };
      return;
    }

    const recentLimit = parseRecentLimit(ctx.query?.recentLimit);
    if (recentLimit === null) {
      ctx.status = 400;
      ctx.body = {
        ok: false,
        code: "invalid_recent_limit",
      };
      return;
    }

    const result = await strapi
      .service("api::admin-dashboard.marketplace-analytics")
      .build({ period, recentLimit });

    ctx.set("cache-control", "no-store");
    ctx.status = 200;
    ctx.body = result;
  },

  async updateExternalRefund(ctx) {
    if (invalidAdminToken(ctx)) return;

    const id = Number(ctx.params?.id);
    if (!Number.isInteger(id) || id <= 0) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_booking_request_id" };
      return;
    }

    const data = ctx.request.body && typeof ctx.request.body === "object" && ctx.request.body.data
      ? ctx.request.body.data
      : ctx.request.body;
    const keys = data && typeof data === "object" ? Object.keys(data) : [];
    if (keys.length !== 1 || keys[0] !== "external_refund_status") {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_external_refund_payload" };
      return;
    }

    const status = parseExternalRefundStatus(data.external_refund_status);
    if (!status) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_external_refund_status" };
      return;
    }

    let row: any = null;
    let previousStatus: ExternalRefundStatus = "none";
    let transitionIdempotent = false;

    const transitionResult: ExternalRefundUpdateResult = await strapi.db.transaction(
      async ({ trx } = {}): Promise<ExternalRefundUpdateResult> => {
      if (!trx) {
        return { ok: false, code: "external_refund_transaction_unavailable" };
      }

      const current = await trx("public.booking_requests")
        .select(
          "id",
          "status",
          "external_refund_status",
          "external_refund_marked_at",
          "external_refund_completed_at"
        )
        .where({ id })
        .forUpdate()
        .first();

      if (!current) return { ok: false, code: "booking_request_not_found" };

      previousStatus = parseExternalRefundStatus(current.external_refund_status) || "none";
      const transition = resolveExternalRefundTransition(previousStatus, status);
      if (!transition.ok) return transition;
      transitionIdempotent = transition.idempotent;

      if (transition.idempotent) {
        row = current;
      }

      const patch =
        status === "none"
          ? {
              external_refund_status: "none",
              external_refund_marked_at: null,
              external_refund_completed_at: null,
            }
          : status === "required"
            ? {
                external_refund_status: "required",
                external_refund_marked_at: trx.raw("coalesce(external_refund_marked_at, now())"),
                external_refund_completed_at: null,
              }
            : {
                external_refund_status: "completed",
                external_refund_marked_at: trx.raw("coalesce(external_refund_marked_at, now())"),
                external_refund_completed_at: trx.fn.now(),
              };

      if (!transition.idempotent) {
        const updated = await trx("public.booking_requests")
          .where({ id })
          .andWhereRaw("coalesce(external_refund_status, 'none') = ?", [previousStatus])
          .update({
            ...patch,
            updated_at: trx.fn.now(),
          })
          .returning([
            "id",
            "status",
            "external_refund_status",
            "external_refund_marked_at",
            "external_refund_completed_at",
          ]);

        row = Array.isArray(updated) ? updated[0] : null;
        if (!row) return { ok: false, code: "external_refund_transition_conflict" };
      }

      await strapi.db.query("api::moderation-event.moderation-event").create({
        data: {
          entity_type: "booking_request",
          entity_id: id,
          action: transition.idempotent
            ? "external_refund_marker_idempotent"
            : "external_refund_marker_update",
          previous_status: previousStatus,
          new_status: status,
          actor: "sharmar-admin",
          occurred_at: new Date().toISOString(),
          metadata: {
            bookingRequestId: id,
            previousStatus,
            newStatus: status,
            externalRefundStatus: status,
            idempotent: transition.idempotent,
          },
        },
      });

      return { ok: true };
    });

    if ("code" in transitionResult) {
      ctx.status = transitionResult.code === "booking_request_not_found" ? 404 : 409;
      ctx.body = { ok: false, code: transitionResult.code };
      return;
    }

    ctx.set("cache-control", "no-store");
    ctx.status = 200;
    ctx.body = {
      ok: true,
      previous_status: previousStatus,
      new_status: status,
      idempotent: transitionIdempotent,
      booking_request: {
        id: row.id,
        status: row.status || null,
        external_refund_status: row.external_refund_status || "none",
        external_refund_marked_at: row.external_refund_marked_at || null,
        external_refund_completed_at: row.external_refund_completed_at || null,
      },
    };
  },

  // Admin "Requests and bookings": list with filters and search.
  async bookingsList(ctx) {
    if (invalidAdminToken(ctx)) return;
    const filter = parseAdminBookingFilter(ctx.query?.filter);
    if (!filter) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_filter" };
      return;
    }
    const limit = Number(ctx.query?.limit ?? 50);
    const offset = Number(ctx.query?.offset ?? 0);
    if (!Number.isFinite(limit) || !Number.isFinite(offset) || limit < 1 || offset < 0) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_paging" };
      return;
    }
    const knex = strapi.db.connection;
    try {
      await expireLifecycle(knex);
    } catch (err) {
      strapi.log.warn(`[admin-bookings] expire before list failed: ${String((err as Error)?.message || err)}`);
    }
    const now = new Date();
    const result = await listAdminBookings(knex, {
      filter,
      q: typeof ctx.query?.q === "string" ? ctx.query.q : null,
      limit,
      offset,
      now,
      notOpenedMinutes: await adminNotOpenedMinutes(knex),
    });
    ctx.set("cache-control", "no-store");
    ctx.body = { ok: true, filter, now: now.toISOString(), ...result };
  },

  // Guest reviews for the admin: all of them, hidden ones too (stage E).
  async reviewsList(ctx) {
    if (invalidAdminToken(ctx)) return;
    ctx.set("cache-control", "no-store");
    ctx.body = { ok: true, reviews: await adminReviews(strapi.db.connection) };
  },

  // Hide a review (reason required) or show it again; both go to the Log.
  async reviewVisibility(ctx) {
    if (invalidAdminToken(ctx)) return;
    const body = ctx.request?.body || {};
    const hidden = ctx.params?.action === "hide";
    if (!hidden && ctx.params?.action !== "show") {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_action" };
      return;
    }
    try {
      const review = await adminSetHidden(strapi.db.connection, { reviewId: Number(ctx.params?.id), hidden, reason: body.reason });
      const actor = typeof body.actor === "string" && body.actor.trim() ? body.actor.trim().slice(0, 160) : "sharmar-admin";
      await strapi.db.query("api::moderation-event.moderation-event").create({
        data: {
          entity_type: "boat",
          entity_document_id: review.boat_document_id,
          entity_id: null,
          action: hidden ? "review_hidden" : "review_shown",
          previous_status: hidden ? "visible" : "hidden",
          new_status: hidden ? "hidden" : "visible",
          comment: hidden ? review.reason : null,
          actor,
          metadata: { review_id: review.id, rating: review.rating },
          occurred_at: new Date().toISOString(),
        },
      });
      ctx.set("cache-control", "no-store");
      ctx.body = { ok: true, review };
    } catch (err) {
      if (err instanceof ReviewRejection) {
        ctx.status = err.status;
        ctx.body = { ok: false, code: err.code };
        return;
      }
      throw err;
    }
  },

  // Boat calendar for the admin: closed time and guest requests/bookings, no guest contacts (24.12.2026).
  async boatCalendar(ctx) {
    if (invalidAdminToken(ctx)) return;
    const lang = ctx.query?.lang === "ru" || ctx.query?.lang === "me" ? ctx.query.lang : "en";
    const calendar = await adminBoatCalendar(strapi.db.connection, String(ctx.params?.documentId || ""), lang);
    ctx.set("cache-control", "no-store");
    if (!calendar) {
      ctx.status = 404;
      ctx.body = { ok: false, code: "boat_not_found" };
      return;
    }
    ctx.body = { ok: true, ...calendar };
  },

  // Calendar sync of a boat (26.12.2026): the admin sees and manages the same links as the owner.
  async boatCalendarSync(ctx) {
    if (invalidAdminToken(ctx)) return;
    ctx.set("cache-control", "no-store");
    const settings = await calendarSettings(strapi.db.connection, String(ctx.params?.documentId || ""), "admin");
    if (!settings) {
      ctx.status = 404;
      ctx.body = { ok: false, code: "boat_not_found" };
      return;
    }
    ctx.body = { ok: true, ...settings };
  },

  async boatCalendarFeedAdd(ctx) {
    if (invalidAdminToken(ctx)) return;
    const body = ctx.request?.body || {};
    const result = await addFeedAndSync(
      strapi.db.connection,
      { documentId: String(ctx.params?.documentId || ""), url: body.url, label: body.label, createdBy: "admin" },
      { now: new Date() }
    );
    if ("code" in result) {
      ctx.status = result.code === "boat_not_found" ? 404 : result.code === "feed_already_added" || result.code === "feed_limit_reached" ? 409 : 400;
      ctx.body = { ok: false, code: result.code };
      return;
    }
    ctx.status = 201;
    ctx.body = { ok: true, feed: result.feed };
  },

  async boatCalendarFeedRemove(ctx) {
    if (invalidAdminToken(ctx)) return;
    const removed = await removeBoatFeed(strapi.db.connection, String(ctx.params?.documentId || ""), Number(ctx.params?.id));
    ctx.status = removed ? 200 : 404;
    ctx.body = removed ? { ok: true } : { ok: false, code: "feed_not_found" };
  },

  async boatCalendarExportRotate(ctx) {
    if (invalidAdminToken(ctx)) return;
    const settings = await calendarSettings(strapi.db.connection, String(ctx.params?.documentId || ""), "admin");
    if (!settings) {
      ctx.status = 404;
      ctx.body = { ok: false, code: "boat_not_found" };
      return;
    }
    ctx.body = { ok: true, export_token: await rotateExportToken(strapi.db.connection, String(ctx.params?.documentId), "admin") };
  },

  // Admin closes time on a boat (reason required); same checks and lock as the owner's closures; Log entry.
  async boatCloseTime(ctx) {
    if (invalidAdminToken(ctx)) return;
    const body = ctx.request?.body || {};
    try {
      const blackout = await adminCloseTime(
        strapi.db.connection,
        { documentId: String(ctx.params?.documentId || ""), startUtc: body.start_utc, endUtc: body.end_utc, reason: body.reason },
        adminClosedTimeJournal(body.actor)
      );
      ctx.status = 201;
      ctx.body = { ok: true, blackout };
    } catch (err) {
      if (err instanceof AdminClosedTimeRejection) {
        ctx.status = err.status;
        ctx.body = { ok: false, code: err.code, conflict: err.conflict };
        return;
      }
      throw err;
    }
  },

  // Admin opens time he closed; an owner's closure is never removed here.
  async boatOpenTime(ctx) {
    if (invalidAdminToken(ctx)) return;
    const body = ctx.request?.body || {};
    try {
      const blackout = await adminOpenTime(
        strapi.db.connection,
        { documentId: String(ctx.params?.documentId || ""), id: Number(ctx.params?.id) },
        adminClosedTimeJournal(body.actor)
      );
      ctx.body = { ok: true, blackout };
    } catch (err) {
      if (err instanceof AdminClosedTimeRejection) {
        ctx.status = err.status;
        ctx.body = { ok: false, code: err.code };
        return;
      }
      throw err;
    }
  },

  // Reports for a period (stage D): money, what happened to requests, boats and owners, rows for Excel.
  async reports(ctx) {
    if (invalidAdminToken(ctx)) return;
    const range = parseReportRange(ctx.query?.from, ctx.query?.to);
    if (!range) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_period" };
      return;
    }
    const knex = strapi.db.connection;
    try {
      await expireLifecycle(knex);
    } catch (err) {
      strapi.log.warn(`[admin-reports] expire before report failed: ${String((err as Error)?.message || err)}`);
    }
    const report = await buildAdminReport(knex, range, parseReportLang(ctx.query?.lang));
    ctx.set("cache-control", "no-store");
    ctx.body = { ok: true, generatedAt: new Date().toISOString(), ...report };
  },

  // Owner document (passport, ID, licence) for the admin site; never cached, never run as a page.
  async ownerDocument(ctx) {
    if (invalidAdminToken(ctx)) return;
    const fileId = Number(ctx.params?.fileId);
    if (!Number.isInteger(fileId) || fileId <= 0) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_file_id" };
      return;
    }
    const found = await readOwnerDocument(strapi.db.connection as never, fileId);
    ctx.set("cache-control", "no-store, private");
    if (found.ok === false) {
      ctx.status = 404;
      ctx.body = { ok: false, code: (found as { code: string }).code };
      return;
    }
    const { document } = found as { ok: true; document: { fileId: number; mime: string; ext: string; data: Buffer } };
    ctx.set("content-type", document.mime);
    ctx.set("content-disposition", `${document.mime === "application/octet-stream" ? "attachment" : "inline"}; filename="owner-document-${document.fileId}${document.ext}"`);
    ctx.set("x-content-type-options", "nosniff");
    // PDFs need the browser's own viewer, which does not run in a sandboxed page; images and downloads get the sandbox.
    if (document.mime !== "application/pdf") {
      ctx.set("content-security-policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    }
    ctx.set("referrer-policy", "no-referrer");
    ctx.status = 200;
    ctx.body = document.data;
  },

  async bookingDetail(ctx) {
    if (invalidAdminToken(ctx)) return;
    const id = Number(ctx.params?.id);
    if (!Number.isInteger(id) || id <= 0) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_booking_request_id" };
      return;
    }
    const knex = strapi.db.connection;
    try {
      await expireLifecycle(knex);
    } catch (err) {
      strapi.log.warn(`[admin-bookings] expire before detail failed: ${String((err as Error)?.message || err)}`);
    }
    const now = new Date();
    const booking = await getAdminBooking(knex, id, {
      now,
      notOpenedMinutes: await adminNotOpenedMinutes(knex),
      siteUrl: publicSiteUrl(),
    });
    ctx.set("cache-control", "no-store");
    if (!booking) {
      ctx.status = 404;
      ctx.body = { ok: false, code: "booking_request_not_found" };
      return;
    }
    ctx.body = { ok: true, now: now.toISOString(), booking };
  },

  async bookingAction(ctx) {
    if (invalidAdminToken(ctx)) return;
    const id = Number(ctx.params?.id);
    if (!Number.isInteger(id) || id <= 0) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_booking_request_id" };
      return;
    }
    const action = parseAdminAction(ctx.request?.body);
    if (!action) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_admin_action" };
      return;
    }
    const knex = strapi.db.connection;
    try {
      await expireLifecycle(knex);
    } catch (err) {
      strapi.log.warn(`[admin-bookings] expire before action failed: ${String((err as Error)?.message || err)}`);
    }
    const notOpenedMinutes = await adminNotOpenedMinutes(knex);
    ctx.set("cache-control", "no-store");
    try {
      const result = await strapi.db.transaction(({ trx }) =>
        applyAdminAction(trx, id, action, { now: new Date(), notOpenedMinutes })
      );
      if (result.notify) await deliverBookingMessagesNow(strapi, id);
      ctx.body = { ok: true, ...result };
    } catch (err) {
      if (err instanceof AdminBookingRejection) {
        ctx.status = ADMIN_BOOKING_ERROR_STATUS[err.code] ?? 409;
        ctx.body = { ok: false, code: err.code };
        return;
      }
      throw err;
    }
  },

  // Fee refund to a bank account (27.12.2026): ask the guest for the IBAN, show it, mark the transfer done.
  async bookingRefundBank(ctx) {
    if (invalidAdminToken(ctx)) return;
    ctx.set("cache-control", "no-store");
    const id = Number(ctx.params?.id);
    if (!Number.isInteger(id) || id <= 0) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_booking_request_id" };
      return;
    }
    const body = ctx.request?.body && typeof ctx.request.body === "object" ? ctx.request.body : {};
    const action = body.action;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!["request", "reveal", "paid"].includes(action)) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_refund_bank_action" };
      return;
    }
    if (action !== "reveal" && (reason.length < 3 || reason.length > 500)) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "reason_required" };
      return;
    }
    const key = refundBankKey(process.env);
    const now = new Date();
    try {
      const result = await strapi.db.transaction(({ trx }) =>
        action === "request"
          ? requestRefundBank(trx, id, { now, key, reason })
          : action === "reveal"
            ? revealRefundBank(trx, id, { key })
            : markRefundBankPaid(trx, id, { now, reason })
      );
      if (action !== "reveal") await deliverBookingMessagesNow(strapi, id);
      ctx.body = { ok: true, ...result };
    } catch (err) {
      if (err instanceof RefundBankRejection) {
        ctx.status = err.status;
        ctx.body = { ok: false, code: err.code };
        return;
      }
      throw err;
    }
  },

  // Automatic translations (stage A): status per boat for the admin.
  async translationJobs(ctx) {
    if (invalidAdminToken(ctx)) return;
    const knex = strapi.db.connection;
    ctx.set("cache-control", "no-store");
    const exists = await knex.raw("select to_regclass('public.translation_jobs') as t");
    if (!exists?.rows?.[0]?.t) {
      ctx.body = { ok: true, configured: autoTranslationConfig(process.env).deps !== null, jobs: [] };
      return;
    }
    const result = await knex.raw(
      `select boat_document_id, source_locale, status, last_error, warnings, requested_by, model, attempts,
              translated_at, updated_at, running_until is not null and running_until > now() as running
         from public.translation_jobs order by updated_at desc limit 500`
    );
    ctx.body = {
      ok: true,
      configured: autoTranslationConfig(process.env).deps !== null,
      jobs: (result?.rows ?? []).map((row) => ({
        boatDocumentId: row.boat_document_id,
        sourceLocale: row.source_locale,
        status: row.status,
        lastError: row.last_error,
        warnings: String(row.warnings || "").split("\n").filter(Boolean),
        requestedBy: row.requested_by,
        model: row.model,
        attempts: row.attempts,
        translatedAt: row.translated_at,
        updatedAt: row.updated_at,
        running: row.running === true,
      })),
    };
  },

  // The admin asks to translate a boat now, choosing the language to translate from.
  async translationRun(ctx) {
    if (invalidAdminToken(ctx)) return;
    ctx.set("cache-control", "no-store");
    const documentId = typeof ctx.params?.documentId === "string" ? ctx.params.documentId.trim() : "";
    const sourceLocale = ctx.request?.body?.sourceLocale;
    if (!/^[a-z0-9]{10,64}$/i.test(documentId) || !isTranslationLocale(sourceLocale)) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_translation_request" };
      return;
    }
    const { deps } = autoTranslationConfig(process.env);
    if (!deps) {
      ctx.status = 503;
      ctx.body = { ok: false, code: "auto_translation_not_configured" };
      return;
    }
    const result = await translateBoat(strapi as never, documentId, deps, { sourceLocale, force: true, requestedBy: "admin" });
    if (result.outcome === "failed") {
      ctx.status = 502;
      ctx.body = { ok: false, code: result.code, warnings: result.warnings ?? [] };
      return;
    }
    if (result.outcome === "skipped") {
      ctx.status = result.reason === "not_found" ? 404 : 409;
      ctx.body = { ok: false, code: `translation_${result.reason}` };
      return;
    }
    ctx.body = { ok: true, status: result.status, sourceLocale: result.sourceLocale, warnings: result.warnings };
  },
};
