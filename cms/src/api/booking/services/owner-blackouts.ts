// Owner-closed time ("Закрыть время", calendar protection): time the owner rented out elsewhere or blocked
// for repairs. Stored in public.boat_blackouts as naive UTC timestamps; get_boat_availability() and
// hold_booking() treat it as busy.
//
// A closure and a guest hold for the same boat are serialised by the same per-boat advisory lock that
// hold_booking() takes, so the two can never both succeed for overlapping time.

import { bookingReferenceFromToken } from "../../booking-request/services/trip-confirmation";

type Knexish = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<any>;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

export const MAX_BLACKOUT_DAYS = 400;
const DAY_MS = 86_400_000;

// An explicit zone is required: a bare local time would be read in whatever zone the server runs in.
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export type BlackoutRangeCode =
  | "valid_start_utc_and_end_utc_required"
  | "end_must_be_after_start"
  | "blackout_in_past"
  | "blackout_too_long";

export type BlackoutRange = { ok: true; start: Date; end: Date } | { ok: false; code: BlackoutRangeCode };

export function checkBlackoutRange(startRaw: unknown, endRaw: unknown, now: Date): BlackoutRange {
  const startText = typeof startRaw === "string" ? startRaw.trim() : "";
  const endText = typeof endRaw === "string" ? endRaw.trim() : "";
  if (!ISO_WITH_ZONE.test(startText) || !ISO_WITH_ZONE.test(endText)) {
    return { ok: false, code: "valid_start_utc_and_end_utc_required" };
  }
  const start = new Date(startText);
  const end = new Date(endText);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    return { ok: false, code: "valid_start_utc_and_end_utc_required" };
  }
  if (end.getTime() <= start.getTime()) return { ok: false, code: "end_must_be_after_start" };
  if (end.getTime() <= now.getTime()) return { ok: false, code: "blackout_in_past" };
  if (end.getTime() - start.getTime() > MAX_BLACKOUT_DAYS * DAY_MS) return { ok: false, code: "blackout_too_long" };
  return { ok: true, start, end };
}

// Free-text reason is internal to the owner; keep it short and never empty in storage.
export function blackoutReason(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim().slice(0, 200) : "";
  return text || "owner_blocked";
}

// Times leave the database as explicit UTC strings, independent of the driver's and server's time zone.
const BLACKOUT_COLUMNS = `
  id,
  boat_id,
  to_char(start_utc, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_utc,
  to_char(end_utc, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_utc,
  reason,
  closed_by,
  created_at`;

export type LogicalBoat = { requestedBoatId: number; documentId: string; boatIds: number[] };

export async function listOwnerBlackouts(db: Knexish, boat: LogicalBoat): Promise<any[]> {
  return rowsOf(
    await db.raw(
      `SELECT ${BLACKOUT_COLUMNS}
       FROM public.boat_blackouts
       WHERE boat_id = ANY(?::int[])
       ORDER BY start_utc ASC, id ASC
       LIMIT 300`,
      [boat.boatIds]
    )
  );
}

// What blocks a closure, so the admin can see which request or closure it is (24.12.2026).
export type BlackoutConflict = {
  id: number;
  reference: string | null;
  start_utc: string;
  end_utc: string;
  closed_by: "owner" | "admin" | "calendar" | null;
};

export type CreateBlackoutResult =
  | { ok: true; blackout: any }
  | { ok: false; code: "active_booking_conflict" | "blackout_overlap"; conflictId: number; conflict: BlackoutConflict };

export type ClosedBy = "owner" | "admin";

// Must run inside a transaction: the advisory lock is held until it ends.
export async function createOwnerBlackout(
  trx: Knexish,
  boat: LogicalBoat,
  range: { start: Date; end: Date },
  reason: string,
  closedBy: ClosedBy = "owner",
  // Guest trips are checked from here (default: the start). The admin closes whole days from today:
  // a trip that already ended earlier today must not block it.
  bookingsFrom?: Date
): Promise<CreateBlackoutResult> {
  const startIso = range.start.toISOString();
  const endIso = range.end.toISOString();
  const bookingsFromIso = (bookingsFrom && bookingsFrom.getTime() > range.start.getTime() ? bookingsFrom : range.start).toISOString();

  await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`sharmar:boat-slot:${boat.documentId}`]);

  // Live guest bookings and holds block the closure; a hold whose time ran out does not.
  const booking = rowsOf(
    await trx.raw(
      `SELECT bk.id, br.public_token,
              to_char(bk.slot_start_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_utc,
              to_char(bk.slot_end_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_utc
       FROM public.bookings bk
       LEFT JOIN public.booking_requests br ON br.id = bk.booking_request_id
       WHERE bk.boat_id = ANY(?::int[])
         AND bk.status IN ('hold', 'deposit_paid', 'paid_pending_owner', 'confirmed')
         AND NOT (bk.status = 'hold' AND bk.expires_at IS NOT NULL AND bk.expires_at <= now())
         AND bk.slot_start_utc < ?::timestamptz
         AND bk.slot_end_utc > ?::timestamptz
       ORDER BY bk.slot_start_utc
       LIMIT 1`,
      [boat.boatIds, endIso, bookingsFromIso]
    )
  )[0];
  if (booking) {
    const ref = booking.public_token ? bookingReferenceFromToken(booking.public_token) : null;
    return {
      ok: false,
      code: "active_booking_conflict",
      conflictId: Number(booking.id),
      conflict: {
        id: Number(booking.id),
        reference: ref && ref !== "SH-?" ? ref : null,
        start_utc: String(booking.start_utc),
        end_utc: String(booking.end_utc),
        closed_by: null,
      },
    };
  }

  const overlap = rowsOf(
    await trx.raw(
      `SELECT ${BLACKOUT_COLUMNS} FROM public.boat_blackouts
       WHERE boat_id = ANY(?::int[])
         AND start_utc < (?::timestamptz AT TIME ZONE 'UTC')
         AND end_utc > (?::timestamptz AT TIME ZONE 'UTC')
       ORDER BY start_utc
       LIMIT 1`,
      [boat.boatIds, endIso, startIso]
    )
  )[0];
  if (overlap) {
    return {
      ok: false,
      code: "blackout_overlap",
      conflictId: Number(overlap.id),
      conflict: {
        id: Number(overlap.id),
        reference: null,
        start_utc: String(overlap.start_utc),
        end_utc: String(overlap.end_utc),
        closed_by: overlap.closed_by === "admin" ? "admin" : overlap.closed_by === "calendar" ? "calendar" : "owner",
      },
    };
  }

  const inserted = rowsOf(
    await trx.raw(
      `INSERT INTO public.boat_blackouts (boat_id, start_utc, end_utc, reason, closed_by, created_at)
       VALUES (?, (?::timestamptz AT TIME ZONE 'UTC'), (?::timestamptz AT TIME ZONE 'UTC'), ?, ?, now())
       RETURNING ${BLACKOUT_COLUMNS}`,
      [boat.requestedBoatId, startIso, endIso, reason, closedBy]
    )
  )[0];
  return { ok: true, blackout: inserted ?? null };
}

// The owner removes only his own closures; the admin only the admin's. A closure the other side made is
// refused with a code, never deleted (an owner's closure may stand for a rental outside Sharmar).
export type DeleteBlackoutResult =
  | { ok: true; blackout: any }
  | { ok: false; code: "blackout_not_found" | "blackout_closed_by_admin" | "blackout_closed_by_owner" | "blackout_from_calendar" };

export async function deleteBlackoutAs(db: Knexish, boat: LogicalBoat, id: number, by: ClosedBy): Promise<DeleteBlackoutResult> {
  const deleted = rowsOf(
    await db.raw(
      `DELETE FROM public.boat_blackouts
       WHERE id = ? AND boat_id = ANY(?::int[]) AND closed_by = ?
       RETURNING ${BLACKOUT_COLUMNS}`,
      [id, boat.boatIds, by]
    )
  )[0];
  if (deleted) return { ok: true, blackout: deleted };
  const other = rowsOf(
    await db.raw(`SELECT closed_by FROM public.boat_blackouts WHERE id = ? AND boat_id = ANY(?::int[])`, [id, boat.boatIds])
  )[0];
  if (!other) return { ok: false, code: "blackout_not_found" };
  // Time from a synced calendar goes away when it is gone there or the link is removed (26.12.2026).
  if (other.closed_by === "calendar") return { ok: false, code: "blackout_from_calendar" };
  return { ok: false, code: other.closed_by === "admin" ? "blackout_closed_by_admin" : "blackout_closed_by_owner" };
}

export async function deleteOwnerBlackout(db: Knexish, boat: LogicalBoat, id: number): Promise<any | null> {
  const r = await deleteBlackoutAs(db, boat, id, "owner");
  return "code" in r ? null : r.blackout;
}

// ---- Guest requests and bookings in the owner's calendar (24.12.2026) ----
// The owner saw only his own closed time, so 30.12 read "Open" while a guest request held it. These are the
// same slots that make the time busy for guests (get_boat_availability): live holds, paid and confirmed
// bookings. No guest name or contact is returned: the owner gets those after payment, by e-mail.

export type OwnerGuestSlotKind = "booked" | "waiting_owner" | "waiting_payment" | "guest_checkout";

export type OwnerGuestSlot = {
  id: number;
  kind: OwnerGuestSlotKind;
  reference: string | null;
  start_utc: string;
  end_utc: string;
  guests: number | null;
  route: string | null;
  owner_response_due_utc: string | null;
};

const STRAPI_LOCALE: Record<string, string> = { ru: "ru", en: "en", me: "sr-Latn-ME" };

export function guestSlotKind(slotStatus: string, requestStatus: string | null): OwnerGuestSlotKind {
  if (slotStatus !== "hold") return "booked";
  if (requestStatus === "pending_owner") return "waiting_owner";
  if (requestStatus === "awaiting_payment" || requestStatus === "approved_awaiting_payment") return "waiting_payment";
  return "guest_checkout";
}

export async function listOwnerGuestSlots(db: Knexish, boat: LogicalBoat, lang: string, now = new Date()): Promise<OwnerGuestSlot[]> {
  const locale = STRAPI_LOCALE[lang] ?? "en";
  const iso = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
  const rows = rowsOf(
    await db.raw(
      `SELECT b.id, b.status AS slot_status, ${iso("b.slot_start_utc")} AS start_utc, ${iso("b.slot_end_utc")} AS end_utc,
              br.status AS request_status, br.public_token, br.people_count,
              to_char(br.owner_response_due_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS owner_response_due_utc,
              COALESCE((
                SELECT x.title FROM public.experiences x
                WHERE x.document_id = ex.document_id AND x.locale = ? AND nullif(trim(x.title), '') IS NOT NULL
                ORDER BY (x.published_at IS NULL), x.id LIMIT 1
              ), ex.title) AS route
       FROM public.bookings b
       LEFT JOIN public.booking_requests br ON br.id = b.booking_request_id
       LEFT JOIN LATERAL (
         SELECT el.experience_id FROM public.booking_requests_experience_lnk el
         WHERE el.booking_request_id = br.id ORDER BY el.id LIMIT 1
       ) erl ON true
       LEFT JOIN public.experiences ex ON ex.id = erl.experience_id
       WHERE b.boat_id = ANY(?::int[])
         AND b.status IN ('hold', 'deposit_paid', 'paid_pending_owner', 'confirmed')
         AND NOT (b.status = 'hold' AND b.expires_at IS NOT NULL AND b.expires_at <= ?::timestamptz)
         AND b.slot_end_utc > ?::timestamptz - interval '1 day'
       ORDER BY b.slot_start_utc ASC, b.id ASC
       LIMIT 300`,
      [locale, boat.boatIds, now.toISOString(), now.toISOString()]
    )
  );
  return rows.map((r) => {
    const ref = r.public_token ? bookingReferenceFromToken(r.public_token) : null;
    const guests = Number(r.people_count);
    return {
      id: Number(r.id),
      kind: guestSlotKind(String(r.slot_status || ""), r.request_status ? String(r.request_status) : null),
      reference: ref && ref !== "SH-?" ? ref : null,
      start_utc: String(r.start_utc),
      end_utc: String(r.end_utc),
      guests: Number.isFinite(guests) && guests > 0 ? guests : null,
      route: r.route ? String(r.route).trim() || null : null,
      owner_response_due_utc: r.owner_response_due_utc ? String(r.owner_response_due_utc) : null,
    };
  });
}
