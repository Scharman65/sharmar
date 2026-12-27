// Fee refund to a bank account (decisions 27.12.2026; cancellation policy variant B).
//
// When the fee cannot go back to the card through Dodo (more than 30 days after the payment, or Dodo refused),
// ORNOVA WELLNESS DOO transfers it to the guest's IBAN. The IBAN is asked for only through this secure form:
//   1. The admin presses "Ask for IBAN" in a booking whose refund is required. A row is made with a random
//      nonce; the guest gets the link "<row id>.<HMAC(APP_KEYS, id, nonce)>" by e-mail. It works once, 7 days.
//      Asking again replaces the earlier link (and erases anything given through it).
//   2. The guest enters the holder's name and the IBAN (checked with the ISO 13616 mod-97 rule). Both are stored
//      only encrypted (AES-256-GCM, key REFUND_BANK_KEY from the server settings, never in the database); the
//      last 4 characters stay readable to tell accounts apart. The admin gets an e-mail without the account.
//   3. The admin shows the IBAN in the booking card (each showing is journaled), transfers the money and
//      presses "Transfer done": the refund is completed and the guest is told.
//   4. The encrypted data is erased 30 days after "transfer done" (and at once when a link is replaced).
//
// Database access only through the passed knex/transaction, so everything is tested on PostgreSQL.
// This module does not import the trip messages module (that one imports this one): it queues its e-mails
// with its own small INSERT into booking_trip_messages.
import crypto from "crypto";

import { recordRequestEvent } from "../../booking-request/services/lifecycle-db";

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

const DAY = 24 * 3_600_000;
export const REFUND_BANK_LINK_DAYS = 7;
export const REFUND_BANK_KEEP_DAYS = 30;

export class RefundBankRejection extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

// ---- Key and encryption ----

// REFUND_BANK_KEY: 32 random bytes as base64 (44 characters) or hex (64 characters).
export function refundBankKey(env: NodeJS.ProcessEnv): Buffer | null {
  const raw = String(env.REFUND_BANK_KEY || "").trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  if (/^[A-Za-z0-9+/_-]{43}=?$/.test(raw)) {
    const key = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    return key.length === 32 ? key : null;
  }
  return null;
}

export function encryptText(key: Buffer, text: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("sharmar-refund-bank:v1"));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decryptText(key: Buffer, stored: string): string {
  const parts = String(stored || "").split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new RefundBankRejection("refund_bank_data_unreadable", 500);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
    decipher.setAAD(Buffer.from("sharmar-refund-bank:v1"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // Wrong key (it was changed on the server) or damaged data: never show half-decrypted text.
    throw new RefundBankRejection("refund_bank_data_unreadable", 500);
  }
}

// The links are signed with the first APP_KEYS value, like the trip and review links.
export function refundBankSecret(env: NodeJS.ProcessEnv): string {
  return String(env.APP_KEYS || "").split(",")[0]?.trim() || "";
}

// ---- Input ----

// "me25 5050 0001 2345 6789 51" → "ME25505000012345678951", or null when it is not a valid IBAN.
export function normalizeIban(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 64) return null;
  const iban = raw.replace(/[\s\-.]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const digits = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1 ? iban : null;
}

export function formatIban(iban: string): string {
  return iban.replace(/(.{4})/g, "$1 ").trim();
}

// The account holder's name: letters required, no control characters, 2–140 characters.
export function cleanHolder(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 140 || !/\p{L}/u.test(name)) return null;
  return name;
}

// ---- Link ----

function mac(secret: string, id: number, nonce: string): string {
  return crypto.createHmac("sha256", secret).update(`sharmar-refund-bank:v1:${id}:${nonce}`).digest("base64url").slice(0, 32);
}

export function refundBankToken(secret: string, id: number, nonce: string): string {
  if (!secret) throw new RefundBankRejection("refund_link_secret_missing", 500);
  return `${id}.${mac(secret, id, nonce)}`;
}

function parseToken(token: unknown): { id: number; given: string } | null {
  if (typeof token !== "string" || token.length > 80) return null;
  const m = /^(\d{1,10})\.([A-Za-z0-9_-]{32})$/.exec(token.trim());
  return m ? { id: Number(m[1]), given: m[2] } : null;
}

type RequestRow = {
  id: number;
  booking_request_id: number;
  nonce: string;
  status: string;
  expires_at: string;
  iban_last4: string | null;
};

// The row behind a link, or null when the link is not ours (wrong signature, unknown id).
async function rowOfToken(db: Knexish, secret: string, token: unknown, lock: boolean): Promise<RequestRow | null> {
  const parsed = parseToken(token);
  if (!parsed || !secret) return null;
  const row = rowsOf(
    await db.raw(
      `SELECT id, booking_request_id, nonce, status, to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS expires_at,
              iban_last4
       FROM public.refund_bank_requests WHERE id = ? ${lock ? "FOR UPDATE" : ""}`,
      [parsed.id]
    )
  )[0];
  if (!row) return null;
  const expected = Buffer.from(mac(secret, Number(row.id), String(row.nonce)));
  const given = Buffer.from(parsed.given);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return row as RequestRow;
}

type LinkState = "open" | "expired" | "submitted" | "paid" | "cancelled";

function linkState(row: RequestRow, now: Date): LinkState {
  if (row.status === "requested") return new Date(row.expires_at).getTime() > now.getTime() ? "open" : "expired";
  return row.status as LinkState;
}

async function queueMessage(trx: Knexish, bookingRequestId: number, kind: string, now: Date, replace = false): Promise<void> {
  // A message kind is sent once per booking; a new link needs a new message row (the e-mail service
  // ignores a second send with the same message id).
  if (replace) await trx.raw(`DELETE FROM public.booking_trip_messages WHERE booking_request_id = ? AND kind = ?`, [bookingRequestId, kind]);
  await trx.raw(
    `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
     VALUES (?, ?, ?::timestamptz)
     ON CONFLICT (booking_request_id, kind) DO NOTHING`,
    [bookingRequestId, kind, now.toISOString()]
  );
}

async function lockBooking(trx: Knexish, bookingRequestId: number) {
  const booking = rowsOf(
    await trx.raw(
      `SELECT id, status, email, coalesce(external_refund_status, 'none') AS refund
       FROM public.booking_requests WHERE id = ? FOR UPDATE`,
      [bookingRequestId]
    )
  )[0];
  if (!booking) throw new RefundBankRejection("booking_request_not_found", 404);
  return booking;
}

// ---- Admin: ask, show, done ----

export type RefundBankSummary = {
  status: "requested" | "expired" | "submitted" | "paid" | "cancelled";
  createdAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  ibanLast4: string | null;
  revealedCount: number;
  dataErased: boolean;
};

const iso = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

// The latest link of a booking, for the admin card. Never the account itself.
export async function refundBankSummary(db: Knexish, bookingRequestId: number, now: Date): Promise<RefundBankSummary | null> {
  const r = rowsOf(
    await db.raw(
      `SELECT status, ${iso("created_at")} AS created_at, ${iso("expires_at")} AS expires_at, ${iso("submitted_at")} AS submitted_at,
              ${iso("paid_at")} AS paid_at, iban_last4, revealed_count, (iban_enc IS NULL) AS erased
       FROM public.refund_bank_requests WHERE booking_request_id = ? ORDER BY id DESC LIMIT 1`,
      [bookingRequestId]
    )
  )[0];
  if (!r) return null;
  const expired = r.status === "requested" && new Date(r.expires_at).getTime() <= now.getTime();
  return {
    status: expired ? "expired" : r.status,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    submittedAt: r.submitted_at,
    paidAt: r.paid_at,
    ibanLast4: r.iban_last4,
    revealedCount: Number(r.revealed_count) || 0,
    dataErased: r.status !== "requested" && Boolean(r.erased),
  };
}

export async function requestRefundBank(
  trx: Knexish,
  bookingRequestId: number,
  opts: { now: Date; key: Buffer | null; reason: string }
): Promise<{ expiresAt: string }> {
  if (!opts.key) throw new RefundBankRejection("refund_bank_key_missing", 503);
  const booking = await lockBooking(trx, bookingRequestId);
  if (booking.refund !== "required") throw new RefundBankRejection("refund_not_required", 409);
  if (!String(booking.email || "").trim()) throw new RefundBankRejection("guest_email_missing", 409);
  // One open link per booking: a new one replaces the old one and erases anything given through it.
  await trx.raw(
    `UPDATE public.refund_bank_requests
     SET status = 'cancelled', cancelled_at = ?::timestamptz, holder_enc = NULL, iban_enc = NULL,
         purged_at = CASE WHEN iban_enc IS NOT NULL THEN ?::timestamptz ELSE purged_at END
     WHERE booking_request_id = ? AND status IN ('requested', 'submitted')`,
    [opts.now.toISOString(), opts.now.toISOString(), bookingRequestId]
  );
  const expiresAt = new Date(opts.now.getTime() + REFUND_BANK_LINK_DAYS * DAY);
  const row = rowsOf(
    await trx.raw(
      `INSERT INTO public.refund_bank_requests (booking_request_id, nonce, status, created_at, expires_at)
       VALUES (?, ?, 'requested', ?::timestamptz, ?::timestamptz) RETURNING id`,
      [bookingRequestId, crypto.randomBytes(18).toString("base64url"), opts.now.toISOString(), expiresAt.toISOString()]
    )
  )[0];
  await recordRequestEvent(trx, {
    bookingRequestId,
    fromStatus: booking.status,
    toStatus: booking.status,
    actor: "admin",
    reason: "admin_requested_refund_bank",
    details: { admin_reason: opts.reason, request_id: Number(row.id), expires_at: expiresAt.toISOString() },
  });
  await queueMessage(trx, bookingRequestId, "guest_refund_bank_request", opts.now, true);
  return { expiresAt: expiresAt.toISOString() };
}

// The admin shows the account to make the transfer. Every showing is journaled (without the account).
export async function revealRefundBank(
  trx: Knexish,
  bookingRequestId: number,
  opts: { key: Buffer | null }
): Promise<{ holder: string; iban: string }> {
  if (!opts.key) throw new RefundBankRejection("refund_bank_key_missing", 503);
  const booking = await lockBooking(trx, bookingRequestId);
  const row = rowsOf(
    await trx.raw(
      `SELECT id, holder_enc, iban_enc FROM public.refund_bank_requests
       WHERE booking_request_id = ? AND status = 'submitted' ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [bookingRequestId]
    )
  )[0];
  if (!row || !row.iban_enc) throw new RefundBankRejection("refund_bank_not_submitted", 409);
  const holder = decryptText(opts.key, row.holder_enc);
  const iban = decryptText(opts.key, row.iban_enc);
  await trx.raw(`UPDATE public.refund_bank_requests SET revealed_count = revealed_count + 1 WHERE id = ?`, [row.id]);
  await recordRequestEvent(trx, {
    bookingRequestId,
    fromStatus: booking.status,
    toStatus: booking.status,
    actor: "admin",
    reason: "admin_revealed_refund_bank",
    details: { request_id: Number(row.id) },
  });
  return { holder, iban: formatIban(iban) };
}

// "Transfer done": the refund is completed, the guest is told, the account is erased in 30 days.
export async function markRefundBankPaid(
  trx: Knexish,
  bookingRequestId: number,
  opts: { now: Date; reason: string }
): Promise<{ paidAt: string }> {
  const booking = await lockBooking(trx, bookingRequestId);
  const row = rowsOf(
    await trx.raw(
      `SELECT id, iban_last4 FROM public.refund_bank_requests
       WHERE booking_request_id = ? AND status = 'submitted' ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [bookingRequestId]
    )
  )[0];
  if (!row) throw new RefundBankRejection("refund_bank_not_submitted", 409);
  const nowIso = opts.now.toISOString();
  await trx.raw(
    `UPDATE public.refund_bank_requests
     SET status = 'paid', paid_at = ?::timestamptz, purge_after = ?::timestamptz
     WHERE id = ?`,
    [nowIso, new Date(opts.now.getTime() + REFUND_BANK_KEEP_DAYS * DAY).toISOString(), row.id]
  );
  await trx.raw(
    `UPDATE public.booking_requests
     SET external_refund_status = 'completed', external_refund_completed_at = coalesce(external_refund_completed_at, now())
     WHERE id = ?`,
    [bookingRequestId]
  );
  await recordRequestEvent(trx, {
    bookingRequestId,
    fromStatus: booking.status,
    toStatus: booking.status,
    actor: "admin",
    reason: "admin_refund_bank_paid",
    details: { admin_reason: opts.reason, request_id: Number(row.id), iban_last4: row.iban_last4 },
  });
  await queueMessage(trx, bookingRequestId, "guest_refund_bank_paid", opts.now);
  return { paidAt: nowIso };
}

// ---- Guest: the form behind the link ----

export type RefundBankView = {
  state: LinkState;
  reference: string | null;
  fee: number | null;
  currency: string;
  expiresAt: string | null;
  ibanLast4: string | null;
};

export async function viewRefundBank(db: Knexish, secret: string, token: unknown, now: Date): Promise<RefundBankView> {
  const row = await rowOfToken(db, secret, token, false);
  if (!row) throw new RefundBankRejection("refund_link_invalid", 404);
  const b = rowsOf(
    await db.raw(`SELECT public_token, marketplace_fee_amount, currency FROM public.booking_requests WHERE id = ?`, [row.booking_request_id])
  )[0];
  // Same rule as bookingReferenceFromToken (not imported: that module imports this one).
  const hex = String(b?.public_token || "").replace(/[^0-9a-f]/gi, "").slice(0, 8).toUpperCase();
  const state = linkState(row, now);
  return {
    state,
    reference: hex.length === 8 ? `SH-${hex}` : null,
    fee: b?.marketplace_fee_amount == null ? null : Number(b.marketplace_fee_amount),
    currency: String(b?.currency || "EUR").toUpperCase(),
    expiresAt: state === "open" ? row.expires_at : null,
    ibanLast4: state === "submitted" || state === "paid" ? row.iban_last4 : null,
  };
}

export async function submitRefundBank(
  trx: Knexish,
  secret: string,
  token: unknown,
  body: unknown,
  opts: { now: Date; key: Buffer | null }
): Promise<{ ibanLast4: string; bookingRequestId: number }> {
  if (!opts.key) throw new RefundBankRejection("refund_bank_key_missing", 503);
  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const row = await rowOfToken(trx, secret, token, true);
  if (!row) throw new RefundBankRejection("refund_link_invalid", 404);
  const state = linkState(row, opts.now);
  if (state === "expired") throw new RefundBankRejection("refund_link_expired", 410);
  if (state !== "open") throw new RefundBankRejection("refund_link_used", 409);
  const holder = cleanHolder(input.holder);
  if (!holder) throw new RefundBankRejection("invalid_holder", 400);
  const iban = normalizeIban(input.iban);
  if (!iban) throw new RefundBankRejection("invalid_iban", 400);
  const last4 = iban.slice(-4);
  await trx.raw(
    `UPDATE public.refund_bank_requests
     SET status = 'submitted', submitted_at = ?::timestamptz, holder_enc = ?, iban_enc = ?, iban_last4 = ?, iban_country = ?
     WHERE id = ? AND status = 'requested'`,
    [opts.now.toISOString(), encryptText(opts.key, holder), encryptText(opts.key, iban), last4, iban.slice(0, 2), row.id]
  );
  const booking = rowsOf(await trx.raw(`SELECT status FROM public.booking_requests WHERE id = ?`, [row.booking_request_id]))[0];
  await recordRequestEvent(trx, {
    bookingRequestId: row.booking_request_id,
    fromStatus: booking?.status ?? null,
    toStatus: booking?.status ?? "cancelled",
    actor: "client",
    reason: "guest_submitted_refund_bank",
    details: { request_id: Number(row.id), iban_last4: last4 },
  });
  await queueMessage(trx, row.booking_request_id, "admin_refund_bank_submitted", opts.now, true);
  return { ibanLast4: last4, bookingRequestId: Number(row.booking_request_id) };
}

// ---- E-mails: what the trip messages module needs to build them ----

export type RefundBankMessageData = { token: string | null; expiresAt: Date | null; ibanLast4: string | null; state: LinkState | null };

export async function refundBankMessageData(db: Knexish, secret: string, bookingRequestId: number, now: Date): Promise<RefundBankMessageData> {
  const row = rowsOf(
    await db.raw(
      `SELECT id, booking_request_id, nonce, status, ${iso("expires_at")} AS expires_at, iban_last4
       FROM public.refund_bank_requests WHERE booking_request_id = ? ORDER BY id DESC LIMIT 1`,
      [bookingRequestId]
    )
  )[0] as RequestRow | undefined;
  if (!row) return { token: null, expiresAt: null, ibanLast4: null, state: null };
  const state = linkState(row, now);
  return {
    token: state === "open" && secret ? refundBankToken(secret, Number(row.id), String(row.nonce)) : null,
    expiresAt: new Date(row.expires_at),
    ibanLast4: row.iban_last4,
    state,
  };
}

// ---- Erasing ----

// 30 days after "transfer done" the account is erased. Also an account given for a refund that was then
// completed some other way (e.g. through Dodo after all) is erased 30 days after it was given.
export async function purgeRefundBankData(db: Knexish, now: Date): Promise<number> {
  const res = await db.raw(
    `UPDATE public.refund_bank_requests r
     SET holder_enc = NULL, iban_enc = NULL, purged_at = ?::timestamptz
     WHERE r.iban_enc IS NOT NULL
       AND (
         (r.status = 'paid' AND r.purge_after <= ?::timestamptz)
         OR (r.status = 'submitted' AND r.submitted_at <= ?::timestamptz - interval '${REFUND_BANK_KEEP_DAYS} days'
             AND EXISTS (SELECT 1 FROM public.booking_requests br
                         WHERE br.id = r.booking_request_id AND br.external_refund_status = 'completed'))
       )`,
    [now.toISOString(), now.toISOString(), now.toISOString()]
  );
  return Number(res?.rowCount ?? 0);
}
