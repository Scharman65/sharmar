// Boat version guard (incident 24.12.2026 on staging). Strapi publishes a boat by deleting its old published rows and
// creating new ones with new ids. Slots (bookings), owner-closed time, schedules and request -> boat links point to
// boat rows by id with ON DELETE CASCADE, so re-publishing Oceanis silently deleted 15 slot records and 13 request
// links, and the calendar showed booked time as free again.
//
// Before any Strapi action that deletes boat rows (publish, unpublish, discard draft, delete), this guard moves those
// references to a row of the same boat document that survives the action (same language first). After the action it
// moves references back to the published row of the same language, when there is one, and leaves a single
// request -> boat link per request (Strapi copies the draft's request links onto the new published row).
// All Sharmar code reads these tables through the boat document, so another row of the same boat changes nothing.
// An action that would leave references without any boat row (deleting the whole boat) is refused.

type Knex = { raw(sql: string, bindings?: unknown[]): Promise<unknown> };

export type GuardAction = "publish" | "unpublish" | "discardDraft" | "delete";
export const GUARDED_ACTIONS = new Set<string>(["publish", "unpublish", "discardDraft", "delete"]);

/** Tables Strapi does not keep on publish. Strapi keeps the boat's own relations (marina, routes, brand) itself. */
export const REFERENCE_TABLES: Array<{ table: string; requestColumn?: string }> = [
  { table: "bookings" },
  { table: "boat_blackouts" },
  { table: "boat_availability_rules" },
  { table: "payouts" },
  { table: "payments_anomalies" },
  { table: "booking_requests_boat_lnk", requestColumn: "booking_request_id" },
];

export class BoatVersionGuardError extends Error {
  constructor(public code: "boat_has_linked_records", public details: Record<string, number>) {
    super(`${code}: ${JSON.stringify(details)}`);
    this.name = "BoatVersionGuardError";
  }
}

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: Array<Record<string, unknown>> }).rows;
  }
  return [];
}

/** Locales the action touches; undefined or "*" means all languages. */
export function guardLocales(locale: unknown): string[] | null {
  if (typeof locale === "string" && locale.trim() && locale !== "*") return [locale.trim()];
  if (Array.isArray(locale)) {
    const list = locale.filter((item): item is string => typeof item === "string" && item.trim() !== "" && item !== "*");
    return list.length && list.length === locale.length ? list : null;
  }
  return null;
}

async function existingTables(knex: Knex) {
  const names = REFERENCE_TABLES.map((ref) => ref.table);
  const found = new Set(
    rowsOf(
      await knex.raw(
        "select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'boat_id' and table_name = any(?::text[])",
        [names]
      )
    ).map((row) => String(row.t))
  );
  return REFERENCE_TABLES.filter((ref) => found.has(ref.table));
}

/** Rows Strapi deletes for this action. */
function doomedState(action: GuardAction) {
  if (action === "discardDraft") return "published_at is null";
  if (action === "delete") return "true";
  return "published_at is not null";
}

/**
 * Before the action: move references away from the boat rows the action deletes.
 * Throws BoatVersionGuardError (and changes nothing for that table) when no row of the boat would remain.
 */
export async function protectBoatReferences(
  knex: Knex,
  input: { documentId: string; action: GuardAction; locales: string[] | null }
): Promise<Record<string, number>> {
  const localeFilter = input.locales ? "and locale = any(?::text[])" : "";
  const bindings: unknown[] = [input.documentId, ...(input.locales ? [input.locales] : []), input.documentId];
  const mapping = `with doomed as (
      select id, locale from public.boats where document_id = ? and ${doomedState(input.action)} ${localeFilter}
    ),
    target as (
      select d.id as old_id,
        (select s.id from public.boats s
          where s.document_id = ? and s.id not in (select id from doomed)
          order by (s.locale is not distinct from d.locale) desc, (s.published_at is not null) desc, s.id
          limit 1) as new_id
      from doomed d
    )`;

  const tables = await existingTables(knex);
  const blocking: Record<string, number> = {};
  for (const ref of tables) {
    const stranded = Number(
      rowsOf(
        await knex.raw(
          `${mapping} select count(*)::int as n from public.${ref.table} x join target t on x.boat_id = t.old_id where t.new_id is null`,
          bindings
        )
      )[0]?.n ?? 0
    );
    if (stranded) blocking[ref.table] = stranded;
  }
  if (Object.keys(blocking).length) throw new BoatVersionGuardError("boat_has_linked_records", blocking);

  const moved: Record<string, number> = {};
  for (const ref of tables) {
    if (ref.requestColumn) {
      // A request already linked to the surviving row keeps one link only.
      await knex.raw(
        `${mapping}
         delete from public.${ref.table} x using target t
          where x.boat_id = t.old_id
            and exists (select 1 from public.${ref.table} y where y.${ref.requestColumn} = x.${ref.requestColumn} and y.boat_id = t.new_id)`,
        bindings
      );
    }
    const updated = rowsOf(
      await knex.raw(
        `${mapping}
         update public.${ref.table} x set boat_id = t.new_id from target t
          where x.boat_id = t.old_id
         returning x.boat_id`,
        bindings
      )
    );
    if (updated.length) moved[ref.table] = updated.length;
  }
  return moved;
}

/**
 * After the action: references sit on the published row of their language when one exists,
 * and each request keeps exactly one link to this boat.
 */
export async function settleBoatReferences(knex: Knex, documentId: string): Promise<Record<string, number>> {
  const settled: Record<string, number> = {};
  for (const ref of await existingTables(knex)) {
    if (ref.requestColumn) {
      const removed = rowsOf(
        await knex.raw(
          `delete from public.${ref.table} x
            using public.boats bx, public.${ref.table} y, public.boats b2
            where bx.id = x.boat_id and b2.id = y.boat_id
              and bx.document_id = ? and b2.document_id = bx.document_id
              and y.${ref.requestColumn} = x.${ref.requestColumn} and y.id <> x.id
              and ((b2.published_at is not null and bx.published_at is null)
                or ((b2.published_at is null) = (bx.published_at is null) and y.id < x.id))
          returning x.id`,
          [documentId]
        )
      );
      if (removed.length) settled[`${ref.table}:duplicates`] = removed.length;
    }
    const updated = rowsOf(
      await knex.raw(
        `update public.${ref.table} x set boat_id = p.id
           from public.boats d, public.boats p
          where x.boat_id = d.id and d.document_id = ? and d.published_at is null
            and p.document_id = d.document_id and p.published_at is not null
            and p.locale is not distinct from d.locale
         returning x.boat_id`,
        [documentId]
      )
    );
    if (updated.length) settled[ref.table] = updated.length;
  }
  return settled;
}

type DocumentsWithUse = {
  use(
    middleware: (ctx: { uid: string; action: string; params?: Record<string, unknown> }, next: () => Promise<unknown>) => Promise<unknown>
  ): unknown;
};

type GuardDb = {
  /** Strapi's db.transaction: joins the caller's transaction when there is one (admin publishes run inside one). */
  transaction<T>(cb: (params: { trx: Knex }) => Promise<T>): Promise<T>;
};

export function registerBoatVersionGuard(strapi: {
  documents: DocumentsWithUse;
  db: GuardDb;
  log: { info(message: string): void; warn(message: string): void };
}) {
  strapi.documents.use(async (ctx, next) => {
    if (ctx.uid !== "api::boat.boat" || !GUARDED_ACTIONS.has(ctx.action)) return next();
    const documentId = typeof ctx.params?.documentId === "string" ? ctx.params.documentId : "";
    if (!documentId) return next();
    // One transaction with Strapi's own action: the moves are undone if the action fails, and the guard never waits
    // on rows that the caller's transaction has locked (a separate connection deadlocked the admin publish on staging).
    return strapi.db.transaction(async ({ trx }) => {
      const moved = await protectBoatReferences(trx, {
        documentId,
        action: ctx.action as GuardAction,
        locales: guardLocales(ctx.params?.locale),
      });
      const result = await next();
      const settled = await settleBoatReferences(trx, documentId);
      if (Object.keys(moved).length || Object.keys(settled).length) {
        strapi.log.info(
          `[boat-version-guard] ${ctx.action} ${documentId}: kept ${JSON.stringify(moved)} settled ${JSON.stringify(settled)}`
        );
      }
      return result;
    });
  });
}
