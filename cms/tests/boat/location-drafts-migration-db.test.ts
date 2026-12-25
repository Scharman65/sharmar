// Migration 20261226110000 against a real PostgreSQL: marinas inserted without Strapi had no draft rows, so a
// translated (draft) boat version lost its marina. Runs only with SHARMAR_PG_TEST_URL pointing to a disposable
// database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;
const migration = require("../../database/migrations/20261226110000-location-drafts-and-marina-links.js");

async function withDb(fn: (knex: any) => Promise<void>) {
  const knex = require("knex")({ client: "pg", connection: url });
  try {
    await knex.raw("drop schema public cascade; create schema public;");
    await knex.raw(`
      create table public.locations (id serial primary key, document_id varchar(255), name varchar(255), slug varchar(255),
        region varchar(255), lat numeric, lng numeric, created_at timestamp, updated_at timestamp, published_at timestamp,
        created_by_id int, updated_by_id int, locale varchar(255));
      create table public.boats (id serial primary key, document_id varchar(255), title varchar(255), locale varchar(255), published_at timestamp);
      create table public.boats_home_marina_lnk (id serial primary key,
        boat_id int references public.boats(id) on delete cascade,
        location_id int references public.locations(id) on delete cascade,
        boat_ord double precision, unique (boat_id, location_id));
      insert into public.locations (document_id, name, slug, locale, published_at, created_at, updated_at)
        select d, n || ' ' || l, s, l, now(), now(), now()
          from (values ('bardoc', 'Bar', 'bar'), ('budvadoc', 'Budva', 'budva')) m(d, n, s),
               (values ('en'), ('ru'), ('sr-Latn-ME')) x(l);`);
    await fn(knex);
  } finally {
    await knex.destroy();
  }
}

async function links(knex: any) {
  const rows = await knex.raw(`
    select b.document_id || ':' || b.locale || ':' || case when b.published_at is null then 'd' else 'p' end as boat,
           coalesce(l.slug || ':' || l.locale || ':' || case when l.published_at is null then 'd' else 'p' end, '-') as marina
      from public.boats b
      left join public.boats_home_marina_lnk k on k.boat_id = b.id
      left join public.locations l on l.id = k.location_id
     order by 1`);
  return Object.fromEntries(rows.rows.map((r: { boat: string; marina: string }) => [r.boat, r.marina]));
}

test("adds marina drafts and links every boat version to the marina of its own locale and status", { skip }, async () => {
  await withDb(async (knex) => {
    await knex.raw(`
      insert into public.boats (document_id, title, locale, published_at) values
        ('oc', 'Oceanis', 'en', null), ('oc', 'Oceanis', 'en', now()),
        ('b30', 'Лодка', 'ru', null), ('b30', 'Лодка', 'ru', now()),
        ('b30', 'Boat', 'en', null), ('b30', 'Boat', 'en', now()),
        ('b30', 'Brod', 'sr-Latn-ME', null), ('b30', 'Brod', 'sr-Latn-ME', now()),
        ('b27', 'Boat', 'en', null), ('b27', 'Катер', 'ru', null),
        ('none', 'No marina', 'en', null);
      insert into public.boats_home_marina_lnk (boat_id, location_id, boat_ord)
        select b.id, l.id, 1 from public.boats b
          join public.locations l on l.slug = case when b.document_id = 'oc' then 'bar' else 'budva' end
           and l.locale = case when b.document_id = 'b27' then 'ru' else b.locale end
         where b.document_id = 'oc' or (b.document_id = 'b30' and b.locale = 'ru') or (b.document_id = 'b27' and b.locale = 'en');`);

    await knex.transaction((trx: any) => migration.up(trx));
    const first = await links(knex);
    await knex.transaction((trx: any) => migration.up(trx));
    assert.deepEqual(await links(knex), first, "a second run changes nothing");

    const counts = (await knex.raw(`select count(*) filter (where published_at is null) d, count(*) filter (where published_at is not null) p from public.locations`)).rows[0];
    assert.equal(Number(counts.d), 6);
    assert.equal(Number(counts.p), 6);
    assert.deepEqual(first, {
      "b27:en:d": "budva:en:d",
      "b27:ru:d": "budva:ru:d",
      "b30:en:d": "budva:en:d",
      "b30:en:p": "budva:en:p",
      "b30:ru:d": "budva:ru:d",
      "b30:ru:p": "budva:ru:p",
      "b30:sr-Latn-ME:d": "budva:sr-Latn-ME:d",
      "b30:sr-Latn-ME:p": "budva:sr-Latn-ME:p",
      "none:en:d": "-",
      "oc:en:d": "bar:en:d",
      "oc:en:p": "bar:en:p",
    });
  });
});

test("refuses to guess when one boat document points at two different marinas", { skip }, async () => {
  await withDb(async (knex) => {
    await knex.raw(`
      insert into public.boats (document_id, title, locale, published_at) values ('x', 'X', 'en', null), ('x', 'X', 'ru', null);
      insert into public.boats_home_marina_lnk (boat_id, location_id)
        select b.id, l.id from public.boats b join public.locations l
          on l.locale = b.locale and l.slug = case when b.locale = 'en' then 'bar' else 'budva' end;`);
    await assert.rejects(knex.transaction((trx: any) => migration.up(trx)), /two different marinas: x/);
    const drafts = (await knex.raw(`select count(*) n from public.locations where published_at is null`)).rows[0];
    assert.equal(Number(drafts.n), 0, "nothing written");
  });
});
