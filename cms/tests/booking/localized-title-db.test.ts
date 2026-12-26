// Names in the reader's language (26.12.2026): a request linked to one locale row of a boat is named from the
// row of the same document in the wanted language, published row first, falling back to the linked row.
// The DB part runs only with SHARMAR_PG_TEST_URL pointing to a disposable database.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { cmsLocaleSql, localizedColumnSql, siteLangOf } from "../../src/utils/localizedTitle";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

test("site language from a query value", () => {
  assert.equal(siteLangOf("ru"), "ru");
  assert.equal(siteLangOf(" ME "), "me");
  assert.equal(siteLangOf(["en", "ru"]), "en");
  assert.equal(siteLangOf("de"), null);
  assert.equal(siteLangOf(undefined), null);
  assert.equal(siteLangOf("ru'; drop table boats; --"), null);
  assert.match(cmsLocaleSql("x.lang"), /WHEN 'me' THEN 'sr-Latn-ME'/);
});

test("boat title in the wanted language, published first, else the linked row", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  try {
    await knex.raw(`DROP SCHEMA IF EXISTS loctitle CASCADE; CREATE SCHEMA loctitle`);
    await knex.raw(`CREATE TABLE loctitle.boats (id int PRIMARY KEY, document_id text, locale text, title text, published_at timestamptz)`);
    await knex.raw(`CREATE TABLE loctitle.reqs (id int PRIMARY KEY, boat_id int, guest_locale text)`);
    await knex.raw(`INSERT INTO loctitle.boats VALUES
      (1, 'doc1', 'en', 'Test Owner3 Boat 2', now()),
      (2, 'doc1', 'ru', 'Черновик названия', NULL),
      (3, 'doc1', 'ru', 'Тест Владелец3 Лодка 2', now()),
      (4, 'doc1', 'sr-Latn-ME', '   ', now()),
      (5, 'doc2', 'ru', 'Только русская', now())`);
    await knex.raw(`INSERT INTO loctitle.reqs VALUES (10, 1, 'ru'), (11, 1, 'me'), (12, 5, 'en'), (13, 1, NULL)`);

    const sql = localizedColumnSql("boats", "title", "b", "coalesce(?::text, r.guest_locale)").replace(/public\./g, "loctitle.");
    const titleOf = async (reqId: number, lang: string | null) => {
      const res = await knex.raw(
        `SELECT ${sql} AS title FROM loctitle.reqs r JOIN loctitle.boats b ON b.id = r.boat_id WHERE r.id = ?`,
        [lang, reqId]
      );
      return res.rows[0].title;
    };

    // Guest language from the request: the published Russian row, not the English linked row or the draft.
    assert.equal(await titleOf(10, null), "Тест Владелец3 Лодка 2");
    // The page language wins over the guest's.
    assert.equal(await titleOf(10, "en"), "Test Owner3 Boat 2");
    // Montenegrin row is blank: falls back to the linked row.
    assert.equal(await titleOf(11, null), "Test Owner3 Boat 2");
    // No English row for this boat: the linked Russian row.
    assert.equal(await titleOf(12, null), "Только русская");
    // No language at all reads English.
    assert.equal(await titleOf(13, null), "Test Owner3 Boat 2");
    assert.equal(await titleOf(13, "ru"), "Тест Владелец3 Лодка 2");
  } finally {
    await knex.raw(`DROP SCHEMA IF EXISTS loctitle CASCADE`).catch(() => undefined);
    await knex.destroy();
  }
});
