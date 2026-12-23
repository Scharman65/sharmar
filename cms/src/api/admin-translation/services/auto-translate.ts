// Automatic translations (stage A, decision 23.12.2026: the admin should only review, not translate).
// After an owner submits a boat for review, the CMS translates the boat and its routes into the two other
// languages with the same AI rules as the admin "Translations" page and saves them as drafts. The site keeps
// showing published texts until the admin publishes. A boat is translated again only when the owner's texts change
// (hash of the source texts), or when the admin asks for it. Nothing runs unless AUTO_TRANSLATION_ENABLED=true and
// OPENAI_API_KEY are set.
import crypto from "node:crypto";

import { boatUntranslatedLocales, routeUntranslatedLocales } from "../../admin-moderation/services/translation-check";
import { createAdminTranslationService } from "./admin-translation";
import { requestAiTranslation, type RouteSource, type TranslationLocale, type TranslationSource } from "./ai-translate";

type JsonObject = Record<string, unknown>;
type Knex = { raw(sql: string, bindings?: unknown[]): Promise<unknown> };
export type AutoTranslateCms = {
  db: { connection: Knex; query(uid: string): { findMany(params: JsonObject): Promise<unknown> }; transaction?: unknown };
  documents(uid: string): unknown;
  [key: string]: unknown;
};

export const ALL_LOCALES: TranslationLocale[] = ["ru", "en", "sr-Latn-ME"];
const MAX_ATTEMPTS = 3;

export type AutoTranslateDeps = {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
  /** For tests; the admin translation service's saveDraft by default. */
  saveDraft?: (body: JsonObject) => Promise<{ status: number; body: unknown }>;
};

export type AutoTranslateResult =
  | { outcome: "translated"; status: "done" | "needs_review"; sourceLocale: TranslationLocale; warnings: string[] }
  | { outcome: "skipped"; reason: "unchanged" | "source_unknown" | "not_found" | "archived" | "too_many_attempts" | "busy" }
  | { outcome: "failed"; code: string; warnings?: string[] };

function rowsOf(result: unknown): JsonObject[] {
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: JsonObject[] }).rows;
  }
  return Array.isArray(result) ? (result as JsonObject[]) : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function isTranslationLocale(value: unknown): value is TranslationLocale {
  return value === "ru" || value === "en" || value === "sr-Latn-ME";
}

export function autoTranslationConfig(env: NodeJS.ProcessEnv = process.env): { deps: AutoTranslateDeps | null; missing: string[] } {
  const missing: string[] = [];
  if (env.AUTO_TRANSLATION_ENABLED !== "true") missing.push("AUTO_TRANSLATION_ENABLED");
  const apiKey = (env.OPENAI_API_KEY || "").trim();
  if (!apiKey) missing.push("OPENAI_API_KEY");
  if (missing.length) return { deps: null, missing };
  return { deps: { apiKey, model: (env.OPENAI_TRANSLATION_MODEL || "").trim() || undefined }, missing };
}

/** Hash of everything the AI translates: changes only when the owner's texts change. */
export function sourceHash(source: TranslationSource): string {
  const material = JSON.stringify({
    l: source.sourceLocale,
    t: source.targetLocales,
    b: source.boat.fieldsForTranslation,
    r: source.experiences.map((route) => [route.documentId, route.fieldsForTranslation]),
  });
  return crypto.createHash("sha256").update(material).digest("hex");
}

async function loadJob(knex: Knex, documentId: string): Promise<JsonObject | null> {
  return rowsOf(await knex.raw("select * from public.translation_jobs where boat_document_id = ?", [documentId]))[0] ?? null;
}

async function boatDraftRows(knex: Knex, documentId: string): Promise<JsonObject[]> {
  return rowsOf(
    await knex.raw(
      `select id, document_id, locale, title, description, year, price_per_hour, price_per_day, price_per_week, currency,
              archived_at, created_at
         from public.boats where document_id = ? and published_at is null order by created_at, id`,
      [documentId]
    )
  );
}

async function linkedRouteDocumentIds(cms: AutoTranslateCms, boatIds: number[]): Promise<string[]> {
  if (!boatIds.length) return [];
  const rows = await cms.db.query("api::experience.experience").findMany({
    where: { boat: { id: { $in: boatIds } } },
    select: ["documentId"],
    limit: 100,
  });
  return Array.from(
    new Set((Array.isArray(rows) ? rows : []).map((row) => str((row as JsonObject).documentId)).filter((id): id is string => Boolean(id)))
  ).sort();
}

async function routeSourceRow(knex: Knex, documentId: string, locale: TranslationLocale): Promise<JsonObject | null> {
  return (
    rowsOf(
      await knex.raw(
        `select document_id, locale, title, short_description, full_description, included_services, meeting_point,
                duration_hours, price, currency, max_guests
           from public.experiences where document_id = ? and locale = ? and published_at is null limit 1`,
        [documentId, locale]
      )
    )[0] ?? null
  );
}

function routeSource(row: JsonObject): RouteSource {
  return {
    documentId: String(row.document_id),
    fieldsForTranslation: {
      title: str(row.title) ?? "",
      short_description: str(row.short_description),
      full_description: str(row.full_description),
      included_services: str(row.included_services),
      meeting_point: str(row.meeting_point),
    },
    fieldsToPreserve: {
      duration_hours: num(row.duration_hours),
      price: num(row.price),
      currency: str(row.currency),
      max_guests: num(row.max_guests),
    },
  };
}

async function claim(knex: Knex, documentId: string, sourceLocale: TranslationLocale, requestedBy: string): Promise<boolean> {
  await knex.raw(
    `insert into public.translation_jobs (boat_document_id, source_locale, status, requested_by)
     values (?, ?, 'pending', ?) on conflict (boat_document_id) do nothing`,
    [documentId, sourceLocale, requestedBy]
  );
  const claimed = rowsOf(
    await knex.raw(
      `update public.translation_jobs set running_until = now() + interval '5 minutes', updated_at = now()
        where boat_document_id = ? and (running_until is null or running_until < now())
        returning boat_document_id`,
      [documentId]
    )
  );
  return claimed.length === 1;
}

async function finish(knex: Knex, documentId: string, fields: {
  sourceLocale: TranslationLocale;
  status: "done" | "needs_review" | "failed";
  hash: string | null;
  attempts: number;
  error: string | null;
  warnings: string[];
  requestedBy: string;
  model: string | null;
  translated: boolean;
}) {
  await knex.raw(
    `update public.translation_jobs
        set source_locale = ?, status = ?, source_hash = ?, attempts = ?, last_error = ?, warnings = ?,
            requested_by = ?, model = coalesce(?, model), force = false, running_until = null,
            translated_at = case when ? then now() else translated_at end, updated_at = now()
      where boat_document_id = ?`,
    [
      fields.sourceLocale,
      fields.status,
      fields.hash,
      fields.attempts,
      fields.error ? fields.error.slice(0, 250) : null,
      fields.warnings.length ? fields.warnings.join("\n").slice(0, 4000) : null,
      fields.requestedBy,
      fields.model,
      fields.translated,
      documentId,
    ]
  );
}

/**
 * Translate one boat with its routes.
 * @param options.sourceLocale admin's choice of the language to translate from (otherwise the job's or the only language)
 * @param options.force translate even when the texts did not change
 */
export async function translateBoat(
  cms: AutoTranslateCms,
  documentId: string,
  deps: AutoTranslateDeps,
  options: { sourceLocale?: TranslationLocale; force?: boolean; requestedBy?: string } = {}
): Promise<AutoTranslateResult> {
  const knex = cms.db.connection;
  const requestedBy = options.requestedBy || "auto";
  const rows = await boatDraftRows(knex, documentId);
  if (!rows.length) return { outcome: "skipped", reason: "not_found" };
  if (rows.some((row) => row.archived_at)) return { outcome: "skipped", reason: "archived" };

  const job = await loadJob(knex, documentId);
  const locales = Array.from(new Set(rows.map((row) => row.locale).filter(isTranslationLocale)));
  const sourceLocale: TranslationLocale | null =
    options.sourceLocale ??
    (isTranslationLocale(job?.source_locale) ? job.source_locale : null) ??
    (locales.length === 1 ? locales[0] : null);
  // A boat already in several languages without a job (older boats) waits for the admin to choose the source.
  // The job row is written so the boat is not picked again until it changes.
  if (!sourceLocale) {
    await knex.raw(
      `insert into public.translation_jobs (boat_document_id, source_locale, status, requested_by)
       values (?, null, 'needs_source', ?)
       on conflict (boat_document_id) do update set status = 'needs_source', updated_at = now()`,
      [documentId, requestedBy]
    );
    return { outcome: "skipped", reason: "source_unknown" };
  }

  const force = options.force === true || job?.force === true;
  if (!(await claim(knex, documentId, sourceLocale, requestedBy))) return { outcome: "skipped", reason: "busy" };

  const warnings: string[] = [];
  const fail = async (code: string, hash: string | null, attempts: number) => {
    await finish(knex, documentId, { sourceLocale, status: "failed", hash, attempts, error: code, warnings, requestedBy, model: null, translated: false });
    return { outcome: "failed" as const, code, warnings };
  };

  const sourceRow = rows.find((row) => row.locale === sourceLocale);
  if (!sourceRow || !str(sourceRow.title)) return fail("source_text_missing", null, 0);

  const routeIds = await linkedRouteDocumentIds(cms, rows.map((row) => Number(row.id)).filter(Boolean));
  const routes: RouteSource[] = [];
  for (const routeId of routeIds) {
    const routeRow = await routeSourceRow(knex, routeId, sourceLocale);
    if (!routeRow || !str(routeRow.title)) {
      warnings.push(`route_source_missing:${routeId}`);
      continue;
    }
    routes.push(routeSource(routeRow));
  }

  const source: TranslationSource = {
    sourceLocale,
    targetLocales: ALL_LOCALES.filter((locale) => locale !== sourceLocale),
    boat: {
      documentId,
      fieldsForTranslation: { title: str(sourceRow.title) ?? "", description: str(sourceRow.description) ?? "" },
      fieldsToPreserve: {
        year: num(sourceRow.year),
        price_per_hour: num(sourceRow.price_per_hour),
        price_per_day: num(sourceRow.price_per_day),
        price_per_week: num(sourceRow.price_per_week),
        currency: str(sourceRow.currency),
      },
    },
    experiences: routes,
  };
  const hash = sourceHash(source);
  const sameSource = job?.source_hash === hash && job?.source_locale === sourceLocale;
  const previousAttempts = sameSource ? Number(job?.attempts) || 0 : 0;

  if (!force && sameSource && (job?.status === "done" || job?.status === "needs_review")) {
    await finish(knex, documentId, {
      sourceLocale, status: job.status as "done" | "needs_review", hash, attempts: 0, error: null,
      warnings: String(job.warnings || "").split("\n").filter(Boolean), requestedBy: String(job.requested_by || requestedBy),
      model: null, translated: false,
    });
    return { outcome: "skipped", reason: "unchanged" };
  }
  if (!force && sameSource && job?.status === "failed" && previousAttempts >= MAX_ATTEMPTS) {
    await finish(knex, documentId, { sourceLocale, status: "failed", hash, attempts: previousAttempts, error: String(job.last_error || "failed"), warnings, requestedBy, model: null, translated: false });
    return { outcome: "skipped", reason: "too_many_attempts" };
  }

  const ai = await requestAiTranslation({ source, apiKey: deps.apiKey, model: deps.model, fetchImpl: deps.fetchImpl });
  if (ai.ok === false) {
    const failure = ai as { code: string; status?: number };
    return fail(failure.status ? `${failure.code}:${failure.status}` : failure.code, hash, previousAttempts + 1);
  }

  const saveDraft = deps.saveDraft ?? ((body: JsonObject) => createAdminTranslationService(cms as never).saveDraft(body));
  const saved = await saveDraft({
    dryRun: false,
    confirmSaveDraft: true,
    overwrite: false,
    boatDocumentId: documentId,
    sourceLocale,
    targetLocales: source.targetLocales,
    aiPreview: ai.aiPreview,
  });
  if (saved.status !== 200) {
    const body = (saved.body || {}) as JsonObject;
    if (Array.isArray(body.blockers)) warnings.push(...body.blockers.map(String));
    return fail(`save_blocked:${String(body.code || saved.status)}`, hash, previousAttempts + 1);
  }

  const leftovers = await boatUntranslatedLocales(cms as never, documentId);
  if (leftovers.length) warnings.push(`boat_translation_needed:${leftovers.join(",")}`);
  for (const route of routes) {
    const routeLeftovers = await routeUntranslatedLocales(cms as never, route.documentId);
    if (routeLeftovers.length) warnings.push(`route_translation_needed:${route.documentId}:${routeLeftovers.join(",")}`);
  }
  const status = warnings.length ? "needs_review" : "done";
  await finish(knex, documentId, { sourceLocale, status, hash, attempts: 0, error: null, warnings, requestedBy, model: ai.aiPreview.model, translated: true });
  return { outcome: "translated", status, sourceLocale, warnings };
}

/** Boats sent for review or later (and boats the admin asked to translate again) that changed since their last job. */
export async function translationCandidates(knex: Knex, limit = 5): Promise<string[]> {
  const rows = rowsOf(
    await knex.raw(
      `select b.document_id
         from public.boats b
         left join public.translation_jobs j on j.boat_document_id = b.document_id
        where b.published_at is null
          and b.archived_at is null
          and (b.moderation_status in ('submitted', 'under_review', 'approved', 'published') or j.force)
          and (j.boat_document_id is null or j.force or j.running_until is null or j.running_until < now())
        group by b.document_id, j.force, j.updated_at
        having bool_or(j.force is true) or max(b.updated_at) > coalesce(j.updated_at, '-infinity'::timestamptz)
        order by max(b.updated_at)
        limit ?`,
      [limit]
    )
  );
  return rows.map((row) => String(row.document_id));
}

export async function runAutoTranslationCycle(cms: AutoTranslateCms, deps: AutoTranslateDeps) {
  const summary = { translated: 0, needsReview: 0, failed: 0, skipped: 0 };
  for (const documentId of await translationCandidates(cms.db.connection)) {
    const result = await translateBoat(cms, documentId, deps);
    if (result.outcome === "translated") {
      summary.translated += 1;
      if (result.status === "needs_review") summary.needsReview += 1;
    } else if (result.outcome === "failed") summary.failed += 1;
    else summary.skipped += 1;
  }
  return summary;
}
