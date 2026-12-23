// Automatic translations on PostgreSQL. Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database
// (drops and recreates the public schema). OpenAI and the Strapi draft writer are replaced by fakes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import {
  runAutoTranslationCycle,
  translateBoat,
  translationCandidates,
} from "../../src/api/admin-translation/services/auto-translate";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;
const migration = require("../../database/migrations/20261224110000-translation-jobs.js");

type Row = Record<string, unknown>;

function aiReply(translations: { en: Row; me: Row }, routes: Array<{ id: string; en: Row; me: Row }>) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      output_text: JSON.stringify({
        boat: { sourceDocumentId: "boat-1", translations: { en: translations.en, "sr-Latn-ME": translations.me } },
        experiences: routes.map((route) => ({ sourceDocumentId: route.id, translations: { en: route.en, "sr-Latn-ME": route.me } })),
      }),
    }),
  } as unknown as Response;
}

const route = (title: string) => ({ title, short_description: null, full_description: null, included_services: null, meeting_point: null });

test("auto translation: translate once, again only after the owner changes text, flags leftovers, retries, legacy boats wait for the admin", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 3 } });
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await knex.raw(`
      CREATE TABLE boats (id serial PRIMARY KEY, document_id text, locale text, title text, description text, year int,
        price_per_hour numeric, price_per_day numeric, price_per_week numeric, currency text, archived_at timestamptz,
        moderation_status text, published_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
      CREATE TABLE experiences (id serial PRIMARY KEY, document_id text, locale text, title text, short_description text,
        full_description text, included_services text, meeting_point text, duration_hours numeric, price numeric,
        currency text, max_guests int, published_at timestamptz);
    `);
    await migration.up(knex);

    await knex("boats").insert({ document_id: "boat-1", locale: "ru", title: "Яхта Бриз", description: "Уютная яхта для прогулок.", moderation_status: "submitted", currency: "EUR" });
    await knex("experiences").insert({ document_id: "route-1", locale: "ru", title: "Будва", duration_hours: 6, price: 500, currency: "EUR", max_guests: 8 });
    await knex("boats").insert({ document_id: "draft-boat", locale: "ru", title: "Черновик", description: "Ещё не отправлена.", moderation_status: "draft" });

    const cms = {
      db: {
        connection: knex,
        query: () => ({ findMany: async () => [{ documentId: "route-1" }] }),
      },
      documents: () => ({}),
    };

    const fetchCalls: string[] = [];
    let reply = aiReply(
      { en: { title: "Breeze yacht", description: "A cosy yacht for trips." }, me: { title: "Jahta Briz", description: "Udobna jahta za izlete." } },
      [{ id: "route-1", en: route("Budva"), me: route("Budva") }]
    );
    const fetchImpl = (async (input: string) => {
      fetchCalls.push(String(input));
      return reply;
    }) as unknown as typeof fetch;
    const saves: Row[] = [];
    const saveDraft = async (body: Row) => {
      saves.push(body);
      // Simulate the drafts the real service writes (EN text decides the leftover check).
      const boatEn = ((body.aiPreview as Row).boat as Row).translations as Row;
      await knex("boats").where({ document_id: "boat-1" }).whereNot({ locale: "ru" }).delete();
      await knex("boats").insert([
        { document_id: "boat-1", locale: "en", title: (boatEn.en as Row).title, description: (boatEn.en as Row).description, moderation_status: "submitted" },
        { document_id: "boat-1", locale: "sr-Latn-ME", title: (boatEn["sr-Latn-ME"] as Row).title, description: (boatEn["sr-Latn-ME"] as Row).description, moderation_status: "submitted" },
      ]);
      return { status: 200, body: { ok: true, code: "saved_draft" } };
    };
    const deps = { apiKey: "test-key", fetchImpl, saveDraft };

    // 1. Only boats sent for review are candidates; the owner's single language is the source.
    assert.deepEqual(await translationCandidates(knex), ["boat-1"]);
    let summary = await runAutoTranslationCycle(cms as never, deps);
    assert.deepEqual(summary, { translated: 1, needsReview: 0, failed: 0, skipped: 0 });
    assert.equal(fetchCalls.length, 1);
    assert.deepEqual(saves[0].targetLocales, ["en", "sr-Latn-ME"]);
    assert.equal(saves[0].sourceLocale, "ru");
    let job = await knex("translation_jobs").where({ boat_document_id: "boat-1" }).first();
    assert.equal(job.status, "done");
    assert.equal(job.source_locale, "ru");
    assert.ok(job.source_hash && job.translated_at);

    // 2. Nothing changed: no new AI call, neither from the cycle nor from a direct run.
    summary = await runAutoTranslationCycle(cms as never, deps);
    assert.equal(summary.translated, 0);
    assert.deepEqual(await translateBoat(cms as never, "boat-1", deps), { outcome: "skipped", reason: "unchanged" });
    assert.equal(fetchCalls.length, 1);

    // 3. The owner changes the Russian text: translated again, now the AI leaves Cyrillic in EN -> needs review.
    await knex("boats").where({ document_id: "boat-1", locale: "ru" }).update({ description: "Уютная яхта для прогулок до Будвы.", updated_at: knex.raw("now() + interval '1 second'") });
    reply = aiReply(
      { en: { title: "Breeze yacht", description: "Trip to Будва." }, me: { title: "Jahta Briz", description: "Izlet do Budve." } },
      [{ id: "route-1", en: route("Budva"), me: route("Budva") }]
    );
    summary = await runAutoTranslationCycle(cms as never, deps);
    assert.deepEqual(summary, { translated: 1, needsReview: 1, failed: 0, skipped: 0 });
    job = await knex("translation_jobs").where({ boat_document_id: "boat-1" }).first();
    assert.equal(job.status, "needs_review");
    assert.match(job.warnings, /boat_translation_needed:en/);

    // 4. The AI service fails: recorded, retried, and given up after 3 attempts until the text changes.
    await knex("boats").where({ document_id: "boat-1", locale: "ru" }).update({ title: "Яхта Бриз 2" });
    reply = { ok: false, status: 500, json: async () => ({}) } as unknown as Response;
    for (let i = 1; i <= 3; i += 1) {
      const result = await translateBoat(cms as never, "boat-1", deps);
      assert.deepEqual(result, { outcome: "failed", code: "openai_request_failed:500", warnings: [] });
    }
    job = await knex("translation_jobs").where({ boat_document_id: "boat-1" }).first();
    assert.equal(job.status, "failed");
    assert.equal(job.attempts, 3);
    assert.deepEqual(await translateBoat(cms as never, "boat-1", deps), { outcome: "skipped", reason: "too_many_attempts" });
    assert.equal(fetchCalls.length, 5);

    // 5. An older boat already in three languages waits for the admin, and is not picked again by the cycle.
    await knex("boats").insert([
      { document_id: "legacy", locale: "ru", title: "Старая", description: "Описание.", moderation_status: "published" },
      { document_id: "legacy", locale: "en", title: "Старая", description: "Описание.", moderation_status: "published" },
      { document_id: "legacy", locale: "sr-Latn-ME", title: "Stara", description: "Opis.", moderation_status: "published" },
    ]);
    assert.deepEqual(await translateBoat(cms as never, "legacy", deps), { outcome: "skipped", reason: "source_unknown" });
    assert.equal((await knex("translation_jobs").where({ boat_document_id: "legacy" }).first()).status, "needs_source");
    assert.ok(!(await translationCandidates(knex)).includes("legacy"));

    // 6. The admin chooses Russian as the source and forces a translation.
    reply = aiReply(
      { en: { title: "Breeze yacht", description: "A cosy yacht." }, me: { title: "Jahta Briz", description: "Udobna jahta." } },
      [{ id: "route-1", en: route("Budva"), me: route("Budva") }]
    );
    const forced = await translateBoat(cms as never, "boat-1", deps, { sourceLocale: "ru", force: true, requestedBy: "admin" });
    assert.equal(forced.outcome, "translated");
    job = await knex("translation_jobs").where({ boat_document_id: "boat-1" }).first();
    assert.equal(job.requested_by, "admin");
    assert.equal(job.attempts, 0);
    assert.equal(job.running_until, null);
  } finally {
    await knex.destroy();
  }
});
