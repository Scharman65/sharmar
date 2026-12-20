// ADR-0003 booking lifecycle: database access helpers (knex connection or transaction).
import type { GuestKeys, LifecycleSettings, TimingRule } from "./lifecycle";

type Knexish = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<any>;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export class LifecycleConfigError extends Error {}

// Most live unpaid requests one guest may have for overlapping time (booking_lifecycle_settings).
export async function loadGuestPendingLimit(db: Knexish): Promise<number> {
  const row = rowsOf(
    await db.raw(`SELECT value FROM public.booking_lifecycle_settings WHERE key = 'max_pending_requests_per_guest_same_time'`)
  )[0];
  const n = toNumberOrNull(row?.value);
  if (n === null || !Number.isInteger(n) || n < 1) {
    throw new LifecycleConfigError("booking_lifecycle_settings.max_pending_requests_per_guest_same_time is missing or invalid");
  }
  return n;
}

// Serialises requests of one guest (same e-mail or phone) inside the caller's transaction, then counts that
// guest's live unpaid requests whose held time overlaps [start, end). Time comes from the linked slot
// (timestamptz), so the count does not depend on the session time zone.
export async function lockGuestAndCountPendingOverlaps(trx: Knexish, keys: GuestKeys, start: Date, end: Date): Promise<number> {
  const lockKeys = [keys.email ? `email:${keys.email}` : null, keys.phone ? `phone:${keys.phone}` : null]
    .filter((k): k is string => k !== null)
    .sort();
  if (lockKeys.length === 0) return 0;
  for (const key of lockKeys) {
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`sharmar:guest:${key}`]);
  }
  const row = rowsOf(
    await trx.raw(
      `SELECT count(DISTINCT br.id)::int AS n
       FROM public.booking_requests br
       JOIN public.bookings bk ON bk.booking_request_id = br.id
       WHERE br.status IN ('pending_owner', 'approved_awaiting_payment', 'awaiting_payment')
         AND bk.status = 'hold'
         AND bk.expires_at > now()
         AND bk.slot_start_utc < ?::timestamptz
         AND bk.slot_end_utc > ?::timestamptz
         AND (
           (?::text IS NOT NULL AND lower(btrim(br.email)) = ?::text)
           OR (?::text IS NOT NULL AND regexp_replace(coalesce(br.phone, ''), '[^0-9]', '', 'g') = ?::text)
         )`,
      [end.toISOString(), start.toISOString(), keys.email, keys.email, keys.phone, keys.phone]
    )
  )[0];
  return Number(row?.n ?? 0);
}

export async function loadTimingRules(db: Knexish): Promise<TimingRule[]> {
  const rows = rowsOf(
    await db.raw(
      `SELECT min_hours_before_start, max_hours_before_start, owner_response_hours, payment_window_hours
       FROM public.booking_timing_rules
       ORDER BY min_hours_before_start DESC`
    )
  );
  const rules = rows.map((r) => ({
    minHours: Number(r.min_hours_before_start),
    maxHours: toNumberOrNull(r.max_hours_before_start),
    ownerResponseHours: toNumberOrNull(r.owner_response_hours),
    paymentWindowHours: toNumberOrNull(r.payment_window_hours),
  }));
  if (rules.length === 0) throw new LifecycleConfigError("booking_timing_rules is empty");
  return rules;
}

const REQUIRED_NUMERIC_SETTINGS = {
  instant_hold_minutes: "instantHoldMinutes",
  checkout_hold_minutes: "checkoutHoldMinutes",
  payment_cutoff_hours_before_start: "paymentCutoffHoursBeforeStart",
  request_mode_min_hours_before_start: "requestModeMinHoursBeforeStart",
} as const;

export async function loadLifecycleSettings(db: Knexish): Promise<LifecycleSettings> {
  const rows = rowsOf(await db.raw(`SELECT key, value FROM public.booking_lifecycle_settings`));
  const byKey = new Map<string, unknown>(rows.map((r) => [String(r.key), r.value]));
  const out: Partial<LifecycleSettings> = {};
  for (const [key, field] of Object.entries(REQUIRED_NUMERIC_SETTINGS)) {
    const n = toNumberOrNull(byKey.get(key));
    if (n === null || n < 0) throw new LifecycleConfigError(`booking_lifecycle_settings.${key} is missing or invalid`);
    (out as any)[field] = n;
  }
  const version = byKey.get("cancellation_policy_version");
  if (typeof version !== "string" || !version.trim()) {
    throw new LifecycleConfigError("booking_lifecycle_settings.cancellation_policy_version is missing");
  }
  out.cancellationPolicyVersion = version.trim();
  return out as LifecycleSettings;
}

// "Completed rental" = a confirmed/completed request on any boat of this owner whose trip has ended.
export async function ownerHasCompletedRental(db: Knexish, boatId: number): Promise<boolean> {
  const rows = rowsOf(
    await db.raw(
      `SELECT EXISTS (
         SELECT 1
         FROM public.boats target
         JOIN public.boats owned ON owned.owner_user_id = target.owner_user_id
         JOIN public.booking_requests_boat_lnk l ON l.boat_id = owned.id
         JOIN public.booking_requests br ON br.id = l.booking_request_id
         WHERE target.id = ?
           AND target.owner_user_id IS NOT NULL
           AND br.status IN ('confirmed', 'completed')
           AND br.end_datetime < (now() AT TIME ZONE 'UTC')
       ) AS has_completed`,
      [boatId]
    )
  );
  return Boolean(rows[0]?.has_completed);
}

export type BoatBookingInfo = { id: number; documentId: string; instantBooking: boolean };

export async function loadBoatBookingInfo(db: Knexish, boatId: number): Promise<BoatBookingInfo | null> {
  const rows = rowsOf(
    await db.raw(
      `SELECT id, document_id, coalesce(instant_booking, false) AS instant_booking
       FROM public.boats WHERE id = ? LIMIT 1`,
      [boatId]
    )
  );
  const r = rows[0];
  if (!r || !r.document_id) return null;
  return { id: Number(r.id), documentId: String(r.document_id), instantBooking: Boolean(r.instant_booking) };
}

export type LockedHold = {
  id: number;
  boatId: number;
  boatDocumentId: string | null;
  slotStartUtc: Date;
  slotEndUtc: Date;
  status: string;
  expiresAt: Date | null;
  bookingRequestId: number | null;
};

export async function lockHoldByPublicId(trx: Knexish, publicId: string): Promise<LockedHold | null> {
  const rows = rowsOf(
    await trx.raw(
      `SELECT bk.id, bk.boat_id, b.document_id AS boat_document_id, bk.slot_start_utc, bk.slot_end_utc,
              bk.status, bk.expires_at, bk.booking_request_id
       FROM public.bookings bk
       LEFT JOIN public.boats b ON b.id = bk.boat_id
       WHERE bk.public_id = ?::uuid
       FOR UPDATE OF bk`,
      [publicId]
    )
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    boatId: Number(r.boat_id),
    boatDocumentId: r.boat_document_id ? String(r.boat_document_id) : null,
    slotStartUtc: new Date(r.slot_start_utc),
    slotEndUtc: new Date(r.slot_end_utc),
    status: String(r.status),
    expiresAt: r.expires_at ? new Date(r.expires_at) : null,
    bookingRequestId: r.booking_request_id === null || r.booking_request_id === undefined ? null : Number(r.booking_request_id),
  };
}

export async function lockSlotForRequest(trx: Knexish, bookingRequestId: number): Promise<LockedHold | null> {
  const rows = rowsOf(
    await trx.raw(
      `SELECT bk.id, bk.boat_id, NULL AS boat_document_id, bk.slot_start_utc, bk.slot_end_utc,
              bk.status, bk.expires_at, bk.booking_request_id
       FROM public.bookings bk
       WHERE bk.booking_request_id = ? AND bk.status IN ('hold', 'confirmed')
       FOR UPDATE`,
      [bookingRequestId]
    )
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    boatId: Number(r.boat_id),
    boatDocumentId: null,
    slotStartUtc: new Date(r.slot_start_utc),
    slotEndUtc: new Date(r.slot_end_utc),
    status: String(r.status),
    expiresAt: r.expires_at ? new Date(r.expires_at) : null,
    bookingRequestId,
  };
}

export async function attachHoldToRequest(
  trx: Knexish,
  holdId: number,
  bookingRequestId: number,
  holdExpiresAt: Date
): Promise<void> {
  const result = await trx.raw(
    `UPDATE public.bookings
     SET booking_request_id = ?, expires_at = ?
     WHERE id = ? AND status = 'hold' AND booking_request_id IS NULL`,
    [bookingRequestId, holdExpiresAt.toISOString(), holdId]
  );
  if (Number(result?.rowCount ?? 0) !== 1) throw new Error("hold_attach_failed");
}

export async function setSlotExpiry(trx: Knexish, slotId: number, expiresAt: Date): Promise<void> {
  await trx.raw(`UPDATE public.bookings SET expires_at = ? WHERE id = ? AND status = 'hold'`, [
    expiresAt.toISOString(),
    slotId,
  ]);
}

export async function releaseSlot(trx: Knexish, slotId: number, status: "cancelled" | "expired"): Promise<void> {
  await trx.raw(`UPDATE public.bookings SET status = ? WHERE id = ? AND status = 'hold'`, [status, slotId]);
}

export async function recordRequestEvent(
  trx: Knexish,
  event: {
    bookingRequestId: number;
    fromStatus: string | null;
    toStatus: string;
    actor: "system" | "client" | "owner" | "admin" | "payment_provider";
    reason?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  await trx.raw(
    `INSERT INTO public.booking_request_events
       (booking_request_id, from_status, to_status, actor, reason, details)
     VALUES (?, ?, ?, ?, ?, ?::jsonb)`,
    [
      event.bookingRequestId,
      event.fromStatus,
      event.toStatus,
      event.actor,
      event.reason ?? null,
      JSON.stringify(event.details ?? {}),
    ]
  );
}

export async function expireLifecycle(db: Knexish): Promise<void> {
  await db.raw(`SELECT public.expire_booking_lifecycle()`);
}

function isoUtc(column: string): string {
  return `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
}

// Locks the booking request row for the duration of the transaction and returns its lifecycle fields.
export async function lockRequestByPublicToken(trx: Knexish, publicToken: string) {
  const rows = rowsOf(
    await trx.raw(
      // booking_requests datetimes are naive UTC (Strapi "datetime"); format them as ISO UTC in SQL
      // so the result does not depend on the Node process time zone.
      `SELECT id, status, booking_mode,
              ${isoUtc("start_datetime")} AS start_datetime,
              ${isoUtc("end_datetime")} AS end_datetime,
              ${isoUtc("owner_response_due_at")} AS owner_response_due_at,
              ${isoUtc("payment_due_at")} AS payment_due_at
       FROM public.booking_requests
       WHERE public_token = ?
       FOR UPDATE`,
      [publicToken]
    )
  );
  const r = rows[0];
  if (!r) return null;
  const utc = (v: unknown) => (v ? new Date(String(v)) : null);
  return {
    id: Number(r.id),
    status: String(r.status || ""),
    bookingMode: r.booking_mode ? String(r.booking_mode) : null,
    start: utc(r.start_datetime),
    end: utc(r.end_datetime),
    ownerResponseDueAt: utc(r.owner_response_due_at),
    paymentDueAt: utc(r.payment_due_at),
  };
}

// Public boat responses: instant_booking becomes the *effective* flag (boat flag AND owner has a
// completed rental). instant_booking=false stays false; an item that cannot be checked shows false.
export async function applyEffectiveInstantBooking(db: Knexish, items: any[]): Promise<void> {
  const ids = items
    .filter((item) => item && item.instant_booking === true && Number.isFinite(Number(item.id)))
    .map((item) => Number(item.id));
  if (ids.length === 0) return;
  const rows = rowsOf(
    await db.raw(
      `SELECT target.id
       FROM public.boats target
       WHERE target.id = ANY(?::int[])
         AND target.owner_user_id IS NOT NULL
         AND EXISTS (
           SELECT 1
           FROM public.boats owned
           JOIN public.booking_requests_boat_lnk l ON l.boat_id = owned.id
           JOIN public.booking_requests br ON br.id = l.booking_request_id
           WHERE owned.owner_user_id = target.owner_user_id
             AND br.status IN ('confirmed', 'completed')
             AND br.end_datetime < (now() AT TIME ZONE 'UTC')
         )`,
      [ids]
    )
  );
  const allowed = new Set(rows.map((r) => Number(r.id)));
  for (const item of items) {
    if (item && item.instant_booking === true) item.instant_booking = allowed.has(Number(item.id));
  }
}
