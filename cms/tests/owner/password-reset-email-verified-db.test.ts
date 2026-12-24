// A completed password reset proves the e-mail address: the owner is shown as e-mail verified (24.12.2026).
// Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import controller from "../../src/api/owner-profile/controllers/owner-profile-password-reset";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

test("password reset marks the e-mail verified and keeps decided statuses", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  const previousToken = process.env.OWNER_API_TOKEN;
  process.env.OWNER_API_TOKEN = "test-owner-token";
  (globalThis as any).strapi = {
    db: { connection: knex },
    plugin: () => ({ service: () => ({ ensureHashedPasswords: async ({ password }: { password: string }) => ({ password: `hashed:${password}` }) }) }),
  };
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await knex.raw(`
      CREATE TABLE up_users (id serial PRIMARY KEY, password text, must_change_password boolean, updated_at timestamptz);
      CREATE TABLE owner_profiles (id serial PRIMARY KEY, document_id text, verification_status text, email_verified boolean,
        whatsapp_verified boolean, password_reset_token_hash text, password_reset_expires_at timestamptz, password_reset_used_at timestamptz,
        password_changed_at timestamptz, session_version int, updated_at timestamptz);
      CREATE TABLE owner_profiles_user_lnk (id serial PRIMARY KEY, owner_profile_id int, user_id int);
    `);
    const cases: Array<[string | null, boolean, string]> = [
      [null, false, "email_verified"],
      ["new", false, "email_verified"],
      ["new", true, "whatsapp_verified"],
      ["email_verified", false, "email_verified"],
      ["documents_uploaded", false, "documents_uploaded"],
      ["approved", false, "approved"],
      ["blocked", false, "blocked"],
    ];
    let id = 0;
    for (const [status, whatsapp, expected] of cases) {
      id += 1;
      const hash = id.toString(16).padStart(64, "a");
      await knex("up_users").insert({ id, password: "old" });
      await knex("owner_profiles").insert({
        id, document_id: `d${id}`, verification_status: status, email_verified: false, whatsapp_verified: whatsapp,
        password_reset_token_hash: hash, password_reset_expires_at: new Date(Date.now() + 3600_000), session_version: 1,
      });
      await knex("owner_profiles_user_lnk").insert({ owner_profile_id: id, user_id: id });
      const ctx: any = { request: { headers: { "x-owner-api-token": "test-owner-token" }, body: { token_hash: hash, password: "new-password-1" } } };
      await controller.completeReset(ctx);
      assert.equal(ctx.body?.ok, true, `${status}: ${JSON.stringify(ctx.body)}`);
      const row = await knex("owner_profiles").where({ id }).first();
      assert.equal(row.email_verified, true, String(status));
      assert.equal(row.verification_status, expected, String(status));
      assert.equal((await knex("up_users").where({ id }).first()).password, "hashed:new-password-1");
    }
  } finally {
    process.env.OWNER_API_TOKEN = previousToken;
    await knex.destroy();
  }
});
