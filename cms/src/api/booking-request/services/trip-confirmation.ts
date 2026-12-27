// Pre-trip confirmation (D6): who is asked, when, which e-mails go out, and what the answers do.
// Database access only through the passed knex/transaction, so the whole flow is tested on PostgreSQL.
import crypto from "crypto";

import { hashOwnerToken } from "../../../utils/internalSecret";
import { localizedColumnSql } from "../../../utils/localizedTitle";
import { recordRequestEvent } from "./lifecycle-db";
import { enqueueReviewInvites, reviewLink, reviewToken } from "../../review/services/reviews";
import { refundBankMessageData } from "../../payment/services/refund-bank";
import { ownerUserIdForRequest, pushToOwner, type PushSender } from "./owner-push";
import {
  adminGuestCancelledEmail,
  adminNotOpenedEmail,
  adminProblemEmail,
  adminSilenceEmail,
  guestRequestEmail,
  normalizeTripLang,
  browseLink,
  guestAdminCancelledEmail,
  guestExpiredEmail,
  guestReviewInviteEmail,
  guestBookingPaidEmail,
  ownerBookingPaidEmail,
  ownerCalendarConflictEmail,
  adminCalendarConflictEmail,
  guestPaidConflictEmail,
  adminPaymentAlertEmail,
  ownerAdminCancelledEmail,
  ownerGuestCancelledEmail,
  ownerRequestEmail,
  pushNotification,
  tripLink,
  refundBankLink,
  guestRefundBankRequestEmail,
  adminRefundBankSubmittedEmail,
  guestRefundBankPaidEmail,
  type EmailMessage,
  type TripContext,
} from "./trip-confirmation-texts";

type Knexish = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<any>;
};
type KnexWithTrx = Knexish & {
  transaction: <T>(fn: (trx: Knexish) => Promise<T>) => Promise<T>;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s : null;
}

export class TripConfigError extends Error {}

export class TripRejection extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export type TripSettings = { askHours: number; alertHours: number; notOpenedMinutes: number };

export async function loadTripSettings(db: Knexish): Promise<TripSettings> {
  const rows = rowsOf(
    await db.raw(
      `SELECT key, value FROM public.booking_lifecycle_settings
       WHERE key IN ('pre_trip_confirmation_hours', 'pre_trip_owner_alert_hours', 'owner_not_opened_alert_minutes')`
    )
  );
  const get = (key: string) => numOrNull(rows.find((r) => r.key === key)?.value);
  const askHours = get("pre_trip_confirmation_hours");
  const alertHours = get("pre_trip_owner_alert_hours");
  if (askHours === null || askHours < 1 || askHours > 72) throw new TripConfigError("pre_trip_confirmation_hours");
  if (alertHours === null || alertHours < 1 || alertHours >= askHours) throw new TripConfigError("pre_trip_owner_alert_hours");
  const notOpenedMinutes = get("owner_not_opened_alert_minutes");
  if (notOpenedMinutes === null || notOpenedMinutes < 5 || notOpenedMinutes > 240) {
    throw new TripConfigError("owner_not_opened_alert_minutes");
  }
  return { askHours, alertHours, notOpenedMinutes };
}

// Links are derived from a server secret, so a retried e-mail carries the same link as the first try
// and only the hash is stored. Rotating the secret does not break issued links (lookup is by hash).
export function tripLinkToken(secret: string, role: "owner" | "guest", bookingRequestId: number): string {
  if (!secret) throw new TripConfigError("trip_link_secret");
  return crypto
    .createHmac("sha256", secret)
    .update(`sharmar-trip-link:v1:${role}:${bookingRequestId}`)
    .digest("base64url");
}

export function bookingReferenceFromToken(publicToken: unknown): string {
  const hex = String(publicToken ?? "").replace(/[^0-9a-f]/gi, "").slice(0, 8).toUpperCase();
  return hex.length === 8 ? `SH-${hex}` : "SH-?";
}

const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

// 1. Paid trips that entered the window get a confirmation row and two queued requests.
// A trip paid later than the window start enters on the next run, i.e. right after payment.
export async function enqueueDueConfirmations(
  db: KnexWithTrx,
  now: Date,
  settings: TripSettings,
  secret: string
): Promise<number> {
  const due = rowsOf(
    await db.raw(
      `SELECT br.id, bk.slot_start_utc
       FROM public.booking_requests br
       JOIN public.bookings bk ON bk.booking_request_id = br.id AND bk.status = 'confirmed'
       LEFT JOIN public.booking_trip_confirmations c ON c.booking_request_id = br.id
       WHERE c.booking_request_id IS NULL
         AND br.status = 'confirmed'
         AND bk.slot_start_utc > ?::timestamptz
         AND bk.slot_start_utc <= ?::timestamptz + make_interval(hours => ?)
       ORDER BY bk.slot_start_utc`,
      [now.toISOString(), now.toISOString(), settings.askHours]
    )
  );
  let created = 0;
  for (const row of due) {
    const id = Number(row.id);
    const inserted = await db.transaction(async (trx) => {
      const res = await trx.raw(
        `INSERT INTO public.booking_trip_confirmations
           (booking_request_id, trip_start_utc, created_at, owner_token_hash, guest_token_hash)
         VALUES (?, ?, ?::timestamptz, ?, ?)
         ON CONFLICT (booking_request_id) DO NOTHING`,
        [
          id,
          row.slot_start_utc,
          now.toISOString(),
          hashOwnerToken(tripLinkToken(secret, "owner", id)),
          hashOwnerToken(tripLinkToken(secret, "guest", id)),
        ]
      );
      if (Number(res?.rowCount ?? 0) !== 1) return false;
      await enqueue(trx, id, ["owner_request", "guest_request", "owner_push_trip"], now);
      return true;
    });
    if (inserted) created += 1;
  }
  return created;
}

export type MessageKind =
  | "owner_request"
  | "guest_request"
  | "admin_owner_problem"
  | "admin_owner_silence"
  | "admin_guest_cancelled"
  | "owner_guest_cancelled"
  | "admin_owner_not_opened"
  | "owner_push_new_request"
  | "owner_push_trip"
  | "owner_push_guest_cancelled"
  | "guest_admin_cancelled"
  | "owner_admin_cancelled"
  | "owner_push_admin_cancelled"
  | "guest_owner_expired"
  | "guest_payment_expired"
  | "guest_review_invite"
  | "guest_booking_paid"
  | "owner_booking_paid"
  | "owner_push_booking_paid"
  | "guest_paid_conflict"
  | "admin_paid_conflict"
  | "admin_payment_review"
  | "admin_payment_dispute"
  | "owner_calendar_conflict"
  | "admin_calendar_conflict"
  // Fee refund to a bank account (27.12.2026).
  | "guest_refund_bank_request"
  | "admin_refund_bank_submitted"
  | "guest_refund_bank_paid";

export async function enqueue(trx: Knexish, bookingRequestId: number, kinds: MessageKind[], now: Date): Promise<void> {
  for (const kind of kinds) {
    await trx.raw(
      `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
       VALUES (?, ?, ?::timestamptz)
       ON CONFLICT (booking_request_id, kind) DO NOTHING`,
      [bookingRequestId, kind, now.toISOString()]
    );
  }
}

// 2. Owner silent: alert the admin once, alertHours before the start. A trip that entered the window
// late gives the owner at least one hour, unless the start is less than one hour away.
export async function enqueueSilenceAlerts(db: Knexish, now: Date, settings: TripSettings): Promise<number> {
  const res = await db.raw(
    `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
     SELECT c.booking_request_id, 'admin_owner_silence', ?::timestamptz
     FROM public.booking_trip_confirmations c
     JOIN public.booking_requests br ON br.id = c.booking_request_id
     WHERE br.status = 'confirmed'
       AND c.owner_response IS NULL
       AND c.trip_start_utc > ?::timestamptz
       AND c.trip_start_utc <= ?::timestamptz + make_interval(hours => ?)
       AND (c.created_at <= ?::timestamptz - interval '1 hour'
            OR c.trip_start_utc <= ?::timestamptz + interval '1 hour')
     ON CONFLICT (booking_request_id, kind) DO NOTHING`,
    [now.toISOString(), now.toISOString(), now.toISOString(), settings.alertHours, now.toISOString(), now.toISOString()]
  );
  return Number(res?.rowCount ?? 0);
}

// 3. Free stage safety net: a new request the owner has not opened yet → one admin alert with WhatsApp /
// Viber / call links. After notOpenedMinutes, or after a quarter of the answer window if that is shorter.
// booking_requests keeps naive UTC timestamps, so "now" is compared as naive UTC too.
export async function enqueueOwnerNotOpenedAlerts(db: Knexish, now: Date, settings: TripSettings): Promise<number> {
  const nowIso = now.toISOString();
  const res = await db.raw(
    `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
     SELECT br.id, 'admin_owner_not_opened', ?::timestamptz
     FROM public.booking_requests br
     WHERE br.status = 'pending_owner'
       AND br.viewed_at IS NULL
       AND br.created_at IS NOT NULL
       AND br.owner_response_due_at IS NOT NULL
       AND br.owner_response_due_at > (?::timestamptz AT TIME ZONE 'UTC')
       AND br.created_at > (?::timestamptz AT TIME ZONE 'UTC') - interval '7 days'
       AND (?::timestamptz AT TIME ZONE 'UTC')
           >= br.created_at + LEAST(make_interval(mins => ?), (br.owner_response_due_at - br.created_at) / 4)
     ON CONFLICT (booking_request_id, kind) DO NOTHING`,
    [nowIso, nowIso, nowIso, nowIso, settings.notOpenedMinutes]
  );
  return Number(res?.rowCount ?? 0);
}

// 4. Deadlines that pass on their own (24.12.2026): the owner did not answer, or the guest did not pay.
// expire_booking_lifecycle() closes the request, frees the time and writes a 'system' event; here each such
// event after guest_expiry_notices_since becomes one e-mail to the guest. Missing setting → nothing queued.
export async function enqueueExpiryNotices(db: Knexish, now: Date): Promise<number> {
  const res = await db.raw(
    `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
     SELECT DISTINCT ev.booking_request_id,
            CASE ev.to_status WHEN 'owner_expired' THEN 'guest_owner_expired' ELSE 'guest_payment_expired' END,
            ?::timestamptz
     FROM public.booking_request_events ev
     WHERE ev.actor = 'system'
       AND ev.to_status IN ('owner_expired', 'payment_expired')
       AND ev.created_at >= (
         SELECT (s.value #>> '{}')::timestamptz FROM public.booking_lifecycle_settings s
         WHERE s.key = 'guest_expiry_notices_since'
       )
     ON CONFLICT (booking_request_id, kind) DO NOTHING`,
    [now.toISOString()]
  );
  return Number(res?.rowCount ?? 0);
}

// Runs every minute whether or not e-mail is configured: deadlines must pass even when nobody opens the
// request (before, a request expired only when someone looked at it). Sending stays in the trip cycle.
export async function runExpiryCycle(
  db: Knexish,
  now: Date
): Promise<{ expired: number; notices: number; reviewInvites: number }> {
  const r = rowsOf(await db.raw(`SELECT public.expire_booking_lifecycle() AS n`))[0];
  const notices = await enqueueExpiryNotices(db, now);
  // Reviews (stage E): one invitation a few hours after a paid trip ended; sent by the trip cycle.
  const reviewInvites = await enqueueReviewInvites(db, now);
  return { expired: Number(r?.n ?? 0), notices, reviewInvites };
}

type ReaderNames = { boatTitle: string; locationName: string | null };
type TripRow = {
  context: TripContext;
  // The boat and marina names in the guest's and in the owner's language (26.12.2026).
  names: { guest: ReaderNames; owner: ReaderNames };
  requestStatus: string;
  cancellationReason: string | null;
  externalRefundStatus: string | null;
  ownerResponse: string | null;
  ownerProblemNote: string | null;
  guestResponse: string | null;
  viewedAt: Date | null;
  responseDue: Date | null;
  lastPaymentEvent: string | null;
};

async function loadTripRow(db: Knexish, bookingRequestId: number): Promise<TripRow | null> {
  const naiveIso = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
  const rows = rowsOf(
    await db.raw(
      `SELECT br.id, br.status, br.cancellation_reason, br.external_refund_status, br.public_token, br.full_name, br.email, br.phone, br.guest_locale,
              br.people_count, br.owner_amount, br.marketplace_fee_amount, br.currency,
              ${naiveIso("br.viewed_at")} AS viewed_at, ${naiveIso("br.owner_response_due_at")} AS response_due,
              c.owner_response, c.owner_problem_note, c.guest_response,
              (SELECT e.reason FROM public.booking_request_events e
               WHERE e.booking_request_id = br.id AND e.reason LIKE 'dodo\\_%'
               ORDER BY e.id DESC LIMIT 1) AS last_payment_event,
              ${ISO("bk.slot_start_utc")} AS trip_start, ${ISO("bk.slot_end_utc")} AS trip_end,
              b.title AS boat_title, loc.name AS location_name,
              ${localizedColumnSql("boats", "title", "b", "br.guest_locale")} AS boat_title_guest,
              ${localizedColumnSql("boats", "title", "b", "op.preferred_language")} AS boat_title_owner,
              ${localizedColumnSql("locations", "name", "loc", "br.guest_locale")} AS location_name_guest,
              ${localizedColumnSql("locations", "name", "loc", "op.preferred_language")} AS location_name_owner,
              u.email AS owner_email, op.first_name, op.last_name, op.phone AS owner_phone,
              op.whatsapp_number AS owner_whatsapp, op.preferred_language
       FROM public.booking_requests br
       LEFT JOIN public.booking_trip_confirmations c ON c.booking_request_id = br.id
       JOIN LATERAL (
         SELECT * FROM public.bookings x WHERE x.booking_request_id = br.id ORDER BY x.id DESC LIMIT 1
       ) bk ON true
       JOIN public.boats b ON b.id = bk.boat_id
       LEFT JOIN public.boats_home_marina_lnk bhml ON bhml.boat_id = b.id
       LEFT JOIN public.locations loc ON loc.id = bhml.location_id
       LEFT JOIN public.up_users u ON u.id = b.owner_user_id
       LEFT JOIN public.owner_profiles_user_lnk opul ON opul.user_id = u.id
       LEFT JOIN public.owner_profiles op ON op.id = opul.owner_profile_id
       WHERE br.id = ?
       LIMIT 1`,
      [bookingRequestId]
    )
  );
  const r = rows[0];
  if (!r) return null;
  const ownerName = [str(r.first_name), str(r.last_name)].filter(Boolean).join(" ") || null;
  const title = (v: unknown) => String(v || "").trim().replace(/[\s.]+$/u, "") || "—";
  return {
    names: {
      guest: { boatTitle: title(r.boat_title_guest || r.boat_title), locationName: str(r.location_name_guest) ?? str(r.location_name) },
      owner: { boatTitle: title(r.boat_title_owner || r.boat_title), locationName: str(r.location_name_owner) ?? str(r.location_name) },
    },
    requestStatus: String(r.status || ""),
    cancellationReason: str(r.cancellation_reason),
    externalRefundStatus: str(r.external_refund_status),
    ownerResponse: str(r.owner_response),
    ownerProblemNote: str(r.owner_problem_note),
    guestResponse: str(r.guest_response),
    viewedAt: r.viewed_at ? new Date(String(r.viewed_at)) : null,
    responseDue: r.response_due ? new Date(String(r.response_due)) : null,
    lastPaymentEvent: str(r.last_payment_event),
    context: {
      bookingRequestId: Number(r.id),
      reference: bookingReferenceFromToken(r.public_token),
      boatTitle: String(r.boat_title || "").trim().replace(/[\s.]+$/u, "") || "—",
      locationName: str(r.location_name),
      tripStart: new Date(String(r.trip_start)),
      tripEnd: new Date(String(r.trip_end)),
      peopleCount: numOrNull(r.people_count),
      ownerAmount: numOrNull(r.owner_amount),
      feeAmount: numOrNull(r.marketplace_fee_amount),
      currency: str(r.currency) || "EUR",
      guestName: str(r.full_name) || "",
      guestEmail: str(r.email) && String(r.email).includes("@") ? String(r.email).trim() : null,
      guestPhone: str(r.phone),
      guestLang: normalizeTripLang(r.guest_locale),
      ownerName,
      ownerEmail: str(r.owner_email) && String(r.owner_email).includes("@") ? String(r.owner_email).trim() : null,
      ownerPhone: str(r.owner_phone),
      ownerWhatsapp: str(r.owner_whatsapp),
      ownerLang: normalizeTripLang(r.preferred_language),
    },
  };
}

// The context with the names in the reader's language: guest texts in the guest's, owner texts in the owner's.
// Admin texts keep the names of the booked row.
function forReader(trip: TripRow, role: "guest" | "owner" | "admin"): TripContext {
  return role === "admin" ? trip.context : { ...trip.context, ...trip.names[role] };
}

function readerOfKind(kind: string): "guest" | "owner" | "admin" {
  return kind.startsWith("guest_") ? "guest" : kind.startsWith("owner_") ? "owner" : "admin";
}

export type SendResult = "sent" | "failed";
export type DeliveryDeps = {
  now: Date;
  send: (message: EmailMessage, idempotencyKey: string) => Promise<SendResult>;
  siteUrl: string;
  adminEmail: string | null;
  secret: string;
  settings: TripSettings;
  push?: PushSender;
  maxAttempts?: number;
  onlyBookingRequestId?: number;
};

function buildMessage(kind: MessageKind, trip: TripRow, deps: DeliveryDeps): EmailMessage | "skip" | null {
  const c = forReader(trip, readerOfKind(kind));
  const upcoming = trip.requestStatus === "confirmed" && c.tripStart.getTime() > deps.now.getTime();
  switch (kind) {
    case "owner_request":
      if (!upcoming) return "skip";
      return ownerRequestEmail(
        c,
        tripLink(deps.siteUrl, c.ownerLang, tripLinkToken(deps.secret, "owner", c.bookingRequestId)),
        deps.settings.alertHours
      );
    case "guest_request":
      if (!upcoming) return "skip";
      return guestRequestEmail(c, tripLink(deps.siteUrl, c.guestLang, tripLinkToken(deps.secret, "guest", c.bookingRequestId)));
    case "admin_owner_silence":
      if (!upcoming || trip.ownerResponse !== null) return "skip";
      return deps.adminEmail ? adminSilenceEmail(c, deps.adminEmail, deps.settings.alertHours) : null;
    case "admin_owner_problem":
      return deps.adminEmail ? adminProblemEmail(c, deps.adminEmail, trip.ownerProblemNote || "—") : null;
    case "admin_guest_cancelled":
      return deps.adminEmail ? adminGuestCancelledEmail(c, deps.adminEmail) : null;
    case "owner_guest_cancelled":
      return ownerGuestCancelledEmail(c);
    case "guest_admin_cancelled":
    case "owner_admin_cancelled": {
      const byAdmin = trip.requestStatus === "cancelled" && (trip.cancellationReason || "").startsWith("admin_cancelled");
      if (!byAdmin) return "skip";
      const paid = trip.cancellationReason === "admin_cancelled_after_payment";
      // The admin chose "refund needed" in the same step, so the guest is told the fee comes back.
      const refund = paid && (trip.externalRefundStatus === "required" || trip.externalRefundStatus === "completed");
      return kind === "guest_admin_cancelled"
        ? guestAdminCancelledEmail(c, !paid ? "unpaid" : refund ? "refund" : "no_refund")
        : ownerAdminCancelledEmail(c, paid);
    }
    case "guest_owner_expired":
    case "guest_payment_expired": {
      const expected = kind === "guest_owner_expired" ? "owner_expired" : "payment_expired";
      if (trip.requestStatus !== expected || c.tripStart.getTime() <= deps.now.getTime()) return "skip";
      return guestExpiredEmail(c, kind === "guest_owner_expired" ? "owner" : "payment", browseLink(deps.siteUrl, c.guestLang));
    }
    case "guest_review_invite": {
      const tripOver = ["confirmed", "completed"].includes(trip.requestStatus) && c.tripEnd.getTime() <= deps.now.getTime();
      if (!tripOver) return "skip";
      return guestReviewInviteEmail(c, reviewLink(deps.siteUrl, c.guestLang, reviewToken(deps.secret, c.bookingRequestId)));
    }
    // Stage 3: after the fee is paid through Dodo.
    case "guest_booking_paid":
    case "owner_booking_paid":
      if (trip.requestStatus !== "confirmed" || c.tripEnd.getTime() <= deps.now.getTime()) return "skip";
      return kind === "guest_booking_paid" ? guestBookingPaidEmail(c) : ownerBookingPaidEmail(c);
    case "guest_paid_conflict":
      return guestPaidConflictEmail(c, browseLink(deps.siteUrl, c.guestLang));
    case "admin_paid_conflict":
    case "admin_payment_review":
    case "admin_payment_dispute":
      return deps.adminEmail
        ? adminPaymentAlertEmail(
            c,
            deps.adminEmail,
            kind === "admin_paid_conflict" ? "conflict" : kind === "admin_payment_dispute" ? "dispute" : "review",
            trip.lastPaymentEvent
          )
        : null;
    case "owner_push_booking_paid":
      return "skip";
    // Calendar sync (26.12.2026): only for a booking that is still going ahead.
    case "owner_calendar_conflict":
    case "admin_calendar_conflict": {
      const live = ["deposit_paid", "paid_pending_owner", "confirmed"].includes(trip.requestStatus) && c.tripEnd.getTime() > deps.now.getTime();
      if (!live) return "skip";
      if (kind === "owner_calendar_conflict") return ownerCalendarConflictEmail(c);
      return deps.adminEmail ? adminCalendarConflictEmail(c, deps.adminEmail) : null;
    }
    case "admin_owner_not_opened": {
      const due = trip.responseDue;
      const stillWaiting =
        trip.requestStatus === "pending_owner" && trip.viewedAt === null && due !== null && due.getTime() > deps.now.getTime();
      if (!stillWaiting) return "skip";
      return deps.adminEmail ? adminNotOpenedEmail(c, deps.adminEmail, due, deps.siteUrl) : null;
    }
  }
}

// Fee refund to a bank account (27.12.2026): the link is made at sending time from the stored nonce, so the
// table never holds a usable link. A replaced or expired link, or a refund already done, sends nothing.
const REFUND_BANK_KINDS = new Set<MessageKind>(["guest_refund_bank_request", "admin_refund_bank_submitted", "guest_refund_bank_paid"]);

async function buildRefundBankMessage(
  db: Knexish,
  kind: MessageKind,
  trip: TripRow,
  deps: DeliveryDeps
): Promise<EmailMessage | "skip" | null> {
  const data = await refundBankMessageData(db, deps.secret, trip.context.bookingRequestId, deps.now);
  const c = forReader(trip, readerOfKind(kind));
  if (kind === "guest_refund_bank_request") {
    if (data.state !== "open" || !data.token || !data.expiresAt) return "skip";
    return guestRefundBankRequestEmail(c, refundBankLink(deps.siteUrl, c.guestLang, data.token), data.expiresAt);
  }
  if (kind === "admin_refund_bank_submitted") {
    if (data.state !== "submitted" || !data.ibanLast4) return "skip";
    return deps.adminEmail ? adminRefundBankSubmittedEmail(c, deps.adminEmail, data.ibanLast4) : null;
  }
  if (data.state !== "paid" || !data.ibanLast4) return "skip";
  return guestRefundBankPaidEmail(c, data.ibanLast4);
}

// The guest already wrote a review (e.g. from the link of another e-mail): no invitation.
async function reviewExists(db: Knexish, bookingRequestId: number): Promise<boolean> {
  return rowsOf(await db.raw(`SELECT 1 FROM public.boat_reviews WHERE booking_request_id = ? LIMIT 1`, [bookingRequestId])).length > 0;
}

// 3. Send queued messages. Each one is locked, sent and marked in one transaction, so two runs never
// send the same message; a failed send is retried on later runs, at most maxAttempts times.
export async function deliverPendingMessages(db: KnexWithTrx, deps: DeliveryDeps): Promise<Record<string, number>> {
  const maxAttempts = deps.maxAttempts ?? 5;
  const now = deps.now.toISOString();
  const ids = rowsOf(
    await db.raw(
      `SELECT id FROM public.booking_trip_messages
       WHERE status = 'pending'
         AND (last_attempt_at IS NULL OR last_attempt_at <= ?::timestamptz - interval '5 minutes')
         AND (?::integer IS NULL OR booking_request_id = ?::integer)
       ORDER BY id
       LIMIT 50`,
      [now, deps.onlyBookingRequestId ?? null, deps.onlyBookingRequestId ?? null]
    )
  ).map((r) => Number(r.id));

  const counts: Record<string, number> = { sent: 0, failed: 0, no_address: 0, skipped: 0, retry: 0 };
  for (const id of ids) {
    const outcome = await db.transaction(async (trx) => {
      const msg = rowsOf(
        await trx.raw(
          `SELECT id, booking_request_id, kind, attempts FROM public.booking_trip_messages
           WHERE id = ? AND status = 'pending'
           FOR UPDATE SKIP LOCKED`,
          [id]
        )
      )[0];
      if (!msg) return null;
      const trip = await loadTripRow(trx, Number(msg.booking_request_id));
      const kind = msg.kind as MessageKind;
      let result: SendResult | "skip" | "no_address" = "failed";
      if (!trip) {
        result = "skip";
      } else if (kind === "guest_review_invite" && (await reviewExists(trx, Number(msg.booking_request_id)))) {
        result = "skip";
      } else if (kind.startsWith("owner_push_")) {
        result = await deliverPush(trx, kind, trip, deps);
      } else {
        const built = REFUND_BANK_KINDS.has(kind) ? await buildRefundBankMessage(trx, kind, trip, deps) : buildMessage(kind, trip, deps);
        if (built === "skip") result = "skip";
        else if (built === null) result = "no_address";
        else {
          try {
            result = await deps.send(built, `sharmar-trip-message-${id}`);
          } catch {
            result = "failed";
          }
        }
      }
      if (result === "skip" || result === "no_address") {
        const status = result === "skip" ? "skipped" : "no_address";
        await trx.raw(`UPDATE public.booking_trip_messages SET status = ?, last_attempt_at = ?::timestamptz WHERE id = ?`, [
          status,
          now,
          id,
        ]);
        return status;
      }
      const attempts = Number(msg.attempts) + 1;
      if (result === "sent") {
        await trx.raw(
          `UPDATE public.booking_trip_messages
           SET status = 'sent', attempts = ?, last_attempt_at = ?::timestamptz, sent_at = ?::timestamptz
           WHERE id = ?`,
          [attempts, now, now, id]
        );
        return "sent";
      }
      const status = attempts >= maxAttempts ? "failed" : "pending";
      await trx.raw(
        `UPDATE public.booking_trip_messages SET status = ?, attempts = ?, last_attempt_at = ?::timestamptz WHERE id = ?`,
        [status, attempts, now, id]
      );
      return status === "failed" ? "failed" : "retry";
    });
    if (outcome) counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  return counts;
}

// Push to the owner's devices. Not configured (no VAPID keys) → skipped; no device → no_address.
async function deliverPush(
  trx: Knexish,
  kind: MessageKind,
  trip: TripRow,
  deps: DeliveryDeps
): Promise<SendResult | "skip" | "no_address"> {
  if (!deps.push) return "skip";
  const c = forReader(trip, "owner");
  const nowMs = deps.now.getTime();
  if (kind === "owner_push_new_request") {
    if (trip.requestStatus !== "pending_owner" || !trip.responseDue || trip.responseDue.getTime() <= nowMs) return "skip";
  } else if (kind === "owner_push_trip") {
    if (trip.requestStatus !== "confirmed" || c.tripStart.getTime() <= nowMs || trip.ownerResponse !== null) return "skip";
  } else if (kind === "owner_push_admin_cancelled") {
    if (trip.requestStatus !== "cancelled" || !(trip.cancellationReason || "").startsWith("admin_cancelled")) return "skip";
  } else if (kind === "owner_push_booking_paid") {
    if (trip.requestStatus !== "confirmed" || c.tripEnd.getTime() <= nowMs) return "skip";
  }
  const userId = await ownerUserIdForRequest(trx, c.bookingRequestId);
  if (!userId) return "no_address";
  const payload = pushNotification(
    kind === "owner_push_new_request"
      ? "new_request"
      : kind === "owner_push_trip"
        ? "trip"
        : kind === "owner_push_admin_cancelled"
          ? "admin_cancelled"
          : kind === "owner_push_booking_paid"
            ? "booking_paid"
            : "guest_cancelled",
    c.ownerLang,
    deps.siteUrl,
    c,
    {
      due: trip.responseDue,
      tripLinkUrl: tripLink(deps.siteUrl, c.ownerLang, tripLinkToken(deps.secret, "owner", c.bookingRequestId)),
    }
  );
  const r = await pushToOwner(trx, userId, payload, deps.push);
  if (r.devices === 0) return "no_address";
  return r.delivered > 0 ? "sent" : "failed";
}

export async function runTripConfirmationCycle(
  db: KnexWithTrx,
  deps: Omit<DeliveryDeps, "settings" | "onlyBookingRequestId">
): Promise<{ created: number; silenceAlerts: number; notOpenedAlerts: number; delivered: Record<string, number> }> {
  const settings = await loadTripSettings(db);
  const created = await enqueueDueConfirmations(db, deps.now, settings, deps.secret);
  const silenceAlerts = await enqueueSilenceAlerts(db, deps.now, settings);
  const notOpenedAlerts = await enqueueOwnerNotOpenedAlerts(db, deps.now, settings);
  const delivered = await deliverPendingMessages(db, { ...deps, settings });
  return { created, silenceAlerts, notOpenedAlerts, delivered };
}

// ---- Answers from the links -------------------------------------------------------------------

export type TripRole = "owner" | "guest";
export type TripAction = "confirm" | "problem" | "cancel";

export type TripView = {
  role: TripRole;
  reference: string;
  boat_title: string;
  location_name: string | null;
  trip_start_utc: string;
  trip_end_utc: string;
  status: "upcoming" | "started" | "cancelled" | "inactive";
  owner_response: string | null;
  guest_response: string | null;
  fee_amount: number | null;
  currency: string;
  lang: string;
};

function tokenHash(token: string): string | null {
  const t = String(token || "").trim();
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(t)) return null;
  return hashOwnerToken(t);
}

async function findByToken(db: Knexish, token: string, lock: boolean): Promise<{ id: number; role: TripRole } | null> {
  const h = tokenHash(token);
  if (!h) return null;
  const r = rowsOf(
    await db.raw(
      `SELECT booking_request_id, (owner_token_hash = ?) AS is_owner
       FROM public.booking_trip_confirmations
       WHERE owner_token_hash = ? OR guest_token_hash = ?
       LIMIT 1 ${lock ? "FOR UPDATE" : ""}`,
      [h, h, h]
    )
  )[0];
  if (!r) return null;
  return { id: Number(r.booking_request_id), role: r.is_owner === true ? "owner" : "guest" };
}

function viewOf(trip: TripRow, role: TripRole, now: Date): TripView {
  const c = forReader(trip, role === "owner" ? "owner" : "guest");
  const status: TripView["status"] =
    trip.requestStatus === "cancelled"
      ? "cancelled"
      : trip.requestStatus !== "confirmed"
        ? "inactive"
        : c.tripStart.getTime() <= now.getTime()
          ? "started"
          : "upcoming";
  return {
    role,
    reference: c.reference,
    boat_title: c.boatTitle,
    location_name: c.locationName,
    trip_start_utc: c.tripStart.toISOString(),
    trip_end_utc: c.tripEnd.toISOString(),
    status,
    owner_response: trip.ownerResponse,
    guest_response: trip.guestResponse,
    fee_amount: role === "guest" ? c.feeAmount : null,
    currency: c.currency,
    lang: role === "owner" ? c.ownerLang : c.guestLang,
  };
}

export async function viewTripByToken(db: Knexish, token: string, now: Date): Promise<TripView | null> {
  const found = await findByToken(db, token, false);
  if (!found) return null;
  const trip = await loadTripRow(db, found.id);
  return trip ? viewOf(trip, found.role, now) : null;
}

// Owner: confirm, or report a problem (with a note; the booking stays, the admin decides).
// Guest: confirm, or cancel (no refund of the Sharmar fee; the boat time is released).
// "confirmed" may change to "problem"/"cancelled"; "problem" and "cancelled" are final.
export async function respondToTrip(
  trx: Knexish,
  token: string,
  action: TripAction,
  rawNote: unknown,
  now: Date
): Promise<{ bookingRequestId: number; idempotent: boolean; view: TripView }> {
  const found = await findByToken(trx, token, true);
  if (!found) throw new TripRejection("trip_not_found");
  const { id, role } = found;
  await trx.raw(`SELECT id FROM public.booking_requests WHERE id = ? FOR UPDATE`, [id]);
  const trip = await loadTripRow(trx, id);
  if (!trip) throw new TripRejection("trip_not_found");

  const current = role === "owner" ? trip.ownerResponse : trip.guestResponse;
  const target =
    role === "owner"
      ? action === "confirm" ? "confirmed" : action === "problem" ? "problem" : null
      : action === "confirm" ? "confirmed" : action === "cancel" ? "cancelled" : null;
  if (!target) throw new TripRejection("invalid_action");

  const done = (idempotent: boolean, t: TripRow) => ({ bookingRequestId: id, idempotent, view: viewOf(t, role, now) });
  if (current === target) return done(true, trip);
  if (current === "problem" || current === "cancelled") throw new TripRejection("answer_already_final");
  if (trip.requestStatus !== "confirmed") throw new TripRejection("booking_not_active");
  if (trip.context.tripStart.getTime() <= now.getTime()) throw new TripRejection("trip_already_started");

  const nowIso = now.toISOString();
  if (role === "owner") {
    let note: string | null = null;
    if (target === "problem") {
      note = typeof rawNote === "string" ? rawNote.trim().slice(0, 1000) : "";
      if (!note) throw new TripRejection("problem_note_required");
    }
    await trx.raw(
      `UPDATE public.booking_trip_confirmations
       SET owner_response = ?, owner_responded_at = ?::timestamptz, owner_problem_note = ?
       WHERE booking_request_id = ?`,
      [target, nowIso, note, id]
    );
    if (target === "problem") {
      await recordRequestEvent(trx, {
        bookingRequestId: id,
        fromStatus: "confirmed",
        toStatus: "confirmed",
        actor: "owner",
        reason: "owner_reported_pre_trip_problem",
      });
      await enqueue(trx, id, ["admin_owner_problem"], now);
    }
  } else {
    await trx.raw(
      `UPDATE public.booking_trip_confirmations
       SET guest_response = ?, guest_responded_at = ?::timestamptz
       WHERE booking_request_id = ?`,
      [target, nowIso, id]
    );
    if (target === "cancelled") {
      await trx.raw(
        `UPDATE public.booking_requests
         SET status = 'cancelled', cancellation_reason = 'guest_cancelled_pre_trip', updated_at = ?::timestamptz
         WHERE id = ?`,
        [nowIso, id]
      );
      await trx.raw(`UPDATE public.bookings SET status = 'cancelled' WHERE booking_request_id = ? AND status = 'confirmed'`, [id]);
      await recordRequestEvent(trx, {
        bookingRequestId: id,
        fromStatus: "confirmed",
        toStatus: "cancelled",
        actor: "client",
        reason: "guest_cancelled_pre_trip",
        details: { fee_refunded: false },
      });
      await enqueue(trx, id, ["owner_guest_cancelled", "admin_guest_cancelled", "owner_push_guest_cancelled"], now);
    }
  }
  const after = await loadTripRow(trx, id);
  return done(false, after as TripRow);
}

// ---- E-mail through Resend (HTTP API) ----------------------------------------------------------

export type TripEmailConfig = { apiKey: string; from: string; siteUrl: string; adminEmail: string | null; secret: string };

// Returns null (and the cycle does nothing) unless the flow is switched on and fully configured.
export function tripEmailConfigFromEnv(env: NodeJS.ProcessEnv): { config: TripEmailConfig | null; missing: string[] } {
  const missing: string[] = [];
  if (String(env.TRIP_CONFIRMATION_ENABLED || "").trim() !== "true") return { config: null, missing: ["TRIP_CONFIRMATION_ENABLED"] };
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  const from = String(env.TRIP_EMAIL_FROM || env.BOOKING_NOTIFY_FROM || "").trim();
  const siteUrl = String(env.PUBLIC_SITE_URL || env.SITE_URL || "").trim();
  const adminEmail = String(env.TRIP_ALERT_EMAIL_TO || env.BOOKING_NOTIFY_TO || "").trim() || null;
  const appKeys = String(env.APP_KEYS || "").split(",")[0]?.trim() || "";
  if (!apiKey) missing.push("RESEND_API_KEY");
  if (!from) missing.push("TRIP_EMAIL_FROM");
  if (!/^https:\/\/[^/\s]+/.test(siteUrl)) missing.push("PUBLIC_SITE_URL");
  if (!adminEmail) missing.push("TRIP_ALERT_EMAIL_TO");
  if (!appKeys) missing.push("APP_KEYS");
  if (missing.length) return { config: null, missing };
  return { config: { apiKey, from, siteUrl, adminEmail, secret: appKeys }, missing };
}

export function resendSender(apiKey: string, from: string, fetchImpl: typeof fetch = fetch) {
  return async (message: EmailMessage, idempotencyKey: string): Promise<SendResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          "idempotency-key": idempotencyKey,
        },
        body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text }),
        signal: controller.signal,
      });
      return res.ok ? "sent" : "failed";
    } catch {
      return "failed";
    } finally {
      clearTimeout(timer);
    }
  };
}
