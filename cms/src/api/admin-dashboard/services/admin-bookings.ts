// Admin "Requests and bookings" section: list, card, and the three admin actions (decisions 23.12.2026).
// Database access only through the passed knex/transaction, so everything is tested on PostgreSQL.
//
// Attention ("needs the admin now"), red in the admin:
//   owner_not_opened     pending_owner, the owner has not opened the request for 30 min (or a quarter of
//                        the answer window, whichever is shorter), and no admin has contacted the owner since;
//   owner_deadline_soon  pending_owner and less than 6 hours are left for the owner's answer;
//   owner_problem        the owner pressed "There is a problem" before a paid trip, not handled yet;
//   paid_conflict        paid, but the time was already taken;
//   message_failed       an e-mail or push to this booking failed after all attempts (trip not over yet);
//   refund_required      a fee refund was promised and is not done yet (even on a closed booking); when the
//                        refund goes to a bank account it reads refund_bank_waiting / refund_bank_expired /
//                        refund_bank_transfer instead, by the step of the IBAN link (27.12.2026).
//
// Actions, each with a required reason and a journal entry (actor 'admin'):
//   cancel           the request or booking is cancelled, the time is freed, guest and owner are told;
//   extend_deadline  the owner gets 6, 12 or 24 more hours, never later than 6 hours before the trip;
//   contacted_owner  "I contacted the owner": clears owner_not_opened / owner_problem.
// Not here on purpose: approving for the owner, changing prices, refunds (refunds come with Dodo).
import { recordRequestEvent, setSlotExpiry } from "../../booking-request/services/lifecycle-db";
import { bookingReferenceFromToken, enqueue, type MessageKind } from "../../booking-request/services/trip-confirmation";
import { refundBankSummary, type RefundBankSummary } from "../../payment/services/refund-bank";
import {
  messengerDigits,
  normalizeTripLang,
  ownerNudgeText,
  type TripContext,
} from "../../booking-request/services/trip-confirmation-texts";

type Knexish = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<any>;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

function str(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v).trim();
  return s ? s : null;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function date(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d : null;
}

const HOUR = 3_600_000;
const MINUTE = 60_000;

export const STATUS_GROUPS = {
  awaiting_owner: ["pending_owner", "paid_pending_owner"],
  awaiting_payment: ["awaiting_payment", "approved_awaiting_payment"],
  confirmed: ["confirmed", "paid_conflict"],
  closed: ["declined", "owner_expired", "payment_expired", "cancelled", "completed", "expired"],
} as const;

const CLOSED = new Set<string>(STATUS_GROUPS.closed);
const PAID = new Set<string>(STATUS_GROUPS.confirmed);
const KNOWN = new Set<string>([
  ...STATUS_GROUPS.awaiting_owner,
  ...STATUS_GROUPS.awaiting_payment,
  ...STATUS_GROUPS.confirmed,
  ...STATUS_GROUPS.closed,
]);

export type AdminBookingFilter = "attention" | "awaiting_owner" | "awaiting_payment" | "confirmed" | "closed" | "other" | "all";
export const ADMIN_BOOKING_FILTERS: readonly AdminBookingFilter[] = [
  "attention",
  "awaiting_owner",
  "awaiting_payment",
  "confirmed",
  "closed",
  "other",
  "all",
];

export function parseAdminBookingFilter(raw: unknown): AdminBookingFilter | null {
  const v = typeof raw === "string" && raw.trim() ? raw.trim() : "attention";
  return (ADMIN_BOOKING_FILTERS as readonly string[]).includes(v) ? (v as AdminBookingFilter) : null;
}

export type AttentionReason =
  | "owner_not_opened"
  | "owner_deadline_soon"
  | "owner_problem"
  | "paid_conflict"
  | "message_failed"
  | "refund_required"
  // Fee refund to a bank account (27.12.2026): what the admin waits for or has to do now.
  | "refund_bank_waiting"
  | "refund_bank_expired"
  | "refund_bank_transfer";

export type AttentionInput = {
  status: string;
  createdAt: Date | null;
  viewedAt: Date | null;
  ownerResponseDueAt: Date | null;
  tripStart: Date | null;
  tripEnd: Date | null;
  ownerResponse: string | null;
  ownerRespondedAt: Date | null;
  lastAdminContactAt: Date | null;
  failedMessages: number;
  // "required" until the fee is refunded in Dodo and refund.succeeded arrives (27.12.2026).
  externalRefundStatus?: string | null;
  // The latest IBAN link of the booking, if the admin asked for one.
  refundBankStatus?: string | null;
  refundBankExpiresAt?: Date | null;
};

// Pure: what makes a booking red for the admin right now.
export function attentionReasons(r: AttentionInput, now: Date, notOpenedMinutes: number): AttentionReason[] {
  const out: AttentionReason[] = [];
  const t = now.getTime();
  const due = r.ownerResponseDueAt;
  const waitingOwner = r.status === "pending_owner" && due !== null && due.getTime() > t;
  if (waitingOwner && r.viewedAt === null && r.createdAt) {
    const window = due!.getTime() - r.createdAt.getTime();
    const after = r.createdAt.getTime() + Math.min(notOpenedMinutes * MINUTE, Math.max(0, window / 4));
    const contacted = r.lastAdminContactAt !== null && r.lastAdminContactAt.getTime() >= r.createdAt.getTime();
    if (t >= after && !contacted) out.push("owner_not_opened");
  }
  if (waitingOwner && due!.getTime() - t < 6 * HOUR) out.push("owner_deadline_soon");
  if (
    r.status === "confirmed" &&
    r.ownerResponse === "problem" &&
    r.tripStart !== null &&
    r.tripStart.getTime() > t &&
    !(r.lastAdminContactAt && r.ownerRespondedAt && r.lastAdminContactAt.getTime() >= r.ownerRespondedAt.getTime())
  ) {
    out.push("owner_problem");
  }
  if (r.status === "paid_conflict") out.push("paid_conflict");
  if (r.failedMessages > 0 && (r.tripEnd === null || r.tripEnd.getTime() > t)) out.push("message_failed");
  // A refund the admin promised stays red, even on a closed booking, until it is done (Dodo confirms it, or
  // "transfer done" after a bank transfer). The reason says what is next.
  if (r.externalRefundStatus === "required") {
    const bank = r.refundBankStatus ?? null;
    if (bank === "submitted") out.push("refund_bank_transfer");
    else if (bank === "requested") {
      const open = r.refundBankExpiresAt != null && r.refundBankExpiresAt.getTime() > t;
      out.push(open ? "refund_bank_waiting" : "refund_bank_expired");
    } else out.push("refund_required");
  }
  return out;
}

export function statusGroup(status: string): Exclude<AdminBookingFilter, "attention" | "all"> {
  for (const [group, list] of Object.entries(STATUS_GROUPS)) {
    if ((list as readonly string[]).includes(status)) return group as Exclude<AdminBookingFilter, "attention" | "all" | "other">;
  }
  return "other";
}

// Naive UTC columns of booking_requests (timestamp without time zone) read as ISO with Z.
const naive = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const tz = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

const BASE_SELECT = `
  SELECT br.id, br.public_token, br.status, br.booking_mode, br.full_name, br.email, br.phone, br.guest_locale,
         br.people_count, br.owner_amount, br.marketplace_fee_amount, br.customer_total_amount, br.currency,
         br.external_refund_status, br.cancellation_reason,
         rbk.status AS refund_bank_status, ${tz("rbk.expires_at")} AS refund_bank_expires_at,
         ${naive("br.created_at")} AS created_at, ${naive("br.viewed_at")} AS viewed_at,
         ${naive("br.owner_response_due_at")} AS owner_response_due_at, ${naive("br.payment_due_at")} AS payment_due_at,
         COALESCE(${tz("bk.slot_start_utc")}, ${naive("br.start_datetime")}) AS trip_start,
         COALESCE(${tz("bk.slot_end_utc")}, ${naive("br.end_datetime")}) AS trip_end,
         bk.status AS slot_status,
         b.id AS boat_id, b.title AS boat_title, e.title AS route_title,
         u.email AS owner_email, op.first_name AS owner_first_name, op.last_name AS owner_last_name,
         op.phone AS owner_phone, op.whatsapp_number AS owner_whatsapp, op.preferred_language AS owner_language,
         c.owner_response, c.owner_problem_note, c.guest_response, ${tz("c.owner_responded_at")} AS owner_responded_at,
         (SELECT count(*)::int FROM public.booking_trip_messages m
            WHERE m.booking_request_id = br.id AND m.status = 'failed') AS failed_messages,
         (SELECT ${tz("max(ev.created_at)")} FROM public.booking_request_events ev
            WHERE ev.booking_request_id = br.id AND ev.reason = 'admin_contacted_owner') AS last_admin_contact_at
  FROM public.booking_requests br
  LEFT JOIN LATERAL (
    SELECT x.boat_id, x.slot_start_utc, x.slot_end_utc, x.status
    FROM public.bookings x WHERE x.booking_request_id = br.id ORDER BY x.id DESC LIMIT 1
  ) bk ON true
  LEFT JOIN LATERAL (
    SELECT l.boat_id FROM public.booking_requests_boat_lnk l WHERE l.booking_request_id = br.id ORDER BY l.id LIMIT 1
  ) bl ON true
  LEFT JOIN public.boats b ON b.id = COALESCE(bk.boat_id, bl.boat_id)
  LEFT JOIN LATERAL (
    SELECT ex.title FROM public.booking_requests_experience_lnk el
    JOIN public.experiences ex ON ex.id = el.experience_id
    WHERE el.booking_request_id = br.id ORDER BY el.id LIMIT 1
  ) e ON true
  LEFT JOIN public.up_users u ON u.id = b.owner_user_id
  LEFT JOIN public.owner_profiles_user_lnk opul ON opul.user_id = u.id
  LEFT JOIN public.owner_profiles op ON op.id = opul.owner_profile_id
  LEFT JOIN public.booking_trip_confirmations c ON c.booking_request_id = br.id
  LEFT JOIN LATERAL (
    SELECT rb.status, rb.expires_at FROM public.refund_bank_requests rb
    WHERE rb.booking_request_id = br.id ORDER BY rb.id DESC LIMIT 1
  ) rbk ON true
`;

export type AdminBookingRow = {
  id: number;
  reference: string;
  status: string;
  group: string;
  bookingMode: string | null;
  boatTitle: string | null;
  routeTitle: string | null;
  tripStart: string | null;
  tripEnd: string | null;
  createdAt: string | null;
  viewedAt: string | null;
  ownerResponseDueAt: string | null;
  paymentDueAt: string | null;
  slotStatus: string | null;
  guest: { name: string | null; email: string | null; phone: string | null; language: string };
  owner: {
    name: string | null;
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    language: string;
  };
  money: { ownerAmount: number | null; fee: number | null; total: number | null; currency: string };
  externalRefundStatus: string;
  cancellationReason: string | null;
  tripConfirmation: { ownerResponse: string | null; ownerProblemNote: string | null; guestResponse: string | null };
  failedMessages: number;
  lastAdminContactAt: string | null;
  attention: AttentionReason[];
};

function iso(d: Date | null): string | null {
  return d ? d.toISOString() : null;
}

function mapRow(r: any, now: Date, notOpenedMinutes: number): AdminBookingRow {
  const status = String(r.status || "");
  const ownerName = [str(r.owner_first_name), str(r.owner_last_name)].filter(Boolean).join(" ") || null;
  const createdAt = date(r.created_at);
  const viewedAt = date(r.viewed_at);
  const ownerDue = date(r.owner_response_due_at);
  const tripStart = date(r.trip_start);
  const tripEnd = date(r.trip_end);
  const lastContact = date(r.last_admin_contact_at);
  const failedMessages = Number(r.failed_messages) || 0;
  return {
    id: Number(r.id),
    reference: (() => {
      const ref = bookingReferenceFromToken(r.public_token);
      return ref && ref !== "SH-?" ? ref : `#${r.id}`;
    })(),
    status,
    group: statusGroup(status),
    bookingMode: str(r.booking_mode),
    boatTitle: str(r.boat_title)?.replace(/[\s.]+$/u, "") || null,
    routeTitle: str(r.route_title),
    tripStart: iso(tripStart),
    tripEnd: iso(tripEnd),
    createdAt: iso(createdAt),
    viewedAt: iso(viewedAt),
    ownerResponseDueAt: iso(ownerDue),
    paymentDueAt: iso(date(r.payment_due_at)),
    slotStatus: str(r.slot_status),
    guest: { name: str(r.full_name), email: str(r.email), phone: str(r.phone), language: normalizeTripLang(r.guest_locale) },
    owner: {
      name: ownerName,
      email: str(r.owner_email),
      phone: str(r.owner_phone),
      whatsapp: str(r.owner_whatsapp),
      language: normalizeTripLang(r.owner_language),
    },
    money: {
      ownerAmount: num(r.owner_amount),
      fee: num(r.marketplace_fee_amount),
      total: num(r.customer_total_amount),
      currency: (str(r.currency) || "EUR").toUpperCase(),
    },
    externalRefundStatus: str(r.external_refund_status) || "none",
    cancellationReason: str(r.cancellation_reason),
    tripConfirmation: {
      ownerResponse: str(r.owner_response),
      ownerProblemNote: str(r.owner_problem_note),
      guestResponse: str(r.guest_response),
    },
    failedMessages,
    lastAdminContactAt: iso(lastContact),
    attention: attentionReasons(
      {
        status,
        createdAt,
        viewedAt,
        ownerResponseDueAt: ownerDue,
        tripStart,
        tripEnd,
        ownerResponse: str(r.owner_response),
        ownerRespondedAt: date(r.owner_responded_at),
        lastAdminContactAt: lastContact,
        failedMessages,
        externalRefundStatus: str(r.external_refund_status),
        refundBankStatus: str(r.refund_bank_status),
        refundBankExpiresAt: date(r.refund_bank_expires_at),
      },
      now,
      notOpenedMinutes
    ),
  };
}

// "SH-B4C9907E" / "b4c9907e" → the hex the reference is made from; null if it is not a reference.
export function referenceHex(q: string): string | null {
  const m = q.trim().match(/^(?:sh-?)?([0-9a-f]{4,8})$/i);
  return m ? m[1].toLowerCase() : null;
}

export type ListInput = {
  filter: AdminBookingFilter;
  q?: string | null;
  limit?: number;
  offset?: number;
  now: Date;
  notOpenedMinutes: number;
};

export type ListResult = {
  items: AdminBookingRow[];
  total: number;
  counts: Record<AdminBookingFilter, number>;
};

// Active bookings (not closed) are few, so "needs attention" is computed for all of them in code,
// together with closed ones still waiting for a fee refund; the other closed ones are paged in SQL.
export async function listAdminBookings(db: Knexish, input: ListInput): Promise<ListResult> {
  const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 50)));
  const offset = Math.max(0, Math.trunc(input.offset ?? 0));
  const q = (input.q ?? "").trim().slice(0, 100);

  const where: string[] = [];
  const bindings: unknown[] = [];
  if (q) {
    const hex = referenceHex(q);
    // "069 123 456", "+382 69 123 456" and "00382..." all find the same guest: compare without leading zeros.
    const digits = q.replace(/\D/g, "").replace(/^0+/, "");
    const parts = [`br.full_name ILIKE ?`, `br.email ILIKE ?`];
    bindings.push(`%${q}%`, `%${q}%`);
    if (hex) {
      parts.push(`lower(replace(coalesce(br.public_token, ''), '-', '')) LIKE ?`);
      bindings.push(`${hex}%`);
    }
    if (digits.length >= 6) {
      parts.push(`regexp_replace(coalesce(br.phone, ''), '\\D', '', 'g') LIKE ?`);
      bindings.push(`%${digits}%`);
    }
    if (/^\d+$/.test(q)) {
      parts.push(`br.id = ?`);
      bindings.push(Number(q));
    }
    where.push(`(${parts.join(" OR ")})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  // Counts per status group (with the same search), plus "attention" over the active ones.
  const countRows = rowsOf(
    await db.raw(`SELECT br.status, count(*)::int AS n FROM public.booking_requests br ${whereSql} GROUP BY br.status`, bindings)
  );
  const counts: Record<AdminBookingFilter, number> = {
    attention: 0,
    awaiting_owner: 0,
    awaiting_payment: 0,
    confirmed: 0,
    closed: 0,
    other: 0,
    all: 0,
  };
  for (const r of countRows) {
    const n = Number(r.n) || 0;
    counts[statusGroup(String(r.status || ""))] += n;
    counts.all += n;
  }

  const activeStatuses = [...STATUS_GROUPS.awaiting_owner, ...STATUS_GROUPS.awaiting_payment, ...STATUS_GROUPS.confirmed];
  const activeWhere = [...where, `(br.status = ANY(?::text[]) OR br.external_refund_status = 'required')`];
  const activeRows = rowsOf(
    await db.raw(`${BASE_SELECT} WHERE ${activeWhere.join(" AND ")} ORDER BY br.created_at DESC, br.id DESC LIMIT 500`, [
      ...bindings,
      activeStatuses,
    ])
  ).map((r) => mapRow(r, input.now, input.notOpenedMinutes));
  const attention = activeRows.filter((r) => r.attention.length > 0);
  counts.attention = attention.length;

  if (input.filter === "attention") {
    attention.sort((a, b) => (a.ownerResponseDueAt || a.tripStart || "").localeCompare(b.ownerResponseDueAt || b.tripStart || ""));
    return { items: attention.slice(offset, offset + limit), total: attention.length, counts };
  }
  if (input.filter === "awaiting_owner" || input.filter === "awaiting_payment" || input.filter === "confirmed") {
    const group = input.filter;
    const items = activeRows.filter((r) => r.group === group);
    items.sort((a, b) => (a.tripStart || "").localeCompare(b.tripStart || ""));
    return { items: items.slice(offset, offset + limit), total: items.length, counts };
  }

  const pageWhere = [...where];
  const pageBindings = [...bindings];
  if (input.filter === "closed") {
    pageWhere.push(`br.status = ANY(?::text[])`);
    pageBindings.push([...STATUS_GROUPS.closed]);
  } else if (input.filter === "other") {
    pageWhere.push(`NOT (coalesce(br.status, '') = ANY(?::text[]))`);
    pageBindings.push([...KNOWN]);
  }
  const pageSql = pageWhere.length ? `WHERE ${pageWhere.join(" AND ")}` : "";
  const rows = rowsOf(
    await db.raw(`${BASE_SELECT} ${pageSql} ORDER BY br.created_at DESC NULLS LAST, br.id DESC LIMIT ? OFFSET ?`, [
      ...pageBindings,
      limit,
      offset,
    ])
  ).map((r) => mapRow(r, input.now, input.notOpenedMinutes));
  const total = input.filter === "closed" ? counts.closed : input.filter === "other" ? counts.other : counts.all;
  return { items: rows, total, counts };
}

export type AdminBookingDetail = AdminBookingRow & {
  events: Array<{ at: string | null; from: string | null; to: string; actor: string; reason: string | null; details: unknown }>;
  messages: Array<{ kind: string; status: string; attempts: number; createdAt: string | null; sentAt: string | null }>;
  contact: { whatsappUrl: string | null; viberUrl: string | null; phone: string | null; email: string | null; text: string | null };
  actions: {
    cancel: boolean;
    extendDeadline: boolean;
    contactedOwner: boolean;
    refundChoiceRequired: boolean;
    // Fee refund to a bank account (27.12.2026).
    requestIban: boolean;
    revealIban: boolean;
    markIbanPaid: boolean;
  };
  refundBank: RefundBankSummary | null;
};

function contextOf(row: AdminBookingRow): TripContext {
  return {
    bookingRequestId: row.id,
    reference: row.reference,
    boatTitle: row.boatTitle || "—",
    locationName: null,
    tripStart: row.tripStart ? new Date(row.tripStart) : new Date(0),
    tripEnd: row.tripEnd ? new Date(row.tripEnd) : new Date(0),
    peopleCount: null,
    ownerAmount: row.money.ownerAmount,
    feeAmount: row.money.fee,
    currency: row.money.currency,
    guestName: row.guest.name || "",
    guestEmail: row.guest.email,
    guestPhone: row.guest.phone,
    guestLang: normalizeTripLang(row.guest.language),
    ownerName: row.owner.name,
    ownerEmail: row.owner.email,
    ownerPhone: row.owner.phone,
    ownerWhatsapp: row.owner.whatsapp,
    ownerLang: normalizeTripLang(row.owner.language),
  };
}

// Ready-made links to write to the owner, with the text in the owner's language for this situation.
export function ownerContact(row: AdminBookingRow, siteUrl: string | null) {
  const c = contextOf(row);
  const kind =
    row.tripConfirmation.ownerResponse === "problem"
      ? "problem"
      : row.status === "confirmed"
        ? "silence"
        : "not_opened";
  const text =
    row.tripStart === null
      ? null
      : ownerNudgeText(kind, c, {
          due: row.ownerResponseDueAt ? new Date(row.ownerResponseDueAt) : null,
          siteUrl: siteUrl || undefined,
        });
  const wa = messengerDigits(row.owner.whatsapp || row.owner.phone);
  const viber = messengerDigits(row.owner.phone || row.owner.whatsapp);
  return {
    whatsappUrl: wa ? `https://wa.me/${wa}${text ? `?text=${encodeURIComponent(text)}` : ""}` : null,
    viberUrl: viber ? `viber://chat?number=%2B${viber}${text ? `&draft=${encodeURIComponent(text)}` : ""}` : null,
    phone: row.owner.phone || row.owner.whatsapp,
    email: row.owner.email,
    text,
  };
}

export function allowedActions(row: AdminBookingRow, now: Date) {
  const closed = CLOSED.has(row.status);
  const started = row.tripStart !== null && new Date(row.tripStart).getTime() <= now.getTime();
  const paid = PAID.has(row.status);
  return {
    cancel: !closed && !(paid && started),
    extendDeadline:
      row.status === "pending_owner" &&
      row.ownerResponseDueAt !== null &&
      new Date(row.ownerResponseDueAt).getTime() > now.getTime() &&
      row.tripStart !== null &&
      new Date(row.ownerResponseDueAt).getTime() < new Date(row.tripStart).getTime() - 6 * HOUR,
    contactedOwner: !closed,
    refundChoiceRequired: paid,
  };
}

async function loadRow(db: Knexish, id: number, now: Date, notOpenedMinutes: number): Promise<AdminBookingRow | null> {
  const r = rowsOf(await db.raw(`${BASE_SELECT} WHERE br.id = ? LIMIT 1`, [id]))[0];
  return r ? mapRow(r, now, notOpenedMinutes) : null;
}

export async function getAdminBooking(
  db: Knexish,
  id: number,
  opts: { now: Date; notOpenedMinutes: number; siteUrl: string | null }
): Promise<AdminBookingDetail | null> {
  const row = await loadRow(db, id, opts.now, opts.notOpenedMinutes);
  if (!row) return null;
  const events = rowsOf(
    await db.raw(
      `SELECT ${tz("created_at")} AS at, from_status, to_status, actor, reason, details
       FROM public.booking_request_events WHERE booking_request_id = ? ORDER BY created_at, id`,
      [id]
    )
  ).map((e) => ({
    at: str(e.at),
    from: str(e.from_status),
    to: String(e.to_status),
    actor: String(e.actor),
    reason: str(e.reason),
    details: e.details ?? {},
  }));
  const messages = rowsOf(
    await db.raw(
      `SELECT kind, status, attempts, ${tz("created_at")} AS created_at, ${tz("sent_at")} AS sent_at
       FROM public.booking_trip_messages WHERE booking_request_id = ? ORDER BY id`,
      [id]
    )
  ).map((m) => ({
    kind: String(m.kind),
    status: String(m.status),
    attempts: Number(m.attempts) || 0,
    createdAt: str(m.created_at),
    sentAt: str(m.sent_at),
  }));
  const refundBank = await refundBankSummary(db, id, opts.now);
  const submitted = refundBank?.status === "submitted";
  return {
    ...row,
    events,
    messages,
    contact: ownerContact(row, opts.siteUrl),
    actions: {
      ...allowedActions(row, opts.now),
      // Also after the guest answered: a wrong account (the transfer came back) needs a new link.
      requestIban: row.externalRefundStatus === "required",
      revealIban: submitted,
      markIbanPaid: submitted,
    },
    refundBank,
  };
}

export class AdminBookingRejection extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export type AdminAction =
  | { action: "cancel"; reason: string; refundNeeded?: boolean | null }
  | { action: "extend_deadline"; reason: string; hours: number }
  | { action: "contacted_owner"; reason: string };

export function parseAdminAction(body: unknown): AdminAction | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) return null;
  if (b.action === "cancel") {
    const refund = b.refund_needed;
    if (refund !== undefined && refund !== null && typeof refund !== "boolean") return null;
    return { action: "cancel", reason, refundNeeded: typeof refund === "boolean" ? refund : null };
  }
  if (b.action === "extend_deadline") {
    const hours = Number(b.hours);
    if (![6, 12, 24].includes(hours)) return null;
    return { action: "extend_deadline", reason, hours };
  }
  if (b.action === "contacted_owner") return { action: "contacted_owner", reason };
  return null;
}

export type ActionResult = { bookingRequestId: number; status: string; notify: boolean; ownerResponseDueAt?: string };

// Runs inside a transaction (trx). The booking row is locked first, so two admins cannot act at once.
export async function applyAdminAction(
  trx: Knexish,
  id: number,
  action: AdminAction,
  opts: { now: Date; notOpenedMinutes: number }
): Promise<ActionResult> {
  const locked = rowsOf(await trx.raw(`SELECT id FROM public.booking_requests WHERE id = ? FOR UPDATE`, [id]))[0];
  if (!locked) throw new AdminBookingRejection("booking_request_not_found");
  const row = await loadRow(trx, id, opts.now, opts.notOpenedMinutes);
  if (!row) throw new AdminBookingRejection("booking_request_not_found");
  const allowed = allowedActions(row, opts.now);
  const nowIso = opts.now.toISOString();

  if (action.action === "contacted_owner") {
    if (!allowed.contactedOwner) throw new AdminBookingRejection("booking_closed");
    await recordRequestEvent(trx, {
      bookingRequestId: id,
      fromStatus: row.status,
      toStatus: row.status,
      actor: "admin",
      reason: "admin_contacted_owner",
      details: { admin_reason: action.reason },
    });
    return { bookingRequestId: id, status: row.status, notify: false };
  }

  if (action.action === "extend_deadline") {
    if (!allowed.extendDeadline) throw new AdminBookingRejection("deadline_not_extendable");
    const currentDue = new Date(row.ownerResponseDueAt as string);
    const cap = new Date(new Date(row.tripStart as string).getTime() - 6 * HOUR);
    const wanted = new Date(currentDue.getTime() + action.hours * HOUR);
    const newDue = wanted.getTime() > cap.getTime() ? cap : wanted;
    if (newDue.getTime() <= currentDue.getTime()) throw new AdminBookingRejection("deadline_not_extendable");
    await trx.raw(
      `UPDATE public.booking_requests
       SET owner_response_due_at = (?::timestamptz AT TIME ZONE 'UTC'), updated_at = (?::timestamptz AT TIME ZONE 'UTC')
       WHERE id = ? AND status = 'pending_owner'`,
      [newDue.toISOString(), nowIso, id]
    );
    const slot = rowsOf(
      await trx.raw(`SELECT id FROM public.bookings WHERE booking_request_id = ? AND status = 'hold' ORDER BY id DESC LIMIT 1`, [id])
    )[0];
    if (slot) await setSlotExpiry(trx, Number(slot.id), newDue);
    await recordRequestEvent(trx, {
      bookingRequestId: id,
      fromStatus: row.status,
      toStatus: row.status,
      actor: "admin",
      reason: "admin_extended_owner_deadline",
      details: {
        admin_reason: action.reason,
        hours: action.hours,
        from_due: currentDue.toISOString(),
        to_due: newDue.toISOString(),
        capped: newDue.getTime() !== wanted.getTime(),
      },
    });
    return { bookingRequestId: id, status: row.status, notify: false, ownerResponseDueAt: newDue.toISOString() };
  }

  // cancel
  if (!allowed.cancel) throw new AdminBookingRejection(CLOSED.has(row.status) ? "booking_closed" : "trip_already_started");
  const paid = PAID.has(row.status);
  if (paid && typeof action.refundNeeded !== "boolean") throw new AdminBookingRejection("refund_choice_required");
  const reasonCode = paid ? "admin_cancelled_after_payment" : "admin_cancelled";
  await trx.raw(
    `UPDATE public.booking_requests
     SET status = 'cancelled', cancellation_reason = ?, updated_at = (?::timestamptz AT TIME ZONE 'UTC')
     WHERE id = ?`,
    [reasonCode, nowIso, id]
  );
  if (paid && action.refundNeeded === true) {
    await trx.raw(
      `UPDATE public.booking_requests
       SET external_refund_status = 'required', external_refund_marked_at = coalesce(external_refund_marked_at, now()),
           external_refund_completed_at = NULL
       WHERE id = ? AND coalesce(external_refund_status, 'none') <> 'completed'`,
      [id]
    );
  }
  await trx.raw(`UPDATE public.bookings SET status = 'cancelled' WHERE booking_request_id = ? AND status IN ('hold', 'confirmed')`, [id]);
  await recordRequestEvent(trx, {
    bookingRequestId: id,
    fromStatus: row.status,
    toStatus: "cancelled",
    actor: "admin",
    reason: reasonCode,
    details: { admin_reason: action.reason, refund_needed: paid ? action.refundNeeded : null },
  });
  // The owner hears about it only if the owner already knew about this booking (a request waiting for
  // the owner, approved by the owner, or paid). An instant booking that was never paid stays between
  // the guest and Sharmar.
  const ownerKnew = row.status !== "awaiting_payment";
  const kinds: MessageKind[] = ["guest_admin_cancelled"];
  if (ownerKnew) kinds.push("owner_admin_cancelled", "owner_push_admin_cancelled");
  await enqueue(trx, id, kinds, opts.now);
  return { bookingRequestId: id, status: "cancelled", notify: true };
}
