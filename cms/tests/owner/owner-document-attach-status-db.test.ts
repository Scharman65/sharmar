// Uploading a document must not change an approved, rejected, blocked or under-review owner (audit 23.12.2026).
// Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (drops and recreates the public schema).
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import controller from "../../src/api/owner-profile/controllers/owner-profile-document-attach";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

test("document upload moves only early statuses to documents_uploaded", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  const previousToken = process.env.OWNER_API_TOKEN;
  process.env.OWNER_API_TOKEN = "test-owner-token";
  const publicDir = await mkdtemp(path.join(tmpdir(), "public-"));
  (globalThis as any).strapi = { db: { connection: knex }, log: { error() {}, warn() {}, info() {} }, dirs: { static: { public: publicDir } } };
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await knex.raw(`
      CREATE TABLE owner_profiles (id serial PRIMARY KEY, verification_status varchar(64),
        documents_uploaded_at timestamp, updated_at timestamp);
      CREATE TABLE owner_profiles_user_lnk (id serial PRIMARY KEY, owner_profile_id integer, user_id integer);
      CREATE TABLE files (id serial PRIMARY KEY, url text, name text, mime text, ext text, size numeric, formats jsonb,
        provider text, preview_url text, provider_metadata jsonb, updated_at timestamptz);
      CREATE TABLE files_related_mph (id serial PRIMARY KEY, file_id integer, related_id integer,
        related_type text, field text, "order" integer);
      CREATE TABLE owner_media_files (id serial PRIMARY KEY, user_id integer, file_id integer);
    `);
    await require("../../database/migrations/20261224120000-owner-document-blobs.js").up(knex);
    const cases: Array<[string | null, string]> = [
      [null, "documents_uploaded"],
      ["new", "documents_uploaded"],
      ["email_verified", "documents_uploaded"],
      ["whatsapp_verified", "documents_uploaded"],
      ["documents_uploaded", "documents_uploaded"],
      ["under_review", "under_review"],
      ["approved", "approved"],
      ["rejected", "rejected"],
      ["blocked", "blocked"],
    ];
    let id = 0;
    for (const [before, after] of cases) {
      id += 1;
      await knex("owner_profiles").insert({ id, verification_status: before });
      await knex("owner_profiles_user_lnk").insert({ owner_profile_id: id, user_id: id });
      await knex("files").insert({ id, url: `/uploads/doc_${id}.pdf`, name: "doc.pdf", mime: "application/pdf", ext: ".pdf", size: 1, provider: "local" });
      await mkdir(path.join(publicDir, "uploads"), { recursive: true });
      await writeFile(path.join(publicDir, "uploads", `doc_${id}.pdf`), `%PDF ${id}`);
      await knex("owner_media_files").insert({ user_id: id, file_id: id });

      const ctx: any = {
        request: { headers: { "x-owner-api-token": "test-owner-token" }, body: { user_id: id, file_id: id, document_type: "passport" } },
      };
      await controller.attach(ctx);
      assert.equal(ctx.status, 200, `${before}: ${JSON.stringify(ctx.body)}`);
      assert.equal(ctx.body.verification_status, after, String(before));
      const row = await knex("owner_profiles").where({ id }).first();
      assert.equal(row.verification_status, after, String(before));
      assert.ok(row.documents_uploaded_at, "upload time recorded");
      const links = await knex("files_related_mph").where({ related_id: id });
      assert.equal(links.length, 1);
      // The document left the public folder and is stored privately (audit 24.12.2026).
      assert.equal(ctx.body.file.url, `/owner-documents/${id}`);
      assert.equal((await knex("owner_document_blobs").where({ file_id: id }).first()).data.toString(), `%PDF ${id}`);
      await assert.rejects(access(path.join(publicDir, "uploads", `doc_${id}.pdf`)));
    }
  } finally {
    if (previousToken === undefined) delete process.env.OWNER_API_TOKEN;
    else process.env.OWNER_API_TOKEN = previousToken;
    await knex.destroy();
  }
});
