"use strict";

/**
 * Marinas (locations) exist only as published rows: the catalog was inserted without Strapi, and Strapi 5
 * keeps a draft row next to every published one. A draft boat is linked only to the DRAFT version of a
 * marina in its own locale (document-service getRelationTargetStatus), so auto-translation created the
 * en / sr-Latn-ME versions of an owner boat without a marina ("Marina: —", staging 26.12.2026).
 *
 * 1. Add the missing draft row for every published location (same document, locale and fields).
 * 2. Re-point marina links to the location row of the boat's own locale and status
 *    (draft boat -> draft marina, published boat -> published marina).
 * 3. Boat rows without a marina get the marina their sibling rows (same document) use.
 * Idempotent; refuses to run if a boat document points at two different marinas.
 */
module.exports = {
  async up(knex) {
    for (const table of ["locations", "boats", "boats_home_marina_lnk"]) {
      if (!(await knex.schema.hasTable(table))) return;
    }

    const conflicts = await knex.raw(`
      select b.document_id from public.boats b
        join public.boats_home_marina_lnk k on k.boat_id = b.id
        join public.locations l on l.id = k.location_id
       group by b.document_id having count(distinct l.document_id) > 1`);
    if (conflicts.rows.length) {
      throw new Error(`location-drafts: boat documents with two different marinas: ${conflicts.rows.map((r) => r.document_id).join(", ")}`);
    }

    const columns = (await knex.raw(`
      select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'locations' and column_name not in ('id', 'published_at')
       order by ordinal_position`)).rows.map((r) => `"${r.column_name}"`);
    const list = columns.join(", ");

    // 1. draft rows
    await knex.raw(`
      insert into public.locations (${list}, published_at)
      select ${list}, null from (
        select distinct on (p.document_id, p.locale) p.*
          from public.locations p
         where p.published_at is not null
           and not exists (select 1 from public.locations d
                            where d.document_id = p.document_id and d.locale is not distinct from p.locale
                              and d.published_at is null)
         order by p.document_id, p.locale, p.id desc) src`);

    // 2. links to the boat's own locale and status
    await knex.raw(`
      update public.boats_home_marina_lnk k set location_id = t.id
        from public.boats b, public.locations l, public.locations t
       where k.boat_id = b.id and k.location_id = l.id
         and t.document_id = l.document_id and t.locale is not distinct from b.locale
         and (t.published_at is null) = (b.published_at is null)
         and k.location_id <> t.id
         and not exists (select 1 from public.boats_home_marina_lnk o where o.boat_id = b.id and o.location_id = t.id)`);

    // 3. missing links from sibling rows of the same boat document
    const hasOrd = (await knex.raw(`
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'boats_home_marina_lnk' and column_name = 'boat_ord'`)).rows.length > 0;
    await knex.raw(`
      insert into public.boats_home_marina_lnk (boat_id, location_id${hasOrd ? ", boat_ord" : ""})
      select b.id, t.id${hasOrd ? ", (select coalesce(max(o.boat_ord), 0) + 1 from public.boats_home_marina_lnk o where o.location_id = t.id)" : ""}
        from public.boats b
        join lateral (
          select l.document_id from public.boats s
            join public.boats_home_marina_lnk k on k.boat_id = s.id
            join public.locations l on l.id = k.location_id
           where s.document_id = b.document_id limit 1) src on true
        join public.locations t
          on t.document_id = src.document_id and t.locale is not distinct from b.locale
         and (t.published_at is null) = (b.published_at is null)
       where not exists (select 1 from public.boats_home_marina_lnk k where k.boat_id = b.id)`);
  },

  async down() {},
};
