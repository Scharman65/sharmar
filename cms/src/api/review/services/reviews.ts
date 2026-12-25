// Guest reviews (stage E, decisions 23.12.2026).
//
// Who may write: the guest of a trip that took place — the fee was paid (status confirmed or completed) and the
// trip is over. Nobody marks trips "completed" yet, so "over" is read from the slot end, the same rule the site
// uses for "the owner has completed a rental". One review per booking; the link works for 60 days after the trip.
//
// The link carries the booking number and an HMAC of it (APP_KEYS), so nothing has to be stored for it and a
// number alone opens nothing. Shown publicly: rating, text, the guest's first name, month of the trip, the
// owner's answer. Never: surname, e-mail, phone.
//
// Database access only through the passed knex, so everything is tested on PostgreSQL.
import crypto from "crypto";

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const REVIEW_WINDOW_DAYS = 60;
export const INVITE_AFTER_HOURS = 3;

export class ReviewRejection extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

// ---- Link ----

function mac(secret: string, id: number): string {
  return crypto.createHmac("sha256", secret).update(`sharmar-review:v1:${id}`).digest("base64url").slice(0, 32);
}

export function reviewToken(secret: string, bookingRequestId: number): string {
  if (!secret) throw new ReviewRejection("review_link_secret_missing", 500);
  return `${bookingRequestId}.${mac(secret, bookingRequestId)}`;
}

export function reviewIdFromToken(secret: string, token: unknown): number | null {
  if (!secret || typeof token !== "string" || token.length > 80) return null;
  const m = /^(\d{1,10})\.([A-Za-z0-9_-]{32})$/.exec(token.trim());
  if (!m) return null;
  const id = Number(m[1]);
  const expected = Buffer.from(mac(secret, id));
  const given = Buffer.from(m[2]);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? id : null;
}

export function reviewSecret(env: NodeJS.ProcessEnv): string {
  return String(env.APP_KEYS || "").split(",")[0]?.trim() || "";
}

export function reviewLink(siteUrl: string, lang: string, token: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/${lang}/review/${encodeURIComponent(token)}`;
}

// ---- Input ----

export function cleanText(raw: unknown, max: number): string {
  const text = typeof raw === "string" ? raw : "";
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function parseRating(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

export function firstName(fullName: unknown): string | null {
  const name = cleanText(fullName, 80).split(/\s+/)[0] ?? "";
  return name ? name.slice(0, 40) : null;
}

// ---- The trip behind a link ----

type Trip = {
  id: number;
  status: string;
  boatDocumentId: string | null;
  boatSlug: string | null;
  boatTitle: string | null;
  tripStart: Date | null;
  tripEnd: Date | null;
  fullName: string | null;
  locale: string;
  review: ReviewRow | null;
};

export type ReviewRow = {
  id: number;
  rating: number;
  body: string;
  guest_name: string | null;
  created_at: string;
  hidden: boolean;
  owner_reply: string | null;
  owner_replied_at: string | null;
};

const iso = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const REVIEW_COLUMNS = `r.id, r.rating, r.body, r.guest_name, ${iso("r.created_at")} AS created_at, (r.hidden_at IS NOT NULL) AS hidden,
  r.owner_reply, ${iso("r.owner_replied_at")} AS owner_replied_at`;

function reviewOf(r: any): ReviewRow {
  return {
    id: Number(r.id),
    rating: Number(r.rating),
    body: String(r.body ?? ""),
    guest_name: r.guest_name ? String(r.guest_name) : null,
    created_at: String(r.created_at),
    hidden: r.hidden === true,
    owner_reply: r.owner_reply ? String(r.owner_reply) : null,
    owner_replied_at: r.owner_replied_at ? String(r.owner_replied_at) : null,
  };
}

async function loadTrip(db: Knexish, id: number, lang: string): Promise<Trip | null> {
  const locale = lang === "ru" ? "ru" : lang === "me" ? "sr-Latn-ME" : "en";
  const r = rowsOf(
    await db.raw(
      `SELECT br.id, br.status, br.full_name, br.guest_locale,
              ${iso("bk.slot_start_utc")} AS trip_start, ${iso("bk.slot_end_utc")} AS trip_end,
              b.document_id AS boat_document_id, b.slug AS boat_slug,
              COALESCE((
                SELECT x.title FROM public.boats x
                WHERE x.document_id = b.document_id AND x.locale = ? AND nullif(trim(x.title), '') IS NOT NULL
                ORDER BY (x.published_at IS NULL), x.id LIMIT 1
              ), b.title) AS boat_title
       FROM public.booking_requests br
       LEFT JOIN LATERAL (
         SELECT x.boat_id, x.slot_start_utc, x.slot_end_utc FROM public.bookings x
         WHERE x.booking_request_id = br.id ORDER BY x.id DESC LIMIT 1
       ) bk ON true
       LEFT JOIN public.boats b ON b.id = bk.boat_id
       WHERE br.id = ?`,
      [locale, id]
    )
  )[0];
  if (!r) return null;
  const review = rowsOf(await db.raw(`SELECT ${REVIEW_COLUMNS} FROM public.boat_reviews r WHERE r.booking_request_id = ?`, [id]))[0];
  const date = (v: unknown) => (v ? new Date(String(v)) : null);
  return {
    id: Number(r.id),
    status: String(r.status || ""),
    boatDocumentId: r.boat_document_id ? String(r.boat_document_id) : null,
    boatSlug: r.boat_slug ? String(r.boat_slug) : null,
    boatTitle: r.boat_title ? String(r.boat_title).replace(/[\s.]+$/u, "") : null,
    tripStart: date(r.trip_start),
    tripEnd: date(r.trip_end),
    fullName: r.full_name ? String(r.full_name) : null,
    locale: r.guest_locale === "ru" || r.guest_locale === "me" ? String(r.guest_locale) : "en",
    review: review ? reviewOf(review) : null,
  };
}

export type InviteState = "open" | "reviewed" | "too_early" | "too_late" | "not_eligible";

function inviteState(trip: Trip, now: Date): InviteState {
  if (trip.review) return "reviewed";
  if (!["confirmed", "completed"].includes(trip.status) || !trip.boatDocumentId || !trip.tripEnd) return "not_eligible";
  if (trip.tripEnd.getTime() > now.getTime()) return "too_early";
  if (now.getTime() - trip.tripEnd.getTime() > REVIEW_WINDOW_DAYS * DAY) return "too_late";
  return "open";
}

export async function viewInvite(db: Knexish, secret: string, token: unknown, lang: string, now = new Date()) {
  const id = reviewIdFromToken(secret, token);
  if (!id) throw new ReviewRejection("review_link_invalid", 404);
  const trip = await loadTrip(db, id, lang);
  if (!trip) throw new ReviewRejection("review_link_invalid", 404);
  return {
    state: inviteState(trip, now),
    boat_title: trip.boatTitle,
    boat_slug: trip.boatSlug,
    trip_start_utc: trip.tripStart?.toISOString() ?? null,
    trip_end_utc: trip.tripEnd?.toISOString() ?? null,
    guest_name: firstName(trip.fullName),
    review: trip.review ? { rating: trip.review.rating, body: trip.review.body } : null,
  };
}

export async function submitReview(
  db: Knexish,
  secret: string,
  token: unknown,
  input: { rating: unknown; body: unknown },
  now = new Date()
): Promise<ReviewRow> {
  const id = reviewIdFromToken(secret, token);
  if (!id) throw new ReviewRejection("review_link_invalid", 404);
  const rating = parseRating(input.rating);
  if (!rating) throw new ReviewRejection("rating_required", 400);
  const body = cleanText(input.body, 2000);
  const trip = await loadTrip(db, id, "en");
  if (!trip) throw new ReviewRejection("review_link_invalid", 404);
  const state = inviteState(trip, now);
  if (state !== "open") throw new ReviewRejection(state === "reviewed" ? "already_reviewed" : `review_${state}`, 409);
  const inserted = rowsOf(
    await db.raw(
      `INSERT INTO public.boat_reviews (booking_request_id, boat_document_id, rating, body, guest_name, guest_locale, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?::timestamptz)
       ON CONFLICT (booking_request_id) DO NOTHING
       RETURNING ${REVIEW_COLUMNS.replace(/r\./g, "")}`,
      [id, trip.boatDocumentId, rating, body, firstName(trip.fullName), trip.locale, now.toISOString()]
    )
  )[0];
  if (!inserted) throw new ReviewRejection("already_reviewed", 409);
  return reviewOf(inserted);
}

// ---- Public: a boat's reviews and the catalogue's average ----

export type ReviewSummary = { average: number | null; count: number };

export async function reviewSummaries(db: Knexish, documentIds: string[]): Promise<Map<string, ReviewSummary>> {
  const ids = [...new Set(documentIds.filter(Boolean))];
  const out = new Map<string, ReviewSummary>();
  if (!ids.length) return out;
  for (const r of rowsOf(
    await db.raw(
      `SELECT boat_document_id, round(avg(rating)::numeric, 1)::float AS average, count(*)::int AS count
       FROM public.boat_reviews WHERE hidden_at IS NULL AND boat_document_id = ANY(?::text[])
       GROUP BY boat_document_id`,
      [ids]
    )
  )) {
    out.set(String(r.boat_document_id), { average: Number(r.average), count: Number(r.count) });
  }
  return out;
}

export async function boatReviews(db: Knexish, documentId: string, limit = 50) {
  const summary = (await reviewSummaries(db, [documentId])).get(documentId) ?? { average: null, count: 0 };
  const rows = rowsOf(
    await db.raw(
      `SELECT ${REVIEW_COLUMNS},
              ${iso("bk.slot_start_utc")} AS trip_start
       FROM public.boat_reviews r
       LEFT JOIN LATERAL (
         SELECT x.slot_start_utc FROM public.bookings x WHERE x.booking_request_id = r.booking_request_id ORDER BY x.id DESC LIMIT 1
       ) bk ON true
       WHERE r.boat_document_id = ? AND r.hidden_at IS NULL
       ORDER BY r.created_at DESC
       LIMIT ?`,
      [documentId, Math.max(1, Math.min(100, limit))]
    )
  );
  return {
    ...summary,
    reviews: rows.map((r) => {
      const { hidden: _hidden, ...rest } = reviewOf(r);
      void _hidden;
      return { ...rest, trip_month: r.trip_start ? String(r.trip_start).slice(0, 7) : null };
    }),
  };
}

// ---- Owner: his boats' reviews, one answer each ----

export async function ownerReviews(db: Knexish, userId: number) {
  return rowsOf(
    await db.raw(
      `SELECT ${REVIEW_COLUMNS}, r.boat_document_id,
              (SELECT b.title FROM public.boats b WHERE b.document_id = r.boat_document_id ORDER BY (b.published_at IS NULL), b.id LIMIT 1) AS boat_title
       FROM public.boat_reviews r
       WHERE EXISTS (
         SELECT 1 FROM public.boats b WHERE b.document_id = r.boat_document_id AND (b.owner_user_id = ? OR b.created_by_id = ?)
       )
       ORDER BY r.created_at DESC
       LIMIT 200`,
      [userId, userId]
    )
  ).map((r) => ({ ...reviewOf(r), boat_document_id: String(r.boat_document_id), boat_title: r.boat_title ? String(r.boat_title) : null }));
}

export async function ownerReply(db: Knexish, input: { userId: number; reviewId: number; text: unknown; now?: Date }) {
  const text = cleanText(input.text, 1000);
  if (text.length < 2) throw new ReviewRejection("reply_required", 400);
  const owned = rowsOf(
    await db.raw(
      `SELECT r.id, r.owner_reply FROM public.boat_reviews r
       WHERE r.id = ? AND EXISTS (
         SELECT 1 FROM public.boats b WHERE b.document_id = r.boat_document_id AND (b.owner_user_id = ? OR b.created_by_id = ?)
       )`,
      [input.reviewId, input.userId, input.userId]
    )
  )[0];
  if (!owned) throw new ReviewRejection("review_not_found", 404);
  const updated = rowsOf(
    await db.raw(
      `UPDATE public.boat_reviews r SET owner_reply = ?, owner_replied_at = ?::timestamptz
       WHERE r.id = ? AND r.owner_reply IS NULL
       RETURNING ${REVIEW_COLUMNS}`,
      [text, (input.now ?? new Date()).toISOString(), input.reviewId]
    )
  )[0];
  if (!updated) throw new ReviewRejection("already_replied", 409);
  return reviewOf(updated);
}

// ---- Admin: everything, hide and show with a reason ----

export async function adminReviews(db: Knexish, limit = 200) {
  return rowsOf(
    await db.raw(
      `SELECT ${REVIEW_COLUMNS}, r.boat_document_id, r.hidden_reason, r.booking_request_id, br.public_token,
              (SELECT b.title FROM public.boats b WHERE b.document_id = r.boat_document_id ORDER BY (b.published_at IS NULL), b.id LIMIT 1) AS boat_title
       FROM public.boat_reviews r
       JOIN public.booking_requests br ON br.id = r.booking_request_id
       ORDER BY r.created_at DESC
       LIMIT ?`,
      [Math.max(1, Math.min(500, limit))]
    )
  ).map((r) => ({
    ...reviewOf(r),
    boat_document_id: String(r.boat_document_id),
    boat_title: r.boat_title ? String(r.boat_title) : null,
    hidden_reason: r.hidden_reason ? String(r.hidden_reason) : null,
    booking_request_id: Number(r.booking_request_id),
    public_token: r.public_token ? String(r.public_token) : null,
  }));
}

export async function adminSetHidden(db: Knexish, input: { reviewId: number; hidden: boolean; reason: unknown; now?: Date }) {
  const reason = cleanText(input.reason, 300);
  if (input.hidden && reason.length < 3) throw new ReviewRejection("reason_required", 400);
  const row = rowsOf(
    await db.raw(
      input.hidden
        ? `UPDATE public.boat_reviews r SET hidden_at = ?::timestamptz, hidden_reason = ? WHERE r.id = ? AND r.hidden_at IS NULL
           RETURNING ${REVIEW_COLUMNS}, r.boat_document_id`
        : `UPDATE public.boat_reviews r SET hidden_at = NULL, hidden_reason = NULL WHERE r.id = ? AND r.hidden_at IS NOT NULL
           RETURNING ${REVIEW_COLUMNS}, r.boat_document_id`,
      input.hidden ? [(input.now ?? new Date()).toISOString(), reason, input.reviewId] : [input.reviewId]
    )
  )[0];
  if (!row) throw new ReviewRejection(input.hidden ? "already_hidden_or_missing" : "already_shown_or_missing", 409);
  return { ...reviewOf(row), boat_document_id: String(row.boat_document_id), reason };
}

// ---- Invitations: one e-mail per trip, a few hours after it ends ----
// Trips that end after review_invites_since only, within the review window, guests with an e-mail.

export async function enqueueReviewInvites(db: Knexish, now: Date): Promise<number> {
  const res = await db.raw(
    `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
     SELECT br.id, 'guest_review_invite', ?::timestamptz
     FROM public.booking_requests br
     JOIN LATERAL (
       SELECT x.slot_end_utc FROM public.bookings x
       WHERE x.booking_request_id = br.id AND x.status = 'confirmed' ORDER BY x.id DESC LIMIT 1
     ) bk ON true
     WHERE br.status IN ('confirmed', 'completed')
       AND br.email LIKE '%@%'
       AND bk.slot_end_utc <= ?::timestamptz - make_interval(hours => ?)
       AND bk.slot_end_utc > ?::timestamptz - make_interval(days => ?)
       AND bk.slot_end_utc >= (
         SELECT (s.value #>> '{}')::timestamptz FROM public.booking_lifecycle_settings s WHERE s.key = 'review_invites_since'
       )
       AND NOT EXISTS (SELECT 1 FROM public.boat_reviews r WHERE r.booking_request_id = br.id)
     ON CONFLICT (booking_request_id, kind) DO NOTHING`,
    [now.toISOString(), now.toISOString(), INVITE_AFTER_HOURS, now.toISOString(), REVIEW_WINDOW_DAYS]
  );
  return Number(res?.rowCount ?? 0);
}
