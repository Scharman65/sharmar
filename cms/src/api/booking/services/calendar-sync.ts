// Calendar sync (26.12.2026): iCal links of a boat's other calendars are read on a schedule and their busy time
// is stored as closed time (boat_blackouts, closed_by = 'calendar'). Availability and holds already treat every
// closed-time row as busy, under the same per-boat lock as guest holds.
//
// Safety: only https links (webcal is read as https), default port, no user:password; every address the host
// name resolves to must be public, checked inside the connection's own lookup so the checked address is the
// one connected to; at most 3 redirects, each checked again; 10 s and 2 MB limits. The link itself is a secret
// of the owner's other account: it is never logged and shown only as its host.

import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import https from "node:https";
import { isIP } from "node:net";

import { logicalBoatByDocument } from "../../admin-dashboard/services/admin-closed-time";
import { enqueue } from "../../booking-request/services/trip-confirmation";
import { exportTokenFor } from "./calendar-export";
import { parseIcs, type ParseWarning } from "./ical-parse";

type Knexish = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<any>;
  transaction?: <T>(fn: (trx: Knexish) => Promise<T>) => Promise<T>;
};

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

export const MAX_FEEDS_PER_BOAT = 5;
export const SYNC_INTERVAL_MINUTES = 15;
const MAX_URL_LENGTH = 2048;

export type FeedErrorCode =
  | "feed_url_invalid"
  | "feed_url_not_https"
  | "feed_address_not_allowed"
  | "feed_host_not_found"
  | "feed_timeout"
  | "feed_too_large"
  | "feed_forbidden"
  | "feed_not_found"
  | "feed_http_error"
  | "feed_too_many_redirects"
  | "feed_unreachable"
  | "not_a_calendar"
  | "boat_not_found";

// ---- Link checks ----

export function normalizeFeedUrl(raw: unknown): { ok: true; url: string } | { ok: false; code: FeedErrorCode } {
  let text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > MAX_URL_LENGTH || /\s/.test(text)) return { ok: false, code: "feed_url_invalid" };
  text = text.replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, code: "feed_url_invalid" };
  }
  if (url.protocol !== "https:") return { ok: false, code: "feed_url_not_https" };
  if (url.username || url.password || url.port) return { ok: false, code: "feed_url_invalid" };
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || /\.(localhost|local|internal|lan|home|corp)$/.test(host)) {
    return { ok: false, code: "feed_address_not_allowed" };
  }
  if (isIP(host) && !isPublicAddress(host)) return { ok: false, code: "feed_address_not_allowed" };
  url.hash = "";
  return { ok: true, url: url.toString() };
}

function ipv4Number(ip: string): number {
  return ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0);
}

const PRIVATE_V4: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];

export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const n = ipv4Number(ip);
    return !PRIVATE_V4.some(([base, bits]) => {
      const size = 2 ** (32 - bits);
      const start = ipv4Number(base);
      return n >= start && n < start + size;
    });
  }
  if (kind === 6) {
    const lower = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPublicAddress(mapped[1]);
    if (lower === "::" || lower === "::1") return false;
    const firstGroup = parseInt(lower.split(":")[0] || "0", 16);
    if ((firstGroup & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
    if ((firstGroup & 0xffc0) === 0xfe80) return false; // fe80::/10 link local
    if ((firstGroup & 0xff00) === 0xff00) return false; // multicast
    if (lower.startsWith("2001:db8") || lower.startsWith("64:ff9b:") || lower.startsWith("100::")) return false;
    return true;
  }
  return false;
}

type LookupAddress = { address: string; family: number };
type LookupFn = (
  host: string,
  options: { all: true },
  cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void
) => void;

/** A lookup for https.request that refuses a host name if any of its addresses is not public. */
export function guardedLookup(resolve: LookupFn = dnsLookup as unknown as LookupFn) {
  return (host: string, options: any, cb: (...args: any[]) => void) => {
    resolve(host, { all: true }, (err, addresses) => {
      if (err) return cb(err);
      const list = Array.isArray(addresses) ? addresses : [];
      if (!list.length) return cb(Object.assign(new Error("no address"), { code: "ENOTFOUND" }));
      if (list.some((a) => !isPublicAddress(a.address))) {
        return cb(Object.assign(new Error("address not allowed"), { code: "SHARMAR_ADDRESS_NOT_ALLOWED" }));
      }
      if (options && options.all) return cb(null, list);
      const pick = list.find((a) => !options?.family || a.family === options.family) ?? list[0];
      return cb(null, pick.address, pick.family);
    });
  };
}

// ---- Reading a link ----

export type FetchResult = { ok: true; text: string } | { ok: false; code: FeedErrorCode };
export type FetchText = (url: string, opts?: { timeoutMs?: number }) => Promise<FetchResult>;

function getOnce(url: string, timeoutMs: number, maxBytes: number, lookup: ReturnType<typeof guardedLookup>) {
  return new Promise<{ status: number; location?: string; text?: string; error?: FeedErrorCode }>((resolve) => {
    let settled = false;
    const done = (value: { status: number; location?: string; text?: string; error?: FeedErrorCode }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const req = https.request(
      url,
      {
        method: "GET",
        lookup: lookup as any,
        headers: { Accept: "text/calendar, text/plain;q=0.8, */*;q=0.1", "User-Agent": "SharmarCalendarSync/1.0 (+https://sharmar.me)" },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return done({ status, location: typeof res.headers.location === "string" ? res.headers.location : undefined });
        }
        if (status !== 200) {
          res.resume();
          return done({ status });
        }
        const declared = Number(res.headers["content-length"] || 0);
        if (declared > maxBytes) {
          res.destroy();
          return done({ status, error: "feed_too_large" });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy();
            done({ status, error: "feed_too_large" });
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => done({ status, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", () => done({ status, error: "feed_unreachable" }));
      }
    );
    const timer = setTimeout(() => {
      req.destroy();
      done({ status: 0, error: "feed_timeout" });
    }, timeoutMs);
    req.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "SHARMAR_ADDRESS_NOT_ALLOWED") return done({ status: 0, error: "feed_address_not_allowed" });
      if (err.code === "ENOTFOUND" || err.code === "EAI_AGAIN") return done({ status: 0, error: "feed_host_not_found" });
      return done({ status: 0, error: "feed_unreachable" });
    });
    req.end();
  });
}

export function httpsFetchText(options: { maxBytes?: number; resolve?: LookupFn } = {}): FetchText {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const lookup = guardedLookup(options.resolve);
  return async (rawUrl, opts) => {
    const timeoutMs = opts?.timeoutMs ?? 10_000;
    let checked = normalizeFeedUrl(rawUrl);
    for (let hop = 0; hop <= 3; hop++) {
      if ("code" in checked) return { ok: false, code: checked.code };
      const res = await getOnce(checked.url, timeoutMs, maxBytes, lookup);
      if (res.error) return { ok: false, code: res.error };
      if (res.status >= 300 && res.status < 400) {
        if (!res.location) return { ok: false, code: "feed_http_error" };
        let next: string;
        try {
          next = new URL(res.location, checked.url).toString();
        } catch {
          return { ok: false, code: "feed_http_error" };
        }
        checked = normalizeFeedUrl(next);
        continue;
      }
      if (res.status === 200) return { ok: true, text: res.text ?? "" };
      if (res.status === 401 || res.status === 403) return { ok: false, code: "feed_forbidden" };
      if (res.status === 404 || res.status === 410) return { ok: false, code: "feed_not_found" };
      return { ok: false, code: "feed_http_error" };
    }
    return { ok: false, code: "feed_too_many_redirects" };
  };
}

// ---- Links of a boat ----

export function feedUrlHash(url: string): string {
  return createHash("sha256").update(url).digest("hex");
}

/** How a link is shown: its host only (the rest is a secret of the owner's other account). */
export function feedDisplayHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

const FEED_COLUMNS = `id, boat_document_id, url, label, created_by,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
  to_char(last_attempt_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_attempt_at,
  to_char(last_synced_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_synced_at,
  last_status, last_error_code, events_count, warning_codes`;

export type PublicFeed = {
  id: number;
  host: string;
  label: string;
  created_by: string;
  created_at: string;
  last_attempt_at: string | null;
  last_synced_at: string | null;
  last_status: "new" | "ok" | "error";
  last_error_code: string | null;
  events_count: number;
  warning_codes: string[];
  open_conflicts: number;
};

function publicFeed(row: any, openConflicts = 0): PublicFeed {
  return {
    id: Number(row.id),
    host: feedDisplayHost(String(row.url)),
    label: String(row.label || ""),
    created_by: String(row.created_by),
    created_at: String(row.created_at),
    last_attempt_at: row.last_attempt_at ?? null,
    last_synced_at: row.last_synced_at ?? null,
    last_status: row.last_status,
    last_error_code: row.last_error_code ?? null,
    events_count: Number(row.events_count || 0),
    warning_codes: Array.isArray(row.warning_codes) ? row.warning_codes.map(String) : [],
    open_conflicts: openConflicts,
  };
}

export async function listBoatFeeds(db: Knexish, documentId: string): Promise<PublicFeed[]> {
  const rows = rowsOf(
    await db.raw(
      `SELECT ${FEED_COLUMNS},
              (SELECT count(*)::int FROM public.boat_calendar_conflicts c WHERE c.feed_id = f.id AND c.resolved_at IS NULL) AS open_conflicts
       FROM public.boat_calendar_feeds f WHERE boat_document_id = ? ORDER BY id`,
      [documentId]
    )
  );
  return rows.map((row) => publicFeed(row, Number(row.open_conflicts || 0)));
}

export type AddFeedResult =
  | { ok: true; feed: PublicFeed }
  | { ok: false; code: FeedErrorCode | "feed_already_added" | "feed_limit_reached" };

export async function addBoatFeed(
  db: Knexish,
  input: { documentId: string; url: unknown; label?: unknown; createdBy: "owner" | "admin" }
): Promise<AddFeedResult> {
  const checked = normalizeFeedUrl(input.url);
  if ("code" in checked) return { ok: false, code: checked.code };
  const boat = await logicalBoatByDocument(db, input.documentId);
  if (!boat) return { ok: false, code: "boat_not_found" };
  const label = typeof input.label === "string" ? input.label.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const count = Number(
    rowsOf(await db.raw(`SELECT count(*)::int AS n FROM public.boat_calendar_feeds WHERE boat_document_id = ?`, [input.documentId]))[0]?.n || 0
  );
  if (count >= MAX_FEEDS_PER_BOAT) return { ok: false, code: "feed_limit_reached" };
  const inserted = rowsOf(
    await db.raw(
      `INSERT INTO public.boat_calendar_feeds (boat_document_id, url, url_sha256, label, created_by)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (boat_document_id, url_sha256) DO NOTHING
       RETURNING ${FEED_COLUMNS}`,
      [input.documentId, checked.url, feedUrlHash(checked.url), label, input.createdBy]
    )
  )[0];
  if (!inserted) return { ok: false, code: "feed_already_added" };
  return { ok: true, feed: publicFeed(inserted) };
}

/** Removing a link also removes the closed time it brought (ON DELETE CASCADE). */
export async function removeBoatFeed(db: Knexish, documentId: string, feedId: number): Promise<boolean> {
  const rows = rowsOf(
    await db.raw(`DELETE FROM public.boat_calendar_feeds WHERE id = ? AND boat_document_id = ? RETURNING id`, [feedId, documentId])
  );
  return rows.length > 0;
}

// ---- Sync ----

export type SyncOutcome =
  | { ok: true; feedId: number; events: number; warnings: ParseWarning[]; newConflicts: NewConflict[] }
  | { ok: false; feedId: number; code: FeedErrorCode };

export type NewConflict = { bookingId: number; reference_token: string | null; start_utc: string; end_utc: string };

async function markFailed(db: Knexish, feedId: number, code: FeedErrorCode, now: Date) {
  await db.raw(
    `UPDATE public.boat_calendar_feeds SET last_attempt_at = ?, last_status = 'error', last_error_code = ? WHERE id = ?`,
    [now.toISOString(), code, feedId]
  );
}

/**
 * Reads one link and replaces the closed time it brought. A link that cannot be read keeps its previous closed
 * time (an outside booking that is still there must not become free because the other site was down).
 */
export async function syncFeed(
  db: Knexish,
  feedId: number,
  deps: { fetchText: FetchText; now: Date; timeoutMs?: number }
): Promise<SyncOutcome | null> {
  const feed = rowsOf(await db.raw(`SELECT id, boat_document_id, url FROM public.boat_calendar_feeds WHERE id = ?`, [feedId]))[0];
  if (!feed) return null;
  const now = deps.now;
  const boat = await logicalBoatByDocument(db, String(feed.boat_document_id));
  if (!boat) {
    await markFailed(db, feedId, "boat_not_found", now);
    return { ok: false, feedId, code: "boat_not_found" };
  }
  const zone =
    String(rowsOf(await db.raw(`SELECT timezone FROM public.boats WHERE id = ?`, [boat.requestedBoatId]))[0]?.timezone || "") ||
    "Europe/Podgorica";

  const fetched = await deps.fetchText(String(feed.url), { timeoutMs: deps.timeoutMs });
  if ("code" in fetched) {
    await markFailed(db, feedId, fetched.code, now);
    return { ok: false, feedId, code: fetched.code };
  }
  const parsed = parseIcs(fetched.text, { now, zone });
  if (parsed.warnings.includes("not_a_calendar")) {
    await markFailed(db, feedId, "not_a_calendar", now);
    return { ok: false, feedId, code: "not_a_calendar" };
  }

  const run = async (trx: Knexish) => {
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`sharmar:boat-slot:${boat.documentId}`]);
    // The feed may have been removed while the link was read.
    const still = rowsOf(await trx.raw(`SELECT id FROM public.boat_calendar_feeds WHERE id = ? FOR UPDATE`, [feedId]))[0];
    if (!still) return null;
    await trx.raw(`DELETE FROM public.boat_blackouts WHERE source_feed_id = ?`, [feedId]);
    if (parsed.events.length) {
      await trx.raw(
        `INSERT INTO public.boat_blackouts (boat_id, start_utc, end_utc, reason, closed_by, created_at, source_feed_id, external_uid)
         SELECT ?, t.s AT TIME ZONE 'UTC', t.e AT TIME ZONE 'UTC', 'calendar', 'calendar', now(), ?, t.u
         FROM unnest(?::timestamptz[], ?::timestamptz[], ?::text[]) AS t(s, e, u)`,
        [
          boat.requestedBoatId,
          feedId,
          parsed.events.map((e) => e.start.toISOString()),
          parsed.events.map((e) => e.end.toISOString()),
          parsed.events.map((e) => e.uid),
        ]
      );
    }
    // Outside busy time on a live Sharmar booking: the booking stays; it is recorded once and reported.
    const current = rowsOf(
      await trx.raw(
        `SELECT DISTINCT bk.id AS booking_id, bb.external_uid,
                (bb.start_utc AT TIME ZONE 'UTC') AS start_utc, (bb.end_utc AT TIME ZONE 'UTC') AS end_utc
         FROM public.boat_blackouts bb
         JOIN public.bookings bk ON bk.boat_id = ANY(?::int[])
          AND bk.status IN ('hold', 'deposit_paid', 'paid_pending_owner', 'confirmed')
          AND NOT (bk.status = 'hold' AND bk.expires_at IS NOT NULL AND bk.expires_at <= ?::timestamptz)
          AND bk.slot_start_utc < (bb.end_utc AT TIME ZONE 'UTC')
          AND bk.slot_end_utc > (bb.start_utc AT TIME ZONE 'UTC')
         WHERE bb.source_feed_id = ?`,
        [boat.boatIds, now.toISOString(), feedId]
      )
    );
    const added = rowsOf(
      await trx.raw(
        `INSERT INTO public.boat_calendar_conflicts (feed_id, booking_id, external_uid, start_utc, end_utc)
         SELECT ?, t.b, t.u, t.s, t.e FROM unnest(?::int[], ?::text[], ?::timestamptz[], ?::timestamptz[]) AS t(b, u, s, e)
         ON CONFLICT (feed_id, booking_id, external_uid) DO UPDATE SET resolved_at = NULL
           WHERE public.boat_calendar_conflicts.resolved_at IS NOT NULL
         RETURNING booking_id,
           to_char(start_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_utc,
           to_char(end_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_utc`,
        [
          feedId,
          current.map((c) => Number(c.booking_id)),
          current.map((c) => String(c.external_uid)),
          current.map((c) => new Date(c.start_utc).toISOString()),
          current.map((c) => new Date(c.end_utc).toISOString()),
        ]
      )
    );
    await trx.raw(
      `UPDATE public.boat_calendar_conflicts SET resolved_at = now()
       WHERE feed_id = ? AND resolved_at IS NULL
         AND NOT ((booking_id, external_uid) IN (SELECT * FROM unnest(?::int[], ?::text[])))`,
      [feedId, current.map((c) => Number(c.booking_id)), current.map((c) => String(c.external_uid))]
    );
    await trx.raw(
      `UPDATE public.boat_calendar_feeds
       SET last_attempt_at = ?, last_synced_at = ?, last_status = 'ok', last_error_code = NULL,
           events_count = ?, warning_codes = ?::text[]
       WHERE id = ?`,
      [now.toISOString(), now.toISOString(), parsed.events.length, parsed.warnings, feedId]
    );
    const tokens = new Map<number, string | null>();
    if (added.length) {
      for (const row of rowsOf(
        await trx.raw(
          `SELECT bk.id, bk.status, bk.booking_request_id, br.public_token FROM public.bookings bk
           LEFT JOIN public.booking_requests br ON br.id = bk.booking_request_id
           WHERE bk.id = ANY(?::int[])`,
          [added.map((a) => Number(a.booking_id))]
        )
      )) {
        tokens.set(Number(row.id), row.public_token ?? null);
        // Paid or confirmed bookings: the owner and the admin get an e-mail (once per request). An unpaid
        // request cannot be approved or paid over closed time, so it needs no e-mail.
        if (row.booking_request_id && ["deposit_paid", "paid_pending_owner", "confirmed"].includes(String(row.status))) {
          await enqueue(trx, Number(row.booking_request_id), ["owner_calendar_conflict", "admin_calendar_conflict"], now);
        }
      }
    }
    return added.map((a) => ({
      bookingId: Number(a.booking_id),
      reference_token: tokens.get(Number(a.booking_id)) ?? null,
      start_utc: String(a.start_utc),
      end_utc: String(a.end_utc),
    }));
  };

  const newConflicts = db.transaction ? await db.transaction(run) : await run(db);
  if (newConflicts === null) return null;
  return { ok: true, feedId, events: parsed.events.length, warnings: parsed.warnings, newConflicts };
}

/** Links whose last attempt is older than the sync interval, oldest first. */
export async function runCalendarSyncCycle(
  db: Knexish,
  deps: { fetchText: FetchText; now: Date; limit?: number }
): Promise<{ synced: number; failed: number; events: number; newConflicts: Array<NewConflict & { feedId: number }> }> {
  const due = rowsOf(
    await db.raw(
      `SELECT id FROM public.boat_calendar_feeds
       WHERE last_attempt_at IS NULL OR last_attempt_at < (?::timestamptz - make_interval(mins => ?))
       ORDER BY last_attempt_at NULLS FIRST, id
       LIMIT ?`,
      [deps.now.toISOString(), SYNC_INTERVAL_MINUTES - 1, deps.limit ?? 30]
    )
  );
  const result = { synced: 0, failed: 0, events: 0, newConflicts: [] as Array<NewConflict & { feedId: number }> };
  for (const row of due) {
    const outcome = await syncFeed(db, Number(row.id), deps);
    if (!outcome) continue;
    if (outcome.ok) {
      result.synced++;
      result.events += outcome.events;
      for (const c of outcome.newConflicts) result.newConflicts.push({ ...c, feedId: outcome.feedId });
    } else result.failed++;
  }
  return result;
}

/**
 * Before the owner confirms or the guest pays: links of the boat not read in the last maxAgeMinutes are read
 * now (short timeout). Failures do not stop the step (decision of 26.12.2026); the caller warns the owner.
 */
export async function refreshBoatFeedsIfStale(
  db: Knexish,
  documentId: string,
  deps: { fetchText: FetchText; now: Date; maxAgeMinutes?: number; timeoutMs?: number }
): Promise<{ refreshed: number; failed: number; newConflicts: NewConflict[] }> {
  const stale = rowsOf(
    await db.raw(
      `SELECT id FROM public.boat_calendar_feeds
       WHERE boat_document_id = ?
         AND (last_synced_at IS NULL OR last_synced_at < (?::timestamptz - make_interval(mins => ?)))
       ORDER BY id`,
      [documentId, deps.now.toISOString(), deps.maxAgeMinutes ?? 5]
    )
  );
  const result = { refreshed: 0, failed: 0, newConflicts: [] as NewConflict[] };
  for (const row of stale) {
    const outcome = await syncFeed(db, Number(row.id), { ...deps, timeoutMs: deps.timeoutMs ?? 5_000 });
    if (!outcome) continue;
    if (outcome.ok) {
      result.refreshed++;
      result.newConflicts.push(...outcome.newConflicts);
    } else result.failed++;
  }
  return result;
}

export function calendarSyncEnabled(env: NodeJS.ProcessEnv): boolean {
  return String(env.CALENDAR_SYNC_ENABLED || "").trim().toLowerCase() === "true";
}

// ---- Before the owner approves and before the guest pays (26.12.2026) ----

let sharedFetch: FetchText | null = null;
export function sharedFetchText(): FetchText {
  if (!sharedFetch) sharedFetch = httpsFetchText();
  return sharedFetch;
}

export async function boatDocumentForRequest(
  db: Knexish,
  ref: { publicToken?: string; bookingRequestId?: number }
): Promise<string | null> {
  const where = ref.publicToken ? "br.public_token = ?" : "br.id = ?";
  const value = ref.publicToken ?? ref.bookingRequestId;
  if (value === undefined || value === null || value === "") return null;
  const row = rowsOf(
    await db.raw(
      `SELECT b.document_id FROM public.booking_requests br
       JOIN public.bookings bk ON bk.booking_request_id = br.id
       JOIN public.boats b ON b.id = bk.boat_id
       WHERE ${where}
       ORDER BY bk.id DESC LIMIT 1`,
      [value]
    )
  )[0];
  return row?.document_id ? String(row.document_id) : null;
}

/**
 * Reads the boat's stale links (5 min) before a decision. Never throws: a link that cannot be read does not
 * stop the step; the answer then carries calendar_not_refreshed so the owner is warned (decision 26.12.2026).
 */
export async function refreshBeforeDecision(
  db: Knexish,
  documentId: string | null,
  deps: { now: Date; fetchText?: FetchText; env?: NodeJS.ProcessEnv }
): Promise<{ warning: "calendar_not_refreshed" | null }> {
  if (!documentId || !calendarSyncEnabled(deps.env ?? process.env)) return { warning: null };
  try {
    const result = await refreshBoatFeedsIfStale(db, documentId, {
      fetchText: deps.fetchText ?? sharedFetchText(),
      now: deps.now,
    });
    return { warning: result.failed ? "calendar_not_refreshed" : null };
  } catch {
    return { warning: "calendar_not_refreshed" };
  }
}

/** Busy time from a synced calendar over a slot of the boat (other closed time cannot overlap a live hold). */
export async function calendarBusyOver(db: Knexish, boatId: number, start: Date, end: Date): Promise<boolean> {
  return (
    rowsOf(
      await db.raw(
        `SELECT 1 FROM public.boat_blackouts bb
         JOIN public.boats xb ON xb.id = bb.boat_id
         JOIN public.boats sb ON sb.id = ?
         WHERE xb.document_id = sb.document_id AND bb.closed_by = 'calendar'
           AND bb.start_utc < (?::timestamptz AT TIME ZONE 'UTC') AND bb.end_utc > (?::timestamptz AT TIME ZONE 'UTC')
         LIMIT 1`,
        [boatId, end.toISOString(), start.toISOString()]
      )
    ).length > 0
  );
}

// ---- Settings screen (owner dashboard and admin boat card) ----

export type CalendarSettings = { feeds: PublicFeed[]; export_token: string };

export async function calendarSettings(db: Knexish, documentId: string, actor: "owner" | "admin"): Promise<CalendarSettings | null> {
  const boat = await logicalBoatByDocument(db, documentId);
  if (!boat) return null;
  return { feeds: await listBoatFeeds(db, documentId), export_token: await exportTokenFor(db, documentId, actor) };
}

/** Adds a link and reads it at once, so the owner sees right away whether it works. */
export async function addFeedAndSync(
  db: Knexish,
  input: { documentId: string; url: unknown; label?: unknown; createdBy: "owner" | "admin" },
  deps: { now: Date; fetchText?: FetchText }
): Promise<AddFeedResult> {
  const added = await addBoatFeed(db, input);
  if ("code" in added) return added;
  await syncFeed(db, added.feed.id, { fetchText: deps.fetchText ?? sharedFetchText(), now: deps.now });
  const feed = (await listBoatFeeds(db, input.documentId)).find((f) => f.id === added.feed.id) ?? added.feed;
  return { ok: true, feed };
}

export async function documentIdForBoatId(db: Knexish, boatId: number): Promise<string | null> {
  if (!Number.isInteger(boatId) || boatId <= 0) return null;
  const row = rowsOf(await db.raw(`SELECT document_id FROM public.boats WHERE id = ?`, [boatId]))[0];
  return row?.document_id ? String(row.document_id) : null;
}
