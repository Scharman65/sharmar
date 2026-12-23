"use strict";

// Automatic translations (stage A, 23.12.2026): one row per boat document. The job remembers which language the
// owner wrote in and a hash of the source texts, so a boat is translated again only when its texts change.
async function up(knex) {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS public.translation_jobs (
      boat_document_id varchar(255) PRIMARY KEY,
      source_locale varchar(16) CHECK (source_locale IN ('en', 'ru', 'sr-Latn-ME')),
      source_hash varchar(64),
      status varchar(32) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'done', 'needs_review', 'needs_source', 'failed')),
      attempts integer NOT NULL DEFAULT 0,
      last_error varchar(255),
      warnings text,
      requested_by varchar(32) NOT NULL DEFAULT 'auto',
      force boolean NOT NULL DEFAULT false,
      running_until timestamptz,
      model varchar(64),
      translated_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS translation_jobs_status_idx ON public.translation_jobs (status, updated_at);
  `);
}

async function down() {
  // Kept on rollback: the table only records translation history.
}

module.exports = { up, down };
