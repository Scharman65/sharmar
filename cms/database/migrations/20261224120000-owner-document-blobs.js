"use strict";

// Owner documents (passport, ID, licence) are kept in the database instead of the public /uploads folder
// (audit 24.12.2026: on production they opened from the internet without login). Only the admin site reads them,
// through the CMS admin API. Deleting the file row deletes the document.
module.exports = {
  async up(knex) {
    await knex.raw(`
      create table if not exists public.owner_document_blobs (
        file_id integer primary key references public.files(id) on delete cascade,
        data bytea not null,
        sha256 text not null,
        size_bytes integer not null,
        mime text,
        stored_at timestamptz not null default now()
      )
    `);
  },
};
