// Calendar export (26.12.2026): a secret iCal link per boat that other platforms and the owner's own calendars
// read, so time sold on Sharmar is busy there too.
//
// In the feed: paid and confirmed Sharmar trips (STATUS:CONFIRMED), live requests waiting for the owner or for
// payment (STATUS:TENTATIVE — decision of 26.12.2026), and time closed by the owner or the admin. Trips include
// the turnaround they were booked with on both sides. Time that came from a synced calendar is not sent back.
// No guest name, contact, price or route: only "busy" and the Sharmar reference.

import { randomBytes } from "node:crypto";

import { bookingReferenceFromToken } from "../../booking-request/services/trip-confirmation";

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

export const EXPORT_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DAY_MS = 86_400_000;

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The boat's link token; created on first use. */
export async function exportTokenFor(db: Knexish, documentId: string, createdBy: "owner" | "admin"): Promise<string> {
  const existing = rowsOf(await db.raw(`SELECT token FROM public.boat_calendar_exports WHERE boat_document_id = ?`, [documentId]))[0];
  if (existing) return String(existing.token);
  const inserted = rowsOf(
    await db.raw(
      `INSERT INTO public.boat_calendar_exports (boat_document_id, token, created_by) VALUES (?, ?, ?)
       ON CONFLICT (boat_document_id) DO NOTHING RETURNING token`,
      [documentId, newToken(), createdBy]
    )
  )[0];
  if (inserted) return String(inserted.token);
  return String(rowsOf(await db.raw(`SELECT token FROM public.boat_calendar_exports WHERE boat_document_id = ?`, [documentId]))[0].token);
}

/** A new link; the old one stops working at once (e.g. it was shared by mistake). */
export async function rotateExportToken(db: Knexish, documentId: string, createdBy: "owner" | "admin"): Promise<string> {
  const token = newToken();
  await db.raw(
    `INSERT INTO public.boat_calendar_exports (boat_document_id, token, created_by) VALUES (?, ?, ?)
     ON CONFLICT (boat_document_id) DO UPDATE SET token = EXCLUDED.token, created_by = EXCLUDED.created_by, created_at = now()`,
    [documentId, token, createdBy]
  );
  return token;
}

function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 lines are at most 75 octets; longer ones continue on the next line after a space. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, "utf8") > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

export type ExportEvent = { uid: string; start: Date; end: Date; status: "CONFIRMED" | "TENTATIVE"; summary: string };

export function renderCalendar(name: string, events: ExportEvent[], now: Date): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Sharmar//Boat calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "X-PUBLISHED-TTL:PT15M",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${icsDate(now)}`,
      `DTSTART:${icsDate(e.start)}`,
      `DTEND:${icsDate(e.end)}`,
      `SUMMARY:${escapeText(e.summary)}`,
      `STATUS:${e.status}`,
      "TRANSP:OPAQUE",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** The feed for a link, or null when the link is unknown or the boat is gone. */
export async function exportCalendar(db: Knexish, token: string, now: Date): Promise<string | null> {
  if (!EXPORT_TOKEN.test(token)) return null;
  const link = rowsOf(await db.raw(`SELECT boat_document_id FROM public.boat_calendar_exports WHERE token = ?`, [token]))[0];
  if (!link) return null;
  const documentId = String(link.boat_document_id);
  const boats = rowsOf(
    await db.raw(`SELECT id, title FROM public.boats WHERE document_id = ? ORDER BY (published_at IS NULL), id`, [documentId])
  );
  if (!boats.length) return null;
  const boatIds = boats.map((b) => Number(b.id));
  const from = new Date(now.getTime() - DAY_MS).toISOString();
  const to = new Date(now.getTime() + 400 * DAY_MS).toISOString();

  const trips = rowsOf(
    await db.raw(
      `SELECT bk.id, bk.status, br.public_token,
              to_char((bk.slot_start_utc - make_interval(mins => coalesce(bk.turnaround_minutes, 0))) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_utc,
              to_char((bk.slot_end_utc + make_interval(mins => coalesce(bk.turnaround_minutes, 0))) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_utc
       FROM public.bookings bk
       LEFT JOIN public.booking_requests br ON br.id = bk.booking_request_id
       WHERE bk.boat_id = ANY(?::int[])
         AND bk.status IN ('hold', 'deposit_paid', 'paid_pending_owner', 'confirmed')
         AND NOT (bk.status = 'hold' AND bk.expires_at IS NOT NULL AND bk.expires_at <= ?::timestamptz)
         AND bk.slot_end_utc > ?::timestamptz AND bk.slot_start_utc < ?::timestamptz
       ORDER BY bk.slot_start_utc, bk.id`,
      [boatIds, now.toISOString(), from, to]
    )
  );
  const closed = rowsOf(
    await db.raw(
      `SELECT id, closed_by,
              to_char(start_utc, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_utc,
              to_char(end_utc, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_utc
       FROM public.boat_blackouts
       WHERE boat_id = ANY(?::int[]) AND closed_by IN ('owner', 'admin')
         AND end_utc > (?::timestamptz AT TIME ZONE 'UTC') AND start_utc < (?::timestamptz AT TIME ZONE 'UTC')
       ORDER BY start_utc, id`,
      [boatIds, from, to]
    )
  );

  const events: ExportEvent[] = [];
  for (const t of trips) {
    const tentative = String(t.status) === "hold";
    const ref = t.public_token ? bookingReferenceFromToken(String(t.public_token)) : null;
    events.push({
      uid: `sharmar-booking-${Number(t.id)}@sharmar.me`,
      start: new Date(String(t.start_utc)),
      end: new Date(String(t.end_utc)),
      status: tentative ? "TENTATIVE" : "CONFIRMED",
      summary: `${tentative ? "Sharmar: request (tentative)" : "Sharmar: booked"}${ref && ref !== "SH-?" ? ` ${ref}` : ""}`,
    });
  }
  for (const c of closed) {
    events.push({
      uid: `sharmar-closed-${Number(c.id)}@sharmar.me`,
      start: new Date(String(c.start_utc)),
      end: new Date(String(c.end_utc)),
      status: "CONFIRMED",
      summary: "Sharmar: closed",
    });
  }
  events.sort((a, b) => a.start.getTime() - b.start.getTime());
  return renderCalendar(`Sharmar — ${String(boats[0].title || "boat")}`, events, now);
}
