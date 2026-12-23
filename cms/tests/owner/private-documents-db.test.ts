// Owner documents leave the public uploads folder (audit 24.12.2026: passports opened from the internet).
// PostgreSQL part runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (recreates the public schema).
import assert from "node:assert/strict";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  localUploadName,
  privatizeOwnerDocuments,
  readOwnerDocument,
  safeDocumentMime,
} from "../../src/api/owner-profile/services/private-documents";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

test("only plain upload names are accepted; only document types are shown inline", () => {
  assert.equal(localUploadName("/uploads/passport_ab12.pdf"), "passport_ab12.pdf");
  assert.equal(localUploadName("/uploads/../.env"), null);
  assert.equal(localUploadName("/uploads/a/b.pdf"), null);
  assert.equal(localUploadName("https://cdn.example.com/uploads/x.pdf"), null);
  assert.equal(localUploadName("/uploads/.hidden"), null);
  assert.equal(safeDocumentMime("application/pdf"), "application/pdf");
  assert.equal(safeDocumentMime("IMAGE/PNG"), "image/png");
  assert.equal(safeDocumentMime("text/html"), "application/octet-stream");
  assert.equal(safeDocumentMime("image/svg+xml"), "application/octet-stream");
});

test("documents move into the database, public copies and thumbnails are deleted, boat photos stay", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  const dir = await mkdtemp(path.join(tmpdir(), "uploads-"));
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await knex.raw(`
      CREATE TABLE files (id serial PRIMARY KEY, name text, url text, mime text, ext text, size numeric, formats jsonb,
        provider text, preview_url text, provider_metadata jsonb, updated_at timestamptz);
      CREATE TABLE files_related_mph (id serial PRIMARY KEY, file_id int REFERENCES files(id) ON DELETE CASCADE,
        related_id int, related_type text, field text, "order" double precision);
    `);
    await require("../../database/migrations/20261224120000-owner-document-blobs.js").up(knex);

    await writeFile(path.join(dir, "passport_x1.png"), "PNG-ORIGINAL");
    await writeFile(path.join(dir, "thumbnail_passport_x1.png"), "T");
    await writeFile(path.join(dir, "small_passport_x1.png"), "S");
    await writeFile(path.join(dir, "id_y2.pdf"), "%PDF-1.4 id");
    await writeFile(path.join(dir, "boat_z3.jpg"), "BOAT");
    await knex("files").insert([
      { id: 1, name: "passport.png", url: "/uploads/passport_x1.png", mime: "image/png", ext: ".png", provider: "local",
        formats: JSON.stringify({ thumbnail: { url: "/uploads/thumbnail_passport_x1.png" }, small: { url: "/uploads/small_passport_x1.png" } }) },
      { id: 2, name: "id.pdf", url: "/uploads/id_y2.pdf", mime: "application/pdf", ext: ".pdf", provider: "local" },
      { id: 3, name: "boat.jpg", url: "/uploads/boat_z3.jpg", mime: "image/jpeg", ext: ".jpg", provider: "local" },
      { id: 4, name: "licence.pdf", url: "/uploads/gone_w4.pdf", mime: "application/pdf", ext: ".pdf", provider: "local" },
    ]);
    await knex("files_related_mph").insert([
      { file_id: 1, related_id: 7, related_type: "api::owner-profile.owner-profile", field: "passport_document", order: 1 },
      { file_id: 2, related_id: 7, related_type: "api::owner-profile.owner-profile", field: "identity_document", order: 1 },
      { file_id: 3, related_id: 5, related_type: "api::boat.boat", field: "cover", order: 1 },
      { file_id: 4, related_id: 7, related_type: "api::owner-profile.owner-profile", field: "license_document", order: 1 },
    ]);

    // Attach-time call touches only the given file.
    const one = await privatizeOwnerDocuments(knex, dir, { fileIds: [2] });
    assert.deepEqual([one.stored, one.missingOnDisk], [1, 0]);
    assert.ok((await readdir(dir)).includes("passport_x1.png"), "other documents wait for their turn");

    const all = await privatizeOwnerDocuments(knex, dir);
    assert.deepEqual([all.stored, all.missingOnDisk, all.problems.length], [1, 1, 0]);
    assert.deepEqual((await readdir(dir)).sort(), ["boat_z3.jpg"], "documents and thumbnails gone, boat photo stays");

    const rows = await knex("files").orderBy("id");
    for (const row of rows.filter((r: any) => r.id !== 3)) {
      assert.equal(row.provider, "sharmar-private");
      assert.equal(row.url, `/owner-documents/${row.id}`);
      assert.equal(row.formats, null);
    }
    assert.equal(rows.find((r: any) => r.id === 3).url, "/uploads/boat_z3.jpg");

    const passport = await readOwnerDocument(knex, 1);
    assert.equal(passport.ok, true);
    assert.equal((passport as any).document.data.toString(), "PNG-ORIGINAL");
    assert.equal((passport as any).document.mime, "image/png");
    assert.equal((passport as any).document.ext, ".png");
    assert.deepEqual(await readOwnerDocument(knex, 4), { ok: false, code: "document_file_missing" });
    assert.deepEqual(await readOwnerDocument(knex, 3), { ok: false, code: "document_not_found" }, "boat photos are not served here");
    assert.deepEqual(await readOwnerDocument(knex, 99), { ok: false, code: "document_not_found" });

    // Idempotent, and deleting the file row deletes the stored document.
    const again = await privatizeOwnerDocuments(knex, dir);
    assert.deepEqual([again.stored, again.missingOnDisk], [0, 0]);
    await knex("files").where({ id: 1 }).delete();
    assert.equal((await knex("owner_document_blobs").where({ file_id: 1 })).length, 0);
  } finally {
    await knex.destroy();
  }
});
