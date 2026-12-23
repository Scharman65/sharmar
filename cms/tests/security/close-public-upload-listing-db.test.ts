// The Public role must not list uploaded files (security audit 23.12.2026). Runs only with
// SHARMAR_PG_TEST_URL pointing to a disposable database (drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;
const migration = require("../../database/migrations/20261224100000-close-public-upload-listing.js");

test("Public loses upload listing; other roles and other Public rights stay", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    // Without the tables the migration does nothing.
    await migration.up(knex);
    await knex.raw(`
      CREATE TABLE public.up_roles (id serial PRIMARY KEY, type varchar(255));
      CREATE TABLE public.up_permissions (id serial PRIMARY KEY, action varchar(255));
      CREATE TABLE public.up_permissions_role_lnk (id serial PRIMARY KEY, permission_id integer, role_id integer);
      INSERT INTO public.up_roles (id, type) VALUES (1, 'authenticated'), (2, 'public');
      INSERT INTO public.up_permissions (id, action) VALUES
        (1, 'plugin::upload.content-api.find'), (2, 'plugin::upload.content-api.findOne'),
        (3, 'api::boat.boat.find'), (4, 'plugin::upload.content-api.find'), (5, 'plugin::users-permissions.auth.register');
      INSERT INTO public.up_permissions_role_lnk (permission_id, role_id) VALUES (1, 2), (2, 2), (3, 2), (4, 1), (5, 2);
    `);
    await migration.up(knex);
    await migration.up(knex);
    const left = (
      await knex.raw(`SELECT r.type, p.action FROM public.up_permissions p
        JOIN public.up_permissions_role_lnk l ON l.permission_id = p.id JOIN public.up_roles r ON r.id = l.role_id ORDER BY 1, 2`)
    ).rows;
    assert.deepEqual(left, [
      { type: "authenticated", action: "plugin::upload.content-api.find" },
      { type: "public", action: "api::boat.boat.find" },
      { type: "public", action: "plugin::users-permissions.auth.register" },
    ]);
    const orphans = (await knex.raw(`SELECT id FROM public.up_permissions WHERE id IN (1, 2)`)).rows;
    assert.deepEqual(orphans, []);
  } finally {
    await knex.destroy();
  }
});
