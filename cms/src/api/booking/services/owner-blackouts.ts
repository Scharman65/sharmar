// Owner-closed time ("Закрыть время", calendar protection): time the owner rented out elsewhere or blocked
// for repairs. Stored in public.boat_blackouts as naive UTC timestamps; get_boat_availability() and
// hold_booking() treat it as busy.
//
// A closure and a guest hold for the same boat are serialised by the same per-boat advisory lock that
// hold_booking() takes, so the two can never both succeed for overlapping time.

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

export type CreateBlackoutResult =
  | { ok: true; blackout: any }
  | { ok: false; code: "active_booking_conflict" | "blackout_overlap"; conflictId: number };

// Must run inside a transaction: the advisory lock is held until it ends.
export async function createOwnerBlackout(
  trx: Knexish,
  boat: LogicalBoat,
  range: { start: Date; end: Date },
  reason: string
): Promise<CreateBlackoutResult> {
  const startIso = range.start.toISOString();
  const endIso = range.end.toISOString();

  await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`sharmar:boat-slot:${boat.documentId}`]);

  // Live guest bookings and holds block the closure; a hold whose time ran out does not.
  const booking = rowsOf(
    await trx.raw(
      `SELECT id FROM public.bookings
       WHERE boat_id = ANY(?::int[])
         AND status IN ('hold', 'deposit_paid', 'paid_pending_owner', 'confirmed')
         AND NOT (status = 'hold' AND expires_at IS NOT NULL AND expires_at <= now())
         AND slot_start_utc < ?::timestamptz
         AND slot_end_utc > ?::timestamptz
       ORDER BY slot_start_utc
       LIMIT 1`,
      [boat.boatIds, endIso, startIso]
    )
  )[0];
  if (booking) return { ok: false, code: "active_booking_conflict", conflictId: Number(booking.id) };

  const overlap = rowsOf(
    await trx.raw(
      `SELECT id FROM public.boat_blackouts
       WHERE boat_id = ANY(?::int[])
         AND start_utc < (?::timestamptz AT TIME ZONE 'UTC')
         AND end_utc > (?::timestamptz AT TIME ZONE 'UTC')
       ORDER BY start_utc
       LIMIT 1`,
      [boat.boatIds, endIso, startIso]
    )
  )[0];
  if (overlap) return { ok: false, code: "blackout_overlap", conflictId: Number(overlap.id) };

  const inserted = rowsOf(
    await trx.raw(
      `INSERT INTO public.boat_blackouts (boat_id, start_utc, end_utc, reason, created_at)
       VALUES (?, (?::timestamptz AT TIME ZONE 'UTC'), (?::timestamptz AT TIME ZONE 'UTC'), ?, now())
       RETURNING ${BLACKOUT_COLUMNS}`,
      [boat.requestedBoatId, startIso, endIso, reason]
    )
  )[0];
  return { ok: true, blackout: inserted ?? null };
}

export async function deleteOwnerBlackout(db: Knexish, boat: LogicalBoat, id: number): Promise<any | null> {
  return (
    rowsOf(
      await db.raw(
        `DELETE FROM public.boat_blackouts
         WHERE id = ? AND boat_id = ANY(?::int[])
         RETURNING ${BLACKOUT_COLUMNS}`,
        [id, boat.boatIds]
      )
    )[0] ?? null
  );
}
