// The owner's boat list against a real PostgreSQL (24.12.2026): for a boat that is live in the catalogue the
// owner gets his own draft (the language he wrote in) and is_live, so edits go to the draft and guests keep
// seeing the published version. Runs only with SHARMAR_PG_TEST_URL (drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { planBoatModerationTransition } from "../../src/api/admin-moderation/services/state-machine.ts";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

test("ask for changes straight from 'submitted' or 'approved', with a comment", () => {
  for (const status of ["submitted", "under_review", "approved"] as const) {
    const r = planBoatModerationTransition({ currentStatus: status, action: "request_changes", comment: "Добавьте фото" });
    assert.equal(r.ok && r.nextStatus, "needs_changes", status);
  }
  assert.deepEqual(planBoatModerationTransition({ currentStatus: "submitted", action: "request_changes", comment: "" }), {
    ok: false,
    code: "comment_required",
  });
});

test("owner boats: the owner's draft of a live boat, with is_live", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await knex.raw(`
      CREATE TABLE public.boats (
        id serial PRIMARY KEY, document_id varchar(255), title varchar(255), slug varchar(255), locale varchar(255),
        description text, boat_type varchar(255), vessel_type varchar(255), propulsion varchar(255),
        listing_type varchar(255), capacity integer, length_m numeric, year integer, engine_hp integer,
        currency varchar(16), price_per_hour numeric, price_per_day numeric, price_per_week numeric, deposit numeric,
        sale_price numeric, min_rental_hours integer, timezone varchar(255), instant_booking boolean,
        verified_listing boolean, featured_listing boolean, contacts_visible boolean, moderation_status varchar(255),
        moderation_comment text, submitted_for_review_at timestamp, reviewed_at timestamp, owner_phone varchar(255),
        owner_whatsapp varchar(255), owner_viber varchar(255), created_by_id integer, owner_user_id integer,
        updated_at timestamp, created_at timestamp, published_at timestamp, archived_at timestamp
      );
      CREATE TABLE public.boats_home_marina_lnk (id serial PRIMARY KEY, boat_id integer, location_id integer);
      CREATE TABLE public.locations (id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), name varchar(255), published_at timestamp);
      CREATE TABLE public.files (id serial PRIMARY KEY, url varchar(255));
      CREATE TABLE public.files_related_mph (
        id serial PRIMARY KEY, file_id integer, related_id integer, related_type varchar(255), field varchar(255), "order" integer
      );
      -- Live boat: the owner wrote in Russian (row 1), translations followed, then it was published.
      INSERT INTO public.boats (id, document_id, title, locale, moderation_status, owner_user_id, published_at) VALUES
        (1, 'live', 'Океанис (черновик владельца)', 'ru', 'published', 7, NULL),
        (2, 'live', 'Oceanis (draft)', 'en', 'published', 7, NULL),
        (3, 'live', 'Океанис (опубликовано)', 'ru', 'published', 7, now()),
        (4, 'live', 'Oceanis (published)', 'en', 'published', 7, now()),
        -- Never published.
        (5, 'new', 'Новая лодка', 'ru', 'draft', 7, NULL);
    `);
    (globalThis as any).strapi = { db: { connection: knex }, log: { error: () => {} } };
    process.env.OWNER_API_TOKEN = "owner-api-test-token";
    const { default: controller } = await import("../../src/api/boat/controllers/owner-boats-by-user.ts");
    const ctx: any = {
      request: { headers: { "x-owner-api-token": "owner-api-test-token" } },
      query: { user_id: "7" },
      status: 0,
      body: undefined,
      set: () => {},
    };
    await controller.list(ctx);
    assert.equal(ctx.status, 200);
    const byDoc = Object.fromEntries(ctx.body.boats.map((b: any) => [b.documentId, b]));
    assert.equal(byDoc.live.id, 1, "the owner's own draft, not the published row and not a translation");
    assert.equal(byDoc.live.is_live, true);
    assert.equal(byDoc.new.id, 5);
    assert.equal(byDoc.new.is_live, false);
  } finally {
    await knex.destroy();
  }
});
