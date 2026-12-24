// Admin "Close time" for a boat (24.12.2026): the admin closes a boat for a period (repair, missing
// documents, a complaint) with the same checks and the same per-boat lock as the owner's closures, sees the
// boat's calendar with guest requests and bookings, and every closing and opening goes to the Log.
// Database access only through the passed knex/transaction, so everything is tested on PostgreSQL.
import {
  checkBlackoutRange,
  createOwnerBlackout,
  deleteBlackoutAs,
  listOwnerBlackouts,
  listOwnerGuestSlots,
  type BlackoutConflict,
  type LogicalBoat,
} from "../../booking/services/owner-blackouts";

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };
type KnexWithTrx = Knexish & { transaction: <T>(fn: (trx: Knexish) => Promise<T>) => Promise<T> };

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

// All rows of a boat (languages, draft and published). New closures go on the published row, so they are
// where the boat-version guard expects them; a boat that was never published uses its first row.
export async function logicalBoatByDocument(db: Knexish, documentId: string): Promise<LogicalBoat | null> {
  if (!DOCUMENT_ID.test(documentId)) return null;
  const rows = rowsOf(
    await db.raw(
      `SELECT id, (published_at IS NOT NULL) AS published FROM public.boats WHERE document_id = ? ORDER BY (published_at IS NULL), id`,
      [documentId]
    )
  );
  if (!rows.length) return null;
  return { requestedBoatId: Number(rows[0].id), documentId, boatIds: rows.map((r) => Number(r.id)) };
}

export async function adminBoatCalendar(db: Knexish, documentId: string, lang: string, now = new Date()) {
  const boat = await logicalBoatByDocument(db, documentId);
  if (!boat) return null;
  return {
    blackouts: await listOwnerBlackouts(db, boat),
    guest_slots: await listOwnerGuestSlots(db, boat, lang, now),
  };
}

export class AdminClosedTimeRejection extends Error {
  constructor(public code: string, public status: number, public conflict: BlackoutConflict | null = null) {
    super(code);
  }
}

export function adminClosedTimeReason(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (text.length < 3) throw new AdminClosedTimeRejection("reason_required", 400);
  return text;
}

export type JournalWriter = (entry: {
  documentId: string;
  action: "admin_closed_time" | "admin_opened_time";
  comment: string | null;
  metadata: Record<string, unknown>;
}) => Promise<void>;

export async function adminCloseTime(
  db: KnexWithTrx,
  input: { documentId: string; startUtc: unknown; endUtc: unknown; reason: unknown; now?: Date },
  journal: JournalWriter
) {
  const reason = adminClosedTimeReason(input.reason);
  const now = input.now ?? new Date();
  const checked = checkBlackoutRange(input.startUtc, input.endUtc, now);
  if ("code" in checked) throw new AdminClosedTimeRejection(checked.code, 400);
  // "From today" starts now: a trip that already ended earlier today must not block the closure.
  const range = { start: checked.start.getTime() < now.getTime() ? now : checked.start, end: checked.end };
  const boat = await logicalBoatByDocument(db, input.documentId);
  if (!boat) throw new AdminClosedTimeRejection("boat_not_found", 404);
  const result = await db.transaction((trx) => createOwnerBlackout(trx, boat, range, reason, "admin"));
  if ("code" in result) throw new AdminClosedTimeRejection(result.code, 409, result.conflict);
  await journal({
    documentId: input.documentId,
    action: "admin_closed_time",
    comment: reason,
    metadata: { blackout_id: result.blackout?.id ?? null, start_utc: result.blackout?.start_utc, end_utc: result.blackout?.end_utc },
  });
  return result.blackout;
}

export async function adminOpenTime(db: Knexish, input: { documentId: string; id: number }, journal: JournalWriter) {
  if (!Number.isInteger(input.id) || input.id <= 0) throw new AdminClosedTimeRejection("valid_id_required", 400);
  const boat = await logicalBoatByDocument(db, input.documentId);
  if (!boat) throw new AdminClosedTimeRejection("boat_not_found", 404);
  const result = await deleteBlackoutAs(db, boat, input.id, "admin");
  if ("code" in result) {
    throw new AdminClosedTimeRejection(result.code, result.code === "blackout_closed_by_owner" ? 403 : 404);
  }
  await journal({
    documentId: input.documentId,
    action: "admin_opened_time",
    comment: null,
    metadata: { blackout_id: input.id, start_utc: result.blackout.start_utc, end_utc: result.blackout.end_utc },
  });
  return result.blackout;
}
