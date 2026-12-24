// Admin "Reports" (stage D, 24.12.2026): what happened in a period, in plain numbers.
//
// Money (ADR-0003 §3): Sharmar takes only the 10% service fee online (Dodo); the guest pays the rest to the
// owner in cash on the trip day. So "income" here is the fee that reached Sharmar, and "cash to owners" is
// what owners collect themselves. Dodo's own commission is not known here, so income is before it.
//
// Which date counts:
//   money (fees paid, refunds)        the day the money moved: fee paid / refund completed;
//   requests, rankings of boats/owners the day the guest sent the request.
// A request can therefore appear in the rows because of its payment even if it was created earlier;
// each row says why (createdInPeriod / paidInPeriod / refundedInPeriod).
//
// Read only. Database access only through the passed knex, so everything is tested on PostgreSQL.
import { bookingReferenceFromToken } from "../../booking-request/services/trip-confirmation";

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };

export const REPORT_ROW_LIMIT = 5000;
const MAX_RANGE_MS = 11 * 366 * 24 * 3_600_000;

export type ReportLang = "ru" | "en" | "me";
const STRAPI_LOCALE: Record<ReportLang, string> = { ru: "ru", en: "en", me: "sr-Latn-ME" };

export type ReportRange = { from: Date | null; to: Date };

// from: ISO instant or empty for "all time"; to: ISO instant (exclusive). Both chosen by the admin site
// in Montenegro time and sent as instants.
export function parseReportRange(fromRaw: unknown, toRaw: unknown, now = new Date()): ReportRange | null {
  const parse = (v: unknown): Date | null | undefined => {
    if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return null;
    if (typeof v !== "string" || v.length > 40) return undefined;
    const d = new Date(v.trim());
    return Number.isFinite(d.getTime()) ? d : undefined;
  };
  const from = parse(fromRaw);
  const toParsed = parse(toRaw);
  if (from === undefined || toParsed === undefined) return null;
  const to = toParsed ?? now;
  if (from && from.getTime() >= to.getTime()) return null;
  if (from && to.getTime() - from.getTime() > MAX_RANGE_MS) return null;
  return { from, to };
}

export function parseReportLang(raw: unknown): ReportLang {
  return raw === "en" || raw === "me" ? raw : "ru";
}

export type ReportRow = {
  id: number;
  reference: string;
  status: string;
  bookingMode: string | null;
  createdAt: string | null;
  tripStart: string | null;
  tripEnd: string | null;
  guests: number | null;
  boatDocumentId: string | null;
  boatTitle: string | null;
  marina: string | null;
  route: string | null;
  ownerKey: string | null;
  ownerName: string | null;
  totalCents: number;
  feeCents: number;
  ownerCashCents: number;
  currency: string;
  feePaidCents: number;
  feePaidAt: string | null;
  paymentNeedsReview: boolean;
  refundStatus: string;
  refundCompletedAt: string | null;
  cancellationReason: string | null;
  ownerDecision: "approved" | "declined" | null;
  ownerDecidedAt: string | null;
  createdInPeriod: boolean;
  paidInPeriod: boolean;
  refundedInPeriod: boolean;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

function str(v: unknown): string | null {
  const s = v === null || v === undefined ? "" : String(v).trim();
  return s ? s : null;
}

function cents(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function int(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function isoOrNull(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function inRange(iso: string | null, range: ReportRange): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return (range.from === null || t >= range.from.getTime()) && t < range.to.getTime();
}

// Strapi keeps these columns as "timestamp without time zone" in UTC.
const naive = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const tz = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
// A bound ISO instant as naive UTC, to compare with the columns above.
const bound = `(?::timestamptz AT TIME ZONE 'UTC')`;

// Title of the same document in the admin's language, published row first; falls back to the linked row.
function localized(table: string, column: string, alias: string): string {
  return `COALESCE((
    SELECT x.${column} FROM public.${table} x
    WHERE x.document_id = ${alias}.document_id AND x.locale = ? AND nullif(trim(x.${column}), '') IS NOT NULL
    ORDER BY (x.published_at IS NULL), x.id LIMIT 1
  ), ${alias}.${column})`;
}

const TRANSACTION_KEY = `CASE
    WHEN nullif(trim(p.provider), '') IS NOT NULL AND nullif(trim(p.provider_intent_id), '') IS NOT NULL
    THEN lower(trim(p.provider)) || ':' || trim(p.provider_intent_id)
    ELSE 'payment:' || p.id::text
  END`;

export async function loadReportRows(
  knex: Knexish,
  range: ReportRange,
  lang: ReportLang
): Promise<{ rows: ReportRow[]; truncated: boolean }> {
  const locale = STRAPI_LOCALE[lang];
  // The refund date column was added by a migration as timestamptz, but may be a plain Strapi datetime
  // on an older database. Read its real type so the date is never shifted by the server's time zone.
  const refundType = rowsOf(
    await knex.raw(
      `SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'booking_requests' AND column_name = 'external_refund_completed_at'`
    )
  )[0]?.data_type;
  const refundWithZone = refundType === "timestamp with time zone";
  const refundCol = "br.external_refund_completed_at";
  const refundRead = refundWithZone ? tz(refundCol) : naive(refundCol);
  const refundBound = refundWithZone ? `?::timestamptz` : bound;
  const from = range.from ? range.from.toISOString() : null;
  const to = range.to.toISOString();
  const result = await knex.raw(
    `
    WITH paid AS (
      SELECT s.booking_request_id, sum(s.amount_cents)::bigint AS paid_cents, min(s.paid_at) AS paid_at
      FROM (
        SELECT DISTINCT ON (${TRANSACTION_KEY})
               p.booking_request_id, coalesce(p.amount_cents, 0) AS amount_cents,
               coalesce(p.updated_at, p.created_at) AS paid_at
        FROM public.payments p
        WHERE lower(coalesce(p.status, '')) = 'succeeded' AND p.booking_request_id IS NOT NULL
        ORDER BY ${TRANSACTION_KEY}, coalesce(p.updated_at, p.created_at) ASC NULLS LAST, p.id ASC
      ) s
      GROUP BY s.booking_request_id
    ),
    review AS (
      SELECT p.booking_request_id, count(*)::int AS n
      FROM public.payments p
      WHERE lower(coalesce(p.status, '')) = 'succeeded_needs_review' AND p.booking_request_id IS NOT NULL
      GROUP BY p.booking_request_id
    ),
    decision AS (
      SELECT DISTINCT ON (ev.booking_request_id) ev.booking_request_id, ev.reason, ev.created_at
      FROM public.booking_request_events ev
      WHERE ev.actor = 'owner' AND ev.reason IN ('owner_approved', 'owner_declined')
      ORDER BY ev.booking_request_id, ev.created_at, ev.id
    )
    SELECT br.id, br.public_token, br.status, br.booking_mode, br.people_count, br.cancellation_reason,
           br.external_refund_status, ${refundRead} AS refund_completed_at,
           ${naive("br.created_at")} AS created_at,
           COALESCE(${tz("bk.slot_start_utc")}, ${naive("br.start_datetime")}) AS trip_start,
           COALESCE(${tz("bk.slot_end_utc")}, ${naive("br.end_datetime")}) AS trip_end,
           br.customer_total_amount, br.marketplace_fee_amount, br.owner_amount, br.currency,
           b.document_id AS boat_document_id,
           ${localized("boats", "title", "b")} AS boat_title,
           ${localized("locations", "name", "loc")} AS marina,
           ${localized("experiences", "title", "ex")} AS route,
           b.owner_user_id, op.first_name, op.last_name, op.company_name,
           paid.paid_cents, ${naive("paid.paid_at")} AS paid_at,
           coalesce(review.n, 0) AS review_count,
           decision.reason AS owner_decision, ${tz("decision.created_at")} AS owner_decided_at
    FROM public.booking_requests br
    LEFT JOIN LATERAL (
      SELECT x.boat_id, x.slot_start_utc, x.slot_end_utc
      FROM public.bookings x WHERE x.booking_request_id = br.id ORDER BY x.id DESC LIMIT 1
    ) bk ON true
    LEFT JOIN LATERAL (
      SELECT l.boat_id FROM public.booking_requests_boat_lnk l WHERE l.booking_request_id = br.id ORDER BY l.id LIMIT 1
    ) bl ON true
    LEFT JOIN public.boats b ON b.id = COALESCE(bk.boat_id, bl.boat_id)
    LEFT JOIN LATERAL (
      SELECT l2.location_id FROM public.boats_home_marina_lnk l2 WHERE l2.boat_id = b.id ORDER BY l2.id LIMIT 1
    ) ml ON true
    LEFT JOIN public.locations loc ON loc.id = ml.location_id
    LEFT JOIN LATERAL (
      SELECT el.experience_id FROM public.booking_requests_experience_lnk el
      WHERE el.booking_request_id = br.id ORDER BY el.id LIMIT 1
    ) erl ON true
    LEFT JOIN public.experiences ex ON ex.id = erl.experience_id
    LEFT JOIN public.owner_profiles_user_lnk opul ON opul.user_id = b.owner_user_id
    LEFT JOIN public.owner_profiles op ON op.id = opul.owner_profile_id
    LEFT JOIN paid ON paid.booking_request_id = br.id
    LEFT JOIN review ON review.booking_request_id = br.id
    LEFT JOIN decision ON decision.booking_request_id = br.id
    WHERE ((?::timestamptz IS NULL OR br.created_at >= ${bound}) AND br.created_at < ${bound})
       OR (paid.paid_at IS NOT NULL AND (?::timestamptz IS NULL OR paid.paid_at >= ${bound}) AND paid.paid_at < ${bound})
       OR (br.external_refund_completed_at IS NOT NULL
           AND (?::timestamptz IS NULL OR ${refundCol} >= ${refundBound})
           AND ${refundCol} < ${refundBound})
    ORDER BY br.created_at DESC NULLS LAST, br.id DESC
    LIMIT ?
    `,
    [
      locale, // boat title
      locale, // marina
      locale, // route
      from, from, to,
      from, from, to,
      from, from, to,
      REPORT_ROW_LIMIT + 1,
    ]
  );
  const raw = rowsOf(result);
  const truncated = raw.length > REPORT_ROW_LIMIT;
  const rows = raw.slice(0, REPORT_ROW_LIMIT).map((r) => mapRow(r, range));
  return { rows, truncated };
}

function mapRow(r: any, range: ReportRange): ReportRow {
  const ownerUser = str(r.owner_user_id);
  const personal = [str(r.first_name), str(r.last_name)].filter(Boolean).join(" ");
  const ownerName = personal || str(r.company_name) || null;
  const reference = (() => {
    const ref = bookingReferenceFromToken(r.public_token);
    return ref && ref !== "SH-?" ? ref : `#${r.id}`;
  })();
  const decision = str(r.owner_decision);
  const createdAt = isoOrNull(r.created_at);
  const feePaidAt = isoOrNull(r.paid_at);
  const refundCompletedAt = isoOrNull(r.refund_completed_at);
  const refundStatus = str(r.external_refund_status) || "none";
  return {
    id: int(r.id),
    reference,
    status: str(r.status) || "",
    bookingMode: str(r.booking_mode),
    createdAt,
    tripStart: isoOrNull(r.trip_start),
    tripEnd: isoOrNull(r.trip_end),
    guests: r.people_count === null || r.people_count === undefined ? null : int(r.people_count),
    boatDocumentId: str(r.boat_document_id),
    boatTitle: str(r.boat_title)?.replace(/[\s.]+$/u, "") || null,
    marina: str(r.marina),
    route: str(r.route),
    ownerKey: ownerUser,
    ownerName,
    totalCents: cents(r.customer_total_amount),
    feeCents: cents(r.marketplace_fee_amount),
    ownerCashCents: cents(r.owner_amount),
    currency: (str(r.currency) || "EUR").toUpperCase(),
    feePaidCents: int(r.paid_cents),
    feePaidAt,
    paymentNeedsReview: int(r.review_count) > 0,
    refundStatus,
    refundCompletedAt,
    cancellationReason: str(r.cancellation_reason),
    ownerDecision: decision === "owner_approved" ? "approved" : decision === "owner_declined" ? "declined" : null,
    ownerDecidedAt: isoOrNull(r.owner_decided_at),
    createdInPeriod: inRange(createdAt, range),
    paidInPeriod: inRange(feePaidAt, range),
    refundedInPeriod: refundStatus === "completed" && inRange(refundCompletedAt, range),
  };
}

// ---- Summary (pure) ----

export type ReportMoney = {
  feesPaid: { count: number; cents: number };
  refunded: { count: number; cents: number };
  incomeCents: number;
  tripsValueCents: number;
  ownersCashCents: number;
};

export type ReportOutcome =
  | "waiting_owner"
  | "waiting_payment"
  | "confirmed"
  | "completed"
  | "paid_conflict"
  | "declined"
  | "owner_no_answer"
  | "guest_no_payment"
  | "cancelled_guest"
  | "cancelled_owner"
  | "cancelled_weather"
  | "cancelled_admin"
  | "cancelled_platform"
  | "cancelled_other"
  | "other";

export const REPORT_OUTCOMES: readonly ReportOutcome[] = [
  "waiting_owner",
  "waiting_payment",
  "confirmed",
  "completed",
  "paid_conflict",
  "declined",
  "owner_no_answer",
  "guest_no_payment",
  "cancelled_guest",
  "cancelled_owner",
  "cancelled_weather",
  "cancelled_admin",
  "cancelled_platform",
  "cancelled_other",
  "other",
];

export function outcomeOf(row: Pick<ReportRow, "status" | "cancellationReason">): ReportOutcome {
  switch (row.status) {
    case "new":
    case "pending":
    case "pending_owner":
    case "paid_pending_owner":
      return "waiting_owner";
    case "awaiting_payment":
    case "approved_awaiting_payment":
    case "approved":
      return "waiting_payment";
    case "confirmed":
      return "confirmed";
    case "completed":
      return "completed";
    case "paid_conflict":
      return "paid_conflict";
    case "declined":
      return "declined";
    case "owner_expired":
      return "owner_no_answer";
    case "payment_expired":
    case "expired":
      return "guest_no_payment";
    case "cancelled":
      // Schema values (client, owner, ...) and the codes the code itself writes (guest_cancelled_pre_trip,
      // admin_cancelled, admin_cancelled_after_payment): both mean the same thing to the admin.
      switch (row.cancellationReason) {
        case "client":
        case "guest_cancelled_pre_trip":
          return "cancelled_guest";
        case "owner":
        case "owner_no_show":
          return "cancelled_owner";
        case "weather":
          return "cancelled_weather";
        case "admin":
        case "admin_cancelled":
        case "admin_cancelled_after_payment":
          return "cancelled_admin";
        case "platform_error":
          return "cancelled_platform";
        default:
          return "cancelled_other";
      }
    default:
      return "other";
  }
}

// A booking = the service fee was paid (ADR-0003: confirmed if and only if the fee is paid).
const isBooking = (row: ReportRow) => row.feePaidCents > 0;
const isCancelled = (row: ReportRow) => row.status === "cancelled";
const isOwnerCancellation = (row: ReportRow) =>
  row.status === "cancelled" && (row.cancellationReason === "owner" || row.cancellationReason === "owner_no_show");

export type ReportBoat = {
  documentId: string | null;
  title: string | null;
  marina: string | null;
  ownerName: string | null;
  requests: number;
  bookings: number;
  cancelled: number;
  tripsValueCents: number;
  feeCents: number;
};

export type ReportOwner = {
  key: string | null;
  name: string | null;
  boats: number;
  requests: number;
  bookings: number;
  answered: number;
  noAnswer: number;
  declined: number;
  medianAnswerMinutes: number | null;
  ownerCancellations: number;
};

export type AdminReport = {
  range: { from: string | null; to: string };
  currency: string;
  otherCurrencies: string[];
  money: ReportMoney;
  requests: { total: number; bookings: number; outcomes: Partial<Record<ReportOutcome, number>> };
  boats: ReportBoat[];
  owners: ReportOwner[];
  refundsWaiting: number;
  paymentsNeedingReview: number;
  rows: ReportRow[];
  truncated: boolean;
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function summarizeReport(
  rows: ReportRow[],
  range: ReportRange,
  extra: { refundsWaiting: number; truncated: boolean }
): AdminReport {
  // All prices are fixed in EUR (ADR-0003 §3). Another currency would be a data error: it is never
  // added to EUR, only reported so the admin can see it.
  const currency = "EUR";
  const otherCurrencies = [...new Set(rows.map((r) => r.currency).filter((c) => c !== currency))].sort();
  const same = rows.filter((r) => r.currency === currency);

  const money: ReportMoney = {
    feesPaid: { count: 0, cents: 0 },
    refunded: { count: 0, cents: 0 },
    incomeCents: 0,
    tripsValueCents: 0,
    ownersCashCents: 0,
  };
  for (const row of same) {
    if (row.paidInPeriod) {
      money.feesPaid.count += 1;
      money.feesPaid.cents += row.feePaidCents;
      if (!isCancelled(row)) {
        money.tripsValueCents += row.totalCents;
        money.ownersCashCents += row.ownerCashCents;
      }
    }
    if (row.refundedInPeriod) {
      money.refunded.count += 1;
      money.refunded.cents += row.feePaidCents > 0 ? row.feePaidCents : row.feeCents;
    }
  }
  money.incomeCents = money.feesPaid.cents - money.refunded.cents;

  const created = rows.filter((r) => r.createdInPeriod);
  const outcomes: Partial<Record<ReportOutcome, number>> = {};
  for (const row of created) {
    const o = outcomeOf(row);
    outcomes[o] = (outcomes[o] ?? 0) + 1;
  }

  const boatMap = new Map<string, ReportBoat>();
  for (const row of created) {
    const key = row.boatDocumentId ?? "";
    let boat = boatMap.get(key);
    if (!boat) {
      boat = {
        documentId: row.boatDocumentId,
        title: row.boatTitle,
        marina: row.marina,
        ownerName: row.ownerName,
        requests: 0,
        bookings: 0,
        cancelled: 0,
        tripsValueCents: 0,
        feeCents: 0,
      };
      boatMap.set(key, boat);
    }
    boat.requests += 1;
    if (isCancelled(row)) boat.cancelled += 1;
    if (isBooking(row)) {
      boat.bookings += 1;
      if (row.currency === currency) {
        boat.feeCents += row.feePaidCents;
        if (!isCancelled(row)) boat.tripsValueCents += row.totalCents;
      }
    }
  }
  const boats = [...boatMap.values()].sort(
    (a, b) => b.bookings - a.bookings || b.requests - a.requests || String(a.title).localeCompare(String(b.title))
  );

  const ownerMap = new Map<string, ReportOwner & { boatSet: Set<string>; answerMinutes: number[] }>();
  for (const row of created) {
    const key = row.ownerKey ?? "";
    let owner = ownerMap.get(key);
    if (!owner) {
      owner = {
        key: row.ownerKey,
        name: row.ownerName,
        boats: 0,
        requests: 0,
        bookings: 0,
        answered: 0,
        noAnswer: 0,
        declined: 0,
        medianAnswerMinutes: null,
        ownerCancellations: 0,
        boatSet: new Set(),
        answerMinutes: [],
      };
      ownerMap.set(key, owner);
    }
    owner.requests += 1;
    if (row.boatDocumentId) owner.boatSet.add(row.boatDocumentId);
    if (isBooking(row)) owner.bookings += 1;
    if (row.ownerDecision) {
      owner.answered += 1;
      if (row.ownerDecision === "declined") owner.declined += 1;
      if (row.createdAt && row.ownerDecidedAt) {
        const minutes = Math.round((new Date(row.ownerDecidedAt).getTime() - new Date(row.createdAt).getTime()) / 60_000);
        if (minutes >= 0) owner.answerMinutes.push(minutes);
      }
    }
    if (row.status === "owner_expired") owner.noAnswer += 1;
    if (isOwnerCancellation(row)) owner.ownerCancellations += 1;
  }
  const owners: ReportOwner[] = [...ownerMap.values()]
    .map(({ boatSet, answerMinutes, ...owner }) => ({
      ...owner,
      boats: boatSet.size,
      medianAnswerMinutes: median(answerMinutes),
    }))
    .sort((a, b) => b.requests - a.requests || String(a.name).localeCompare(String(b.name)));

  return {
    range: { from: range.from ? range.from.toISOString() : null, to: range.to.toISOString() },
    currency,
    otherCurrencies,
    money,
    requests: { total: created.length, bookings: created.filter(isBooking).length, outcomes },
    boats,
    owners,
    refundsWaiting: extra.refundsWaiting,
    paymentsNeedingReview: rows.filter((r) => r.paymentNeedsReview).length,
    rows,
    truncated: extra.truncated,
  };
}

export async function buildAdminReport(knex: Knexish, range: ReportRange, lang: ReportLang): Promise<AdminReport> {
  const { rows, truncated } = await loadReportRows(knex, range, lang);
  const waiting = rowsOf(
    await knex.raw(`SELECT count(*)::int AS n FROM public.booking_requests WHERE external_refund_status = 'required'`)
  )[0];
  return summarizeReport(rows, range, { refundsWaiting: int(waiting?.n), truncated });
}
